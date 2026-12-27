import * as client from "../../google-sheets-api";
import type {
  FightingForceGroup,
  SheetRetainer,
} from "../../google-sheets-api";
import { AppError, definitelyNotApplied } from "../errors";
import type { CoinType } from "../core";
import {
  loadRetainerDraft,
  saveRetainerDraft,
  clearRetainerDraft,
  retainerDraftHasChanges,
  acknowledgeRetainer,
  acknowledgeRetainerDelete,
  retainerChanged,
  retainerMutationInput,
  type RetainerLocalDraft,
} from "../retainerStorage";
import {
  captureSession,
  staged,
  checkCharacter,
  checkReplacement,
  requireDraft,
  withResourceWrite,
  updateResourceCache,
  type Progress,
} from "./campaign";

type RetainerApi = Pick<
  typeof client,
  "loadRetainerData" | "saveRetainer" | "updateRetainer" | "deleteRetainer"
>;
type RetainerResult = Awaited<ReturnType<RetainerApi["saveRetainer"]>>;
export type RetainerInput = {
  type: "individual" | "force";
  name: string;
  role: string;
  level?: number | "";
  amount: number;
  costCoin: CoinType;
  wageFrequency: "weekly" | "monthly" | "annually";
  hiringDate?: string;
  men?: number | "";
  roster?: FightingForceGroup[];
  clericFightingForce?: boolean;
};
type SyncOptions = {
  progress?: Progress;
  changed?: (
    draft: RetainerLocalDraft,
    write?: { sent: SheetRetainer; result: RetainerResult },
  ) => void;
};

function persist(
  characterId: string,
  visible: SheetRetainer[],
  next: SheetRetainer[],
) {
  const existing = loadRetainerDraft(characterId);
  const draft = {
    autoSave: existing ? existing.autoSave : true,
    characterId,
    baseRetainers: existing?.baseRetainers ?? visible,
    retainers: next,
    creating: existing?.creating,
    updatedAt: new Date().toISOString(),
  };
  for (const row of [...draft.baseRetainers, ...next])
    checkCharacter(characterId, row);
  saveRetainerDraft(draft);
  staged("retainers", characterId);
  return draft;
}

function saveDraft(
  characterId: string,
  visible: SheetRetainer[],
  input: RetainerInput,
  editing: SheetRetainer | null = null,
) {
  if (editing) {
    checkCharacter(characterId, editing);
    const shown = visible.find((row) => row.retainerId === editing.retainerId);
    if (shown && retainerChanged(shown, editing))
      throw new AppError(
        "conflict",
        "The roster changed while you were editing. Check the updated record before saving.",
      );
  }
  const current = loadRetainerDraft(characterId)?.retainers ?? visible;
  if (editing && !current.some((row) => row.retainerId === editing.retainerId))
    throw new AppError(
      "conflict",
      "This retainer changed. Check the roster before saving.",
    );
  const now = new Date().toISOString();
  const row: SheetRetainer = {
    ...(editing ?? {
      retainerId: "local-" + crypto.randomUUID(),
      createdAt: now,
      status: "",
      scheduleId: "",
    }),
    type: input.type,
    name: input.name,
    role: input.role,
    costCoin: input.costCoin,
    wageFrequency: input.wageFrequency,
    characterId,
    wageGp: input.amount,
    updatedAt: now,
    level: input.level,
    hiringDate: input.hiringDate,
    men: input.men,
    roster: input.roster,
    clericFightingForce:
      input.type === "force" ? Boolean(input.clericFightingForce) : undefined,
  };
  return persist(
    characterId,
    visible,
    editing
      ? current.map((item) => (item.retainerId === row.retainerId ? row : item))
      : [row, ...current],
  );
}
function removeDraft(
  characterId: string,
  visible: SheetRetainer[],
  row: SheetRetainer,
) {
  checkCharacter(characterId, row);
  const current = loadRetainerDraft(characterId)?.retainers ?? visible;
  const shown = current.find((item) => item.retainerId === row.retainerId);
  if (shown && retainerChanged(shown, row))
    throw new AppError(
      "conflict",
      "The roster changed. Check the updated record before removing it.",
    );
  return persist(
    characterId,
    visible,
    current.filter((r) => r.retainerId !== row.retainerId),
  );
}

export function createRetainerService(api: RetainerApi = client) {
  async function load(id: string, fresh = false) {
    const session = captureSession();
    const data = await api.loadRetainerData(id, fresh);
    session.check();
    checkCharacter(id, data);
    for (const row of data.retainers) checkCharacter(id, row);
    return { retainers: data.retainers };
  }

  function replaceDraft(id: string, active: () => boolean) {
    return withResourceWrite("retainers", id, async (session) => {
      const before = JSON.stringify(loadRetainerDraft(id));
      const data = await load(id);
      session.check();
      if (!active()) return;
      checkReplacement(before, loadRetainerDraft(id));
      clearRetainerDraft(id);
      updateResourceCache(id, data);
      return data;
    });
  }

  function sync(characterId: string, events: SyncOptions = {}) {
    return withResourceWrite("retainers", characterId, async (session) => {
      let draft = loadRetainerDraft(characterId);
      if (!draft) return;
      const remote = await load(characterId);
      session.check();
      const creating = draft.creating;
      if (creating) {
        const confirmed = remote.retainers.find(
          (row) => row.clientMutationId === creating.mutationId,
        );
        const sent =
          creating.sent ??
          draft.retainers.find((row) => row.retainerId === creating.localId);
        if (!confirmed || !sent)
          throw new AppError(
            "uncertain",
            "A retainer creation has an unconfirmed result. Your draft is preserved. Check the campaign roster before refreshing. This creation will not be sent again automatically.",
          );
        draft = acknowledgeRetainer(characterId, sent, confirmed);
        events.changed?.(draft);
      }
      for (const row of [...draft.retainers, ...draft.baseRetainers])
        checkCharacter(characterId, row);
      const base = new Map(
        draft.baseRetainers.map((row) => [row.retainerId, row]),
      );
      const local = new Map(
        draft.retainers.map((row) => [row.retainerId, row]),
      );
      const remoteById = new Map(
        remote.retainers.map((row) => [row.retainerId, row]),
      );
      for (const row of draft.baseRetainers) {
        const changed =
          !local.has(row.retainerId) ||
          retainerChanged(local.get(row.retainerId)!, row);
        const server = remoteById.get(row.retainerId);
        const wanted = local.get(row.retainerId);
        const alreadyApplied =
          (!wanted && !server) ||
          (wanted && server && !retainerChanged(wanted, server));
        if (
          changed &&
          !alreadyApplied &&
          (!server || retainerChanged(server, row))
        )
          throw new AppError(
            "conflict",
            `${row.name} changed or was removed in the campaign. Your edits are preserved. Review the campaign copy before replacing them.`,
          );
      }
      const deletes = draft.baseRetainers.filter(
        (row) => !local.has(row.retainerId),
      );
      const writes = draft.retainers.filter(
        (row) =>
          row.retainerId.startsWith("local-") ||
          (base.has(row.retainerId) &&
            retainerChanged(row, base.get(row.retainerId)!)),
      );
      const total = deletes.length + writes.length;
      let completed = 0;

      const progress = () =>
        events.progress?.({
          completed,
          total,
          label: `Saving retainers ${completed} of ${total}`,
        });
      progress();
      for (const row of deletes) {
        session.check();
        if (remoteById.has(row.retainerId)) {
          const deleted = await api.deleteRetainer(
            characterId,
            row.retainerId,
            remoteById.get(row.retainerId)?.updatedAt ||
              remoteById.get(row.retainerId)?.createdAt,
          );
          session.check();
          if (deleted.retainerId !== row.retainerId)
            throw new AppError(
              "uncertain",
              "The roster deletion could not be confirmed.",
            );
        }
        session.check();
        acknowledgeRetainerDelete(characterId, row.retainerId);
        remoteById.delete(row.retainerId);
        completed++;
        progress();
      }
      for (const sent of writes) {
        session.check();
        const saved = remoteById.get(sent.retainerId);
        if (saved && !retainerChanged(saved, sent)) {
          const latest = acknowledgeRetainer(characterId, sent, saved);
          events.changed?.(latest);
          completed++;
          progress();
          continue;
        }
        const create =
          sent.retainerId.startsWith("local-") ||
          !remoteById.has(sent.retainerId);
        const mutationId = `retainer:${sent.retainerId}`;
        if (create) {
          const latest = requireDraft(loadRetainerDraft(characterId));
          saveRetainerDraft({
            ...latest,
            creating: { localId: sent.retainerId, mutationId, sent },
          });
        }
        let result: RetainerResult;
        try {
          result = create
            ? await api.saveRetainer({
                characterId,
                clientMutationId: mutationId,
                ...retainerMutationInput(sent),
              })
            : await api.updateRetainer({
                characterId,
                retainerId: sent.retainerId,
                expectedUpdatedAt:
                  remoteById.get(sent.retainerId)?.updatedAt ||
                  remoteById.get(sent.retainerId)?.createdAt,
                ...retainerMutationInput(sent),
              });
        } catch (reason) {
          if (session.current() && create && definitelyNotApplied(reason)) {
            const latest = requireDraft(loadRetainerDraft(characterId));
            saveRetainerDraft({ ...latest, creating: undefined });
          }
          throw reason;
        }
        session.check();
        checkCharacter(characterId, result.retainer);
        if (
          !result.retainer.retainerId ||
          (!create && result.retainer.retainerId !== sent.retainerId) ||
          (create &&
            result.retainer.clientMutationId &&
            result.retainer.clientMutationId !== mutationId)
        )
          throw new AppError(
            "uncertain",
            "The campaign returned a different retainer. Your draft is preserved.",
          );
        const latest = acknowledgeRetainer(characterId, sent, result.retainer);
        remoteById.set(result.retainer.retainerId, result.retainer);

        events.changed?.(latest, { sent, result });
        completed++;
        progress();
      }
      session.check();
      let latest = requireDraft(loadRetainerDraft(characterId));
      // Retain additions from other devices. Never replace concurrently edited rows.
      const originals = new Map(
        latest.baseRetainers.map((row) => [row.retainerId, row]),
      );
      const remaining: SheetRetainer[] = [];
      for (const row of latest.retainers) {
        const original = originals.get(row.retainerId);
        const confirmed = remoteById.get(row.retainerId);
        if (!original || retainerChanged(row, original)) remaining.push(row);
        else if (confirmed) remaining.push(confirmed);
      }
      // An existing ID missing locally is a pending delete. Only append
      // genuinely new remote rows, never the ones just deleted locally.
      const kept = new Set(remaining.map((row) => row.retainerId));
      for (const row of remoteById.values())
        if (!kept.has(row.retainerId) && !originals.has(row.retainerId))
          remaining.push(row);
      latest = {
        ...latest,
        retainers: remaining,
        baseRetainers: [...remoteById.values()],
        updatedAt: new Date().toISOString(),
      };
      const dirty = retainerDraftHasChanges(latest);
      saveRetainerDraft(latest);
      if (!dirty) clearRetainerDraft(characterId);

      updateResourceCache(characterId, {
        retainers: dirty ? latest.baseRetainers : latest.retainers,
      });
      return { retainers: latest.retainers, dirty };
    });
  }
  return { load, saveDraft, removeDraft, persist, sync, replaceDraft };
}
export const retainerService = createRetainerService();
