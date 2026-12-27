import type { AppModal } from "./core";
import {
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import {
  saveCachedSheetData,
  type SheetCharacter,
  type SheetBootstrap,
  type SheetJournalEntry,
} from "../google-sheets-api";
import { journalService, type JournalInput } from "./services/journal";
import type { JournalDraft } from "./journalStorage";
import { useResourceSync } from "./useResourceSync";
type JournalContext = {
  characterLoadRequestRef?: RefObject<number>;
  cacheBaseRef: RefObject<SheetBootstrap | null>;
  selectedCharacter: SheetCharacter | undefined;
  selectedCharacterIdRef: RefObject<string>;
  setModal: Dispatch<SetStateAction<AppModal>>;
};
export function useJournal(getContext: () => JournalContext) {
  const [journalEntries, setJournalEntries] = useState<SheetJournalEntry[]>([]);
  const [editingJournalEntry, setEditingJournalEntry] =
    useState<SheetJournalEntry | null>(null);
  const [journalDraftDirty, setJournalDraftDirty] = useState(false);

  const {
    run,
    syncing: journalSyncing,
    error: journalSyncError,
    setError: setJournalSyncError,
    progress: journalProgress,
  } = useResourceSync(getContext);

  function persistJournalCache(nextJournal: SheetJournalEntry[]) {
    const { cacheBaseRef, selectedCharacterIdRef } = getContext();
    const base = cacheBaseRef.current;
    if (!base || base.selectedCharacterId !== selectedCharacterIdRef.current)
      return;
    const next = { ...base, journal: nextJournal };
    cacheBaseRef.current = next;
    saveCachedSheetData(next);
  }

  function showDraft(draft: JournalDraft) {
    setJournalEntries(draft.entries);
    setJournalDraftDirty(draft.operations.length > 0);
  }
  function finishEdit(draft: JournalDraft) {
    showDraft(draft);
    setJournalSyncError("");
    persistJournalCache(draft.entries);
    setEditingJournalEntry(null);
    getContext().setModal(null);
  }

  async function saveCampaignJournalEntry(input: JournalInput) {
    const { selectedCharacter } = getContext();
    if (!selectedCharacter) return;
    finishEdit(
      journalService.saveDraft(
        selectedCharacter,
        journalEntries,
        input,
        editingJournalEntry,
      ),
    );
  }

  async function removeCampaignJournalEntry() {
    const { selectedCharacter } = getContext();
    if (!selectedCharacter || !editingJournalEntry) return;
    finishEdit(
      journalService.removeDraft(
        selectedCharacter.characterId,
        journalEntries,
        editingJournalEntry,
      ),
    );
  }

  async function syncJournalToCampaign() {
    const id = getContext().selectedCharacter?.characterId;
    if (!id) return;
    await run(id, async (active, progress) => {
      const saved = await journalService.sync(id, {
        progress,
        changed: (draft) => {
          if (active()) showDraft(draft);
        },
      });
      if (saved && active()) persistJournalCache(saved.entries);
    });
  }
  return {
    journalDraftDirty,
    setJournalDraftDirty,
    journalSyncing,
    journalSyncError,
    setJournalSyncError,
    journalProgress,
    syncJournalToCampaign,
    persistJournalCache,
    saveCampaignJournalEntry,
    removeCampaignJournalEntry,
    journalEntries,
    setJournalEntries,
    editingJournalEntry,
    setEditingJournalEntry,
  };
}
