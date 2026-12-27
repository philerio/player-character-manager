import * as client from "../../google-sheets-api";
import type {
  SheetCharacter,
  SheetJournalEntry,
} from "../../google-sheets-api";
import {
  loadJournalDraft,
  saveJournalDraft,
  clearJournalDraft,
  acknowledgeJournalOperation,
  type JournalOperation,
  type JournalDraft,
} from "../journalStorage";
import { AppError, definitelyNotApplied } from "../errors";
import {
  captureSession,
  staged,
  checkCharacter,
  requireDraft,
  updateResourceCache,
  withResourceWrite,
  type Progress,
} from "./campaign";

type JournalApi = Pick<
  typeof client,
  | "loadJournalData"
  | "saveJournalEntry"
  | "updateJournalEntry"
  | "deleteJournalEntry"
>;
export type JournalInput = { title: string; tags: string[]; notes: string };
type Owner = Pick<SheetCharacter, "characterId" | "playerId">;

function conflict() {
  return new AppError(
    "conflict",
    "This journal entry changed in the campaign. Your notes are preserved. Review the campaign copy before replacing them.",
  );
}

function queue(
  characterId: string,
  visible: SheetJournalEntry[],
  operation: JournalOperation,
) {
  const previous = loadJournalDraft(characterId);
  const current = previous?.entries ?? visible;
  for (const row of current) checkCharacter(characterId, row);
  const { entry, entryId, kind } = operation;
  if (kind !== "create" && !current.some((row) => row.entryId === entryId))
    throw conflict();
  const entries = !entry
    ? current.filter((row) => row.entryId !== entryId)
    : kind === "create"
      ? [entry, ...current]
      : current.map((row) => (row.entryId === entryId ? entry : row));
  const pendingCreate = previous?.operations.find(
    (row) =>
      row.kind === "create" &&
      row.entryId === entryId &&
      !previous.uncertain?.includes(row.id),
  );
  // Collapse edits to an unsent create. Once submitted, keep the sent
  // payload intact so its acknowledgement can rebase later operations.
  const operations = pendingCreate
    ? previous!.operations.flatMap((row) =>
        row.entryId !== entryId
          ? [row]
          : entry && row.id === pendingCreate.id
            ? [{ ...row, entry }]
            : [],
      )
    : [...(previous?.operations ?? []), operation];
  const next: JournalDraft = {
    autoSave: previous?.operations.length ? previous.autoSave : true,
    characterId,
    entries,
    baseEntries: previous?.baseEntries ?? visible,
    operations,
    uncertain: previous?.uncertain,
    updatedAt: new Date().toISOString(),
  };
  if (operations.length) saveJournalDraft(next);
  else clearJournalDraft(characterId);
  staged("journal", characterId);
  return next;
}

// A background refresh may have replaced the row while its editor was open.
// Never borrow that newer row's timestamp for text based on an older copy.
function checkOpenEntry(
  visible: SheetJournalEntry[],
  editing: SheetJournalEntry,
) {
  const current = visible.find((row) => row.entryId === editing.entryId);
  if (
    current &&
    (current.title !== editing.title ||
      current.notes !== editing.notes ||
      current.category !== editing.category)
  )
    throw new AppError(
      "conflict",
      "This entry changed while you were editing. Copy your notes and reopen the updated entry before saving.",
    );
}
function saveDraft(
  owner: Owner,
  visible: SheetJournalEntry[],
  input: JournalInput,
  editing: SheetJournalEntry | null = null,
) {
  if (editing) {
    checkCharacter(owner.characterId, editing);
    checkOpenEntry(visible, editing);
  }
  const now = new Date().toISOString();
  const entry: SheetJournalEntry = {
    ...(editing ?? {
      entryId: "local-" + crypto.randomUUID(),
      characterId: owner.characterId,
      playerId: owner.playerId,
      createdAt: now,
    }),
    title: input.title,
    category: input.tags.join(", "),
    notes: input.notes,
    updatedAt: now,
    syncPending: true,
  };
  return queue(owner.characterId, visible, {
    id: crypto.randomUUID(),
    kind: editing ? "update" : "create",
    entryId: entry.entryId,
    entry,
  });
}

function removeDraft(
  characterId: string,
  visible: SheetJournalEntry[],
  entry: SheetJournalEntry,
) {
  checkCharacter(characterId, entry);
  checkOpenEntry(visible, entry);
  return queue(characterId, visible, {
    id: crypto.randomUUID(),
    kind: "delete",
    entryId: entry.entryId,
  });
}

function rejectedCreate(id: string, sent: JournalOperation) {
  const pending = loadJournalDraft(id);
  if (!pending?.operations.some((row) => row.id === sent.id)) return;
  const entry = pending.entries.find((row) => row.entryId === sent.entryId);
  const operations = pending.operations
    .filter(
      (row) => row.entryId !== sent.entryId || (entry && row.id === sent.id),
    )
    .map((row) => (row.id === sent.id ? { ...row, entry } : row));
  const next = {
    ...pending,
    operations,
    uncertain: pending.uncertain?.filter((value) => value !== sent.id),
  };
  if (operations.length) saveJournalDraft(next);
  else clearJournalDraft(id);
  return next;
}

export function createJournalService(api: JournalApi = client) {
  async function load(id: string, fresh = false) {
    const session = captureSession();
    const data = await api.loadJournalData(id, fresh);
    session.check();
    checkCharacter(id, data);
    for (const entry of data.journal) checkCharacter(id, entry);
    return { journal: data.journal };
  }

  function sync(
    id: string,
    events: {
      progress?: Progress;
      changed?: (draft: JournalDraft) => void;
    } = {},
  ) {
    return withResourceWrite("journal", id, async (session) => {
      if (!loadJournalDraft(id)?.operations.length) return;
      const data = await load(id);
      session.check();
      const remote = new Map(data.journal.map((row) => [row.entryId, row]));
      // An unsent create may have been deleted during the initial read.
      let latest = loadJournalDraft(id);
      if (!latest) return;
      for (const uncertain of latest.uncertain ?? []) {
        const operation = latest.operations.find((row) => row.id === uncertain);
        const entry = data.journal.find(
          (row) => row.clientMutationId === uncertain,
        );
        if (operation?.kind !== "create" || !entry)
          throw new AppError(
            "uncertain",
            "A journal creation has an unconfirmed result. Your notes are preserved. Check the campaign copy before refreshing. This entry will not be created again automatically.",
          );
        latest = acknowledgeJournalOperation(id, operation, entry);
        events.changed?.(latest);
      }
      const snapshot = latest.operations.map((row) => row.id);
      let completed = 0;
      const progress = () =>
        events.progress?.({
          completed,
          total: snapshot.length,
          label: `Saving journal changes ${completed} of ${snapshot.length}`,
        });
      progress();
      for (const operationId of snapshot) {
        session.check();
        latest = requireDraft(loadJournalDraft(id));
        const operation = latest.operations.find(
          (row) => row.id === operationId,
        );
        if (!operation) continue;
        const { entryId, kind, entry } = operation;
        const baseline = latest.baseEntries.find(
          (row) => row.entryId === entryId,
        );
        const server = remote.get(entryId);
        if (
          kind === "update" &&
          server &&
          entry &&
          server.title === entry.title &&
          server.category === entry.category &&
          server.notes === entry.notes
        ) {
          latest = acknowledgeJournalOperation(id, operation, server);
          events.changed?.(latest);
          completed++;
          progress();
          continue;
        }
        if (
          kind !== "create" &&
          (!baseline ||
            (!server && kind === "update") ||
            (server &&
              (server.updatedAt !== baseline.updatedAt ||
                server.notes !== baseline.notes ||
                server.title !== baseline.title ||
                server.category !== baseline.category)))
        )
          throw conflict();
        let response: SheetJournalEntry | undefined;
        if (kind === "delete") {
          if (server) {
            const result = await api.deleteJournalEntry({
              characterId: id,
              entryId,
              expectedUpdatedAt: server.updatedAt,
            });
            if (result.deletedEntryId !== entryId)
              throw new AppError(
                "uncertain",
                "The journal deletion could not be confirmed.",
              );
          }
          remote.delete(entryId);
        } else {
          if (!entry || entry.entryId !== entryId) throw conflict();
          checkCharacter(id, entry);
          const input = {
            characterId: id,
            title: entry.title,
            tags: entry.category
              .split(",")
              .map((value) => value.trim())
              .filter(Boolean),
            notes: entry.notes,
          };
          if (kind === "create") {
            saveJournalDraft({
              ...latest,
              uncertain: [...(latest.uncertain ?? []), operation.id],
            });
            try {
              response = await api.saveJournalEntry({
                ...input,
                clientMutationId: operation.id,
              });
            } catch (reason) {
              if (session.current() && definitelyNotApplied(reason)) {
                const next = rejectedCreate(id, operation);
                if (next) events.changed?.(next);
              }
              throw reason;
            }
          } else {
            response = await api.updateJournalEntry({
              ...input,
              entryId,
              expectedUpdatedAt: server!.updatedAt,
            });
          }
          session.check();
          checkCharacter(id, response);
          if (
            !response.entryId ||
            (kind === "update" && response.entryId !== entryId) ||
            (kind === "create" &&
              response.clientMutationId &&
              response.clientMutationId !== operation.id)
          )
            throw new AppError(
              "uncertain",
              "The campaign returned a different journal entry. Your draft is preserved.",
            );
          remote.set(response.entryId, response);
        }
        session.check();
        latest = acknowledgeJournalOperation(id, operation, response);
        events.changed?.(latest);
        completed++;
        progress();
      }
      session.check();
      latest = requireDraft(loadJournalDraft(id));
      if (!latest.operations.length) clearJournalDraft(id);
      updateResourceCache(id, { journal: latest.entries });
      return latest;
    });
  }
  return { load, saveDraft, removeDraft, sync };
}
export const journalService = createJournalService();
