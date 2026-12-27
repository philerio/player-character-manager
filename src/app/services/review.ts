import { withBaseline } from "./territoryDrafts";
import { apiBackend, isDemoMode } from "../runtime";
import {
  saveJournalEntry,
  saveRetainer,
  createCustomMission,
  loadTabSyncRevisions,
  type SheetRetainer,
  type SheetJournalEntry,
} from "../../google-sheets-api";
import { customOrderInput } from "./territories";
import {
  clearJournalDraft,
  saveJournalDraft,
  loadJournalDraft,
  acknowledgeJournalOperation,
} from "../journalStorage";
import {
  acknowledgeRetainer,
  retainerMutationInput,
  clearRetainerDraft,
  saveRetainerDraft,
  loadRetainerDraft,
  retainerChanged,
} from "../retainerStorage";
import {
  acknowledgeTerritoryOperation,
  clearTerritoryDraft,
  saveTerritoryDraft,
  loadTerritoryDraft,
  removeLocalScoutingTimer,
  reconcileLocalScoutingTimersWithAuthoritative,
} from "../territoryStorage";
import { territoryHexKey } from "../territoryRules";
import {
  loadAcceptedTabSyncRevisions,
  saveAcceptedTabSyncRevisions,
} from "../syncStorage";
import { AppError } from "../errors";
import {
  checkReplacement,
  withResourceWrite,
  updateResourceCache,
  type ResourceName,
} from "./campaign";
import { resources, hasPendingChanges, needsSaveApproval } from "./resources";

type Patch = Awaited<ReturnType<(typeof resources)[ResourceName]["load"]>>;
type Difference = { label: string; local: string; campaign: string };
const entry = (row?: SheetJournalEntry) =>
  row
    ? [row.title, row.category, row.notes].filter(Boolean).join("\n")
    : "No entry";
const person = (row?: SheetRetainer) =>
  row
    ? [
        row.name,
        row.role,
        row.level && "Level " + row.level,
        row.status,
        row.hiringDate,
        row.wageGp + " " + row.costCoin + " " + row.wageFrequency,
        ...(row.roster ?? []).map((group) =>
          [
            group.men + " " + group.soldierType,
            group.armor,
            group.shield && "shield",
            group.weaponNames?.join(", "),
          ]
            .filter(Boolean)
            .join(" · "),
        ),
      ]
        .filter(Boolean)
        .join("\n")
    : "No record";

function compare(id: string, remote: Patch): Difference[] {
  if ("journal" in remote) {
    const draft = loadJournalDraft(id)!;
    return [...new Set(draft.operations.map((o) => o.entryId))].map((key) => {
      const create = draft.operations.find(
        (o) => o.kind === "create" && o.entryId === key,
      );
      return {
        label: "Journal entry",
        local: entry(draft.entries.find((row) => row.entryId === key)),
        campaign: entry(
          remote.journal.find(
            (row) =>
              row.entryId === key ||
              (!!create && row.clientMutationId === create.id),
          ),
        ),
      };
    });
  }
  if ("retainers" in remote) {
    const draft = loadRetainerDraft(id)!;
    const base = new Map(
      draft.baseRetainers.map((row) => [row.retainerId, row]),
    );
    const current = new Map(
      draft.retainers.map((row) => [row.retainerId, row]),
    );
    const result: Difference[] = [];
    for (const key of new Set([...base.keys(), ...current.keys()])) {
      const before = base.get(key),
        wanted = current.get(key),
        creation = draft.creating;
      if (before && wanted && !retainerChanged(before, wanted)) continue;
      result.push({
        label: "Hireling or force",
        local: person(wanted),
        campaign: person(
          remote.retainers.find(
            (row) =>
              row.retainerId === key ||
              (creation?.localId === key &&
                row.clientMutationId === creation.mutationId),
          ),
        ),
      });
    }
    return result;
  }
  const draft = loadTerritoryDraft(id)!;
  const yes = (v?: boolean) => (v ? "Yes" : "No");
  const fields = (h: {
    cerealFields?: number;
    pastureFields?: number;
    cottonFields?: number;
  }) =>
    "Cereal " +
    (h.cerealFields ?? 0) +
    " · Pasture " +
    (h.pastureFields ?? 0) +
    " · Cotton " +
    (h.cottonFields ?? 0);
  return draft.operations.map((op) => {
    const missing = "No matching record in the current campaign view";
    if (op.kind === "tithe") {
      const row = remote.territories.find(
        (t) => t.territoryId === op.territoryId,
      );
      return {
        label: "Church tithe · " + (row?.name ?? "Territory"),
        local: yes(op.payChurchTithe),
        campaign: row ? yes(row.payChurchTithe) : missing,
      };
    }
    if (op.kind === "fields") {
      const row = remote.territoryHexes.find(
        (h) => h.hexId === op.hexId && h.territoryId === op.territoryId,
      );
      return {
        label: "Fields" + (row ? " · Hex " + row.hexNumber : ""),
        local: fields(op),
        campaign: row ? fields(row) : missing,
      };
    }
    if (op.kind === "hex") {
      const row = remote.territoryHexes.find(
        (h) =>
          h.territoryId === op.territoryId &&
          territoryHexKey(h.hexNumber) === territoryHexKey(op.hexNumber),
      );
      const show = (h: {
        title?: string;
        contents?: string;
        dmRevealed?: boolean;
        mapX: number;
        mapY: number;
      }) =>
        op.dmRevealed === undefined
          ? [h.title, h.contents, "Map position " + h.mapX + ", " + h.mapY]
              .filter(Boolean)
              .join("\n")
          : "Revealed · " + yes(h.dmRevealed);
      return {
        label: "Hex " + op.hexNumber,
        local: show(op),
        campaign: row ? show(row) : missing,
      };
    }
    if (op.kind === "custom-start") {
      const order = remote.customMissions.find(
        (m) => m.clientMutationId === op.id && m.territoryId === op.territoryId,
      );
      return {
        label: "Custom mission",
        local: [
          op.objective,
          op.missionLocation,
          op.startDate,
          op.additionalNotes,
        ]
          .filter(Boolean)
          .join("\n"),
        campaign: order ? order.objective + " · " + order.status : missing,
      };
    }
    const row = remote.scoutingMissions.find((m) =>
      op.kind === "scouting-start"
        ? m.clientMissionId === op.localMissionId &&
          m.territoryId === op.territoryId
        : m.missionId === op.missionId,
    );
    return {
      label: "Scouting",
      local:
        op.kind === "scouting-start"
          ? "Scout hex " +
            op.hexNumber +
            " · " +
            op.allocations.reduce((n, a) => n + a.men, 0) +
            " men"
          : op.kind === "scouting-view"
            ? "View results"
            : "Dismiss results",
      campaign: row ? "Hex " + row.hexNumber + " · " + row.status : missing,
    };
  });
}

// Only replay an immutable, previously submitted creation with a server
// deduplication key. Financial changes and versioned edits never enter here.
function retryCreation(id: string, remote: Patch) {
  if (apiBackend !== "d1" || isDemoMode) return;
  if ("journal" in remote) {
    const draft = loadJournalDraft(id)!;
    const op = draft.operations[0],
      entry = op?.entry;
    if (
      op?.kind !== "create" ||
      !entry ||
      entry.characterId !== id ||
      !draft.uncertain?.includes(op.id) ||
      remote.journal.some((row) => row.clientMutationId === op.id)
    )
      return;
    return async () => {
      const saved = await saveJournalEntry({
        characterId: id,
        clientMutationId: op.id,
        title: entry.title,
        notes: entry.notes,
        tags: entry.category
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
      });
      if (saved.characterId !== id || saved.clientMutationId !== op.id)
        throw mismatch();
      return () => {
        const result = acknowledgeJournalOperation(id, op, saved);
        if (!result.operations.length) clearJournalDraft(id);
      };
    };
  }
  if ("retainers" in remote) {
    const creating = loadRetainerDraft(id)!.creating,
      sent = creating?.sent;
    if (
      !creating ||
      !sent ||
      sent.characterId !== id ||
      creating.localId !== sent.retainerId ||
      remote.retainers.some(
        (row) => row.clientMutationId === creating.mutationId,
      )
    )
      return;
    return async () => {
      const { retainer } = await saveRetainer({
        characterId: id,
        clientMutationId: creating.mutationId,
        ...retainerMutationInput(sent),
      });
      if (
        retainer.characterId !== id ||
        retainer.clientMutationId !== creating.mutationId
      )
        throw mismatch();
      return () => acknowledgeRetainer(id, sent, retainer);
    };
  }
  const draft = loadTerritoryDraft(id)!,
    op = draft.operations[0];
  if (
    op?.kind !== "custom-start" ||
    !draft.uncertainOperations?.includes(op.id) ||
    remote.customMissions.some((m) => m.clientMutationId === op.id)
  )
    return;
  return async () => {
    const { mission } = await createCustomMission(customOrderInput(id, op));
    if (
      mission.characterId !== id ||
      mission.territoryId !== op.territoryId ||
      (mission.clientMutationId && mission.clientMutationId !== op.id)
    )
      throw mismatch();
    return () => {
      const latest = acknowledgeTerritoryOperation(id, op, mission);
      if (!latest.operations.length) clearTerritoryDraft(id);
    };
  };
}
function mismatch() {
  return new AppError(
    "uncertain",
    "Could not verify this order. Your working copy is preserved.",
  );
}

// Network calls do not hold a lock while the user is deciding. Re-read both
// copies before accepting a decision so it applies only to what was shown.
export function inspectDraft(
  name: ResourceName,
  id: string,
  active: () => boolean,
) {
  return withResourceWrite(name, id, async (session) => {
    const resource = resources[name];
    if (!hasPendingChanges(name, id))
      throw new AppError(
        "conflict",
        "No pending changes remain. Refresh the campaign.",
      );
    const before = JSON.stringify(resource.draft(id));
    const campaign = await resource.load(id, true);
    session.check();
    if (!active()) throw new AppError("cancelled", "Selection changed.");
    checkReplacement(before, resource.draft(id));
    const differences = compare(id, campaign);
    const held = needsSaveApproval(name, id);
    const approve = held
      ? () =>
          withResourceWrite(name, id, async (locked) => {
            session.check();
            const latest = await resource.load(id, true);
            session.check();
            locked.check();
            if (!active())
              throw new AppError("cancelled", "Selection changed.");
            const draft = resource.draft(id);
            checkReplacement(before, draft);
            if (
              !draft ||
              !needsSaveApproval(name, id) ||
              JSON.stringify(latest) !== JSON.stringify(campaign)
            )
              throw new AppError(
                "conflict",
                "The campaign changed during review. Compare both copies again.",
              );
            if ("entries" in draft)
              saveJournalDraft({ ...draft, autoSave: true });
            else if ("retainers" in draft)
              saveRetainerDraft({ ...draft, autoSave: true });
            else if ("territories" in latest) {
              // The DM just reviewed these values. Bind pre-03.6 field and
              // tithe edits to that snapshot before enabling delivery.
              const operations = draft.operations.map((op) =>
                withBaseline(op, latest),
              );
              saveTerritoryDraft({ ...draft, operations, autoSave: true });
            }
          })
      : undefined;
    const submit = held ? undefined : retryCreation(id, campaign);
    const retry = submit
      ? () =>
          withResourceWrite(name, id, async (locked) => {
            session.check();
            if (!active())
              throw new AppError("cancelled", "Selection changed.");
            checkReplacement(before, resource.draft(id));
            const acknowledge = await submit();
            session.check();
            locked.check();
            if (!active())
              throw new AppError("cancelled", "Selection changed.");
            // The acknowledgement helpers rebase later edits onto the confirmed ID.
            acknowledge();
          })
      : undefined;
    return {
      name,
      id,
      differences,
      approve,
      retry,
      async accept() {
        session.check();
        return withResourceWrite(name, id, async (locked) => {
          const revision = await loadTabSyncRevisions(id);
          locked.check();
          const latest = await resource.load(id, true);
          session.check();
          locked.check();
          if (!active()) throw new AppError("cancelled", "Selection changed.");
          checkReplacement(before, resource.draft(id));
          if (JSON.stringify(latest) !== JSON.stringify(campaign))
            throw new AppError(
              "conflict",
              "The campaign changed during review. Compare both copies again.",
            );
          if ("journal" in latest) clearJournalDraft(id);
          else if ("retainers" in latest) clearRetainerDraft(id);
          else {
            const local = loadTerritoryDraft(id)!;
            reconcileLocalScoutingTimersWithAuthoritative(
              id,
              latest.scoutingMissions,
            );
            for (const op of local.operations)
              if (
                op.kind === "scouting-start" &&
                !latest.scoutingMissions.some(
                  (m) => m.clientMissionId === op.localMissionId,
                )
              )
                removeLocalScoutingTimer(id, op.localMissionId);
            clearTerritoryDraft(id);
          }
          updateResourceCache(id, latest);
          saveAcceptedTabSyncRevisions(id, {
            ...loadAcceptedTabSyncRevisions(id),
            [name]: revision[name],
          });
          return latest;
        });
      },
    };
  });
}
export type DraftReview = Awaited<ReturnType<typeof inspectDraft>>;
