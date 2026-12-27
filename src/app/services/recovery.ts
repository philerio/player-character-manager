import type { SheetJournalEntry, SheetRetainer } from "../../google-sheets-api";
import {
  acknowledgeJournalOperation,
  loadJournalDraft,
  clearJournalDraft,
  saveJournalDraft,
} from "../journalStorage";
import {
  acknowledgeRetainer,
  clearRetainerDraft,
  loadRetainerDraft,
  saveRetainerDraft,
  retainerChanged,
  retainerDraftHasChanges,
} from "../retainerStorage";
import {
  loadTerritoryDraft,
  acknowledgeTerritoryOperation,
  clearTerritoryDraft,
  saveTerritoryDraft,
  mergePublishedTerritoryReveals,
  reconcileLocalScoutingTimersWithAuthoritative,
  checkpointTerritoryHex,
} from "../territoryStorage";
import { territoryHexKey } from "../territoryRules";
import { resources } from "./resources";
import type { TerritoryState } from "./territoryDrafts";
import {
  withResourceWrite,
  checkReplacement,
  type ResourceName,
} from "./campaign";

export function sameEntry(a: SheetJournalEntry, b: SheetJournalEntry) {
  return (
    a.title === b.title && a.notes === b.notes && a.category === b.category
  );
}
function unique<T>(rows: T[]) {
  return rows.length === 1 ? rows[0] : undefined;
}

// Read-only with respect to D1. Reconcile an ordered prefix, then compare any
// unsent work with its original baseline. Never infer a creation from a name.
function journal(id: string, remote: SheetJournalEntry[]) {
  let draft = loadJournalDraft(id)!;
  while (draft.operations.length) {
    const op = draft.operations[0];
    const row =
      op.kind === "create"
        ? unique(remote.filter((item) => item.clientMutationId === op.id))
        : remote.find((item) => item.entryId === op.entryId);
    if (
      op.kind === "delete"
        ? !!row
        : !row || !op.entry || !sameEntry(row, op.entry)
    )
      break;
    draft = acknowledgeJournalOperation(id, op, row);
  }
  if (!draft.operations.length) {
    clearJournalDraft(id);
    return { pending: false, conflict: false, view: { journal: remote } };
  }
  const edited = new Set(draft.operations.map((o) => o.entryId));
  const conflict =
    !!draft.uncertain?.length ||
    draft.operations.some((op) => {
      if (op.kind === "create")
        return remote.some((e) => e.clientMutationId === op.id);
      if (
        draft.operations.some(
          (o) => o.kind === "create" && o.entryId === op.entryId,
        )
      )
        return false;
      const base = draft.baseEntries.find((e) => e.entryId === op.entryId),
        now = remote.find((e) => e.entryId === op.entryId);
      return (
        !base ||
        !now ||
        base.updatedAt !== now.updatedAt ||
        !sameEntry(base, now)
      );
    });
  const merge = (rows: SheetJournalEntry[]) => [
    ...rows.filter((e) => edited.has(e.entryId)),
    ...remote.filter((e) => !edited.has(e.entryId)),
  ];
  draft = {
    ...draft,
    entries: merge(draft.entries),
    baseEntries: merge(draft.baseEntries),
  };
  saveJournalDraft(draft);
  return { pending: true, conflict, view: { journal: draft.entries } };
}

function roster(id: string, remote: SheetRetainer[]) {
  let draft = loadRetainerDraft(id)!;
  const creating = draft.creating;
  if (creating) {
    const found = unique(
      remote.filter((row) => row.clientMutationId === creating.mutationId),
    );
    const wanted = draft.retainers.find(
      (row) => row.retainerId === creating.localId,
    );
    if (
      !found ||
      !creating.sent ||
      ((!wanted || retainerChanged(wanted, creating.sent)) &&
        retainerChanged(creating.sent, found))
    )
      return {
        pending: true,
        conflict: true,
        view: { retainers: draft.retainers },
      };
    draft = acknowledgeRetainer(id, creating.sent, found);
  }
  const base = new Map(draft.baseRetainers.map((row) => [row.retainerId, row]));
  const local = new Map(draft.retainers.map((row) => [row.retainerId, row]));
  const current = new Map(remote.map((row) => [row.retainerId, row]));
  let conflict = false;
  const keep = new Set<string>();
  for (const [key, before] of base) {
    const wanted = local.get(key),
      now = current.get(key);
    if (wanted && !retainerChanged(wanted, before)) continue;
    if ((wanted && now && !retainerChanged(wanted, now)) || (!wanted && !now))
      continue;
    keep.add(key);
    if (!now || retainerChanged(now, before)) conflict = true;
  }
  const retained = remote.filter((r) => !keep.has(r.retainerId));
  draft = {
    ...draft,
    baseRetainers: [
      ...draft.baseRetainers.filter((r) => keep.has(r.retainerId)),
      ...retained,
    ],
    retainers: [
      ...draft.retainers.filter(
        (r) => keep.has(r.retainerId) || !base.has(r.retainerId),
      ),
      ...retained,
    ],
  };
  const pending = retainerDraftHasChanges(draft);
  if (pending) saveRetainerDraft(draft);
  else clearRetainerDraft(id);
  return { pending, conflict, view: { retainers: draft.retainers } };
}

function territory(id: string, remote: TerritoryState, advanced: boolean) {
  reconcileLocalScoutingTimersWithAuthoritative(id, remote.scoutingMissions);
  let draft = loadTerritoryDraft(id)!;
  while (draft.operations.length) {
    const op = draft.operations[0];
    if (op.kind === "scouting-start") {
      const mission = unique(
        remote.scoutingMissions.filter(
          (m) =>
            m.clientMissionId === op.localMissionId &&
            m.territoryId === op.territoryId &&
            territoryHexKey(m.hexNumber) === territoryHexKey(op.hexNumber),
        ),
      );
      if (!mission) break;
      draft = acknowledgeTerritoryOperation(id, op, mission);
      continue;
    }
    if (op.kind === "custom-start") {
      const mission = unique(
        remote.customMissions.filter(
          (m) =>
            m.clientMutationId === op.id && m.territoryId === op.territoryId,
        ),
      );
      if (!mission) break;
      draft = acknowledgeTerritoryOperation(id, op, mission);
      continue;
    }
    if (op.kind === "hex") {
      const hex = unique(
        remote.territoryHexes.filter(
          (h) =>
            h.territoryId === op.territoryId &&
            territoryHexKey(h.hexNumber) === territoryHexKey(op.hexNumber),
        ),
      );
      if (!hex) break;
      if (
        op.dmRevealed !== undefined
          ? hex.dmRevealed !== op.dmRevealed
          : hex.mapX !== op.mapX ||
            hex.mapY !== op.mapY ||
            (hex.title ?? "") !== (op.title ?? "") ||
            (hex.contents ?? "") !== (op.contents ?? "")
      )
        break;
      checkpointTerritoryHex(id, op, hex);
    } else if (op.kind === "fields") {
      const hex = remote.territoryHexes.find(
        (h) => h.hexId === op.hexId && h.territoryId === op.territoryId,
      );
      if (
        !hex ||
        hex.cerealFields !== op.cerealFields ||
        hex.cottonFields !== op.cottonFields ||
        hex.pastureFields !== op.pastureFields
      )
        break;
    } else if (op.kind === "tithe") {
      if (
        !remote.territories.some(
          (t) =>
            t.territoryId === op.territoryId &&
            t.payChurchTithe === op.payChurchTithe,
        )
      )
        break;
    } else if (op.kind === "scouting-dismiss" || op.kind === "scouting-view") {
      const mission = remote.scoutingMissions.find(
        (m) => m.missionId === op.missionId,
      );
      if (
        !(op.kind === "scouting-view"
          ? mission?.resultsViewedAt
          : mission?.dismissedAt)
      )
        break;
    } else break;
    draft = acknowledgeTerritoryOperation(id, op);
  }
  if (!draft.operations.length) {
    clearTerritoryDraft(id);
    return { pending: false, conflict: false, view: remote };
  }
  const merged = mergePublishedTerritoryReveals(
    draft,
    remote.territoryHexes,
    remote.territories,
  );
  saveTerritoryDraft(merged);
  const { territories, territoryHexes, scoutingMissions, customMissions } =
    merged;
  const checked = new Set<string>();
  return {
    pending: true,
    // Independent changes can move this section's revision. A guarded edit
    // still compares its own original values on the server. Old unguarded
    // drafts must wait for review when the campaign has moved on.
    conflict:
      !!merged.uncertainOperations?.length ||
      (advanced &&
        merged.operations.some((op) => {
          // Later edits on one row depend on the preceding queued version.
          const key =
            op.kind === "fields"
              ? "fields:" + op.hexId
              : op.kind === "tithe"
                ? "tithe:" + op.territoryId
                : "";
          if (key && checked.has(key)) return false;
          if (key) checked.add(key);
          if (op.kind === "fields") {
            const row = remote.territoryHexes.find(
              (h) => h.hexId === op.hexId && h.territoryId === op.territoryId,
            );
            return (
              !op.expectedFields ||
              !row ||
              [row.cerealFields, row.cottonFields, row.pastureFields].some(
                (v, i) => (Number(v) || 0) !== op.expectedFields![i],
              )
            );
          }
          if (op.kind === "tithe") {
            const row = remote.territories.find(
              (t) => t.territoryId === op.territoryId,
            );
            return (
              !row ||
              op.expectedTithe === undefined ||
              op.expectedTithe !== !!row.payChurchTithe
            );
          }
          if (op.kind === "hex" && op.dmRevealed === undefined) {
            const row = remote.territoryHexes.find(
              (h) =>
                h.territoryId === op.territoryId &&
                territoryHexKey(h.hexNumber) === territoryHexKey(op.hexNumber),
            );
            return (
              (row?.updatedAt ?? row?.createdAt ?? "") !==
              (op.expectedUpdatedAt ?? "")
            );
          }
          return false;
        })),
    view: { territories, territoryHexes, scoutingMissions, customMissions },
  };
}

export async function reconcileDraft(
  name: ResourceName,
  id: string,
  advanced: boolean,
  active: () => boolean,
) {
  return withResourceWrite(name, id, async (session) => {
    const resource = resources[name];
    const draft = resource.draft(id);
    if (!draft) return;
    const before = JSON.stringify(draft);
    const remote = await resource.load(id, true);
    session.check();
    if (!active()) return;
    checkReplacement(before, resource.draft(id));
    if ("journal" in remote) return journal(id, remote.journal);
    if ("retainers" in remote) return roster(id, remote.retainers);
    return territory(id, remote, advanced);
  });
}
