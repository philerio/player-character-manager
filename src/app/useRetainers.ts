import {
  useState,
  type Dispatch,
  type SetStateAction,
  type RefObject,
} from "react";
import type {
  SheetCharacter,
  SheetRecurringExpense,
  SheetRetainer,
} from "../google-sheets-api";
import type { AppModal } from "./core";
import { loadRetainerDraft, type RetainerLocalDraft } from "./retainerStorage";
import { retainerService, type RetainerInput } from "./services/retainers";
import { useResourceSync } from "./useResourceSync";

type RetainersContext = {
  characterLoadRequestRef?: RefObject<number>;
  selectedCharacter: SheetCharacter | undefined;
  setModal: Dispatch<SetStateAction<AppModal>>;
  setRecurringExpenses: Dispatch<SetStateAction<SheetRecurringExpense[]>>;
  selectedCharacterIdRef: RefObject<string>;
};

export function useRetainers(getContext: () => RetainersContext) {
  const {
    run,
    progress: retainerProgress,
    syncing: retainerSyncing,
    setSyncing: setRetainerSyncing,
    error: retainerSyncError,
    setError: setRetainerSyncError,
  } = useResourceSync(getContext);
  const [retainers, setRetainers] = useState<SheetRetainer[]>([]);
  const [retainerDraftDirty, setRetainerDraftDirty] = useState(false);

  const [retainerLastSyncedAt, setRetainerLastSyncedAt] = useState("");
  const [editingRetainer, setEditingRetainer] = useState<SheetRetainer | null>(
    null,
  );
  const [retainerKind, setRetainerKind] = useState<"individual" | "force">(
    "individual",
  );

  function showEdit(draft: RetainerLocalDraft) {
    setRetainers(draft.retainers);
    setRetainerDraftDirty(true);
    setRetainerSyncError("");
  }
  function persistLocalRetainers(characterId: string, next: SheetRetainer[]) {
    showEdit(retainerService.persist(characterId, retainers, next));
  }
  async function saveRetainerRecord(input: RetainerInput) {
    const { selectedCharacter, setModal } = getContext();
    if (!selectedCharacter) return;
    showEdit(
      retainerService.saveDraft(
        selectedCharacter.characterId,
        retainers,
        input,
        editingRetainer,
      ),
    );
    setEditingRetainer(null);
    setModal(null);
  }
  async function removeRetainerRecord(retainer: SheetRetainer) {
    const { selectedCharacter } = getContext();
    if (!selectedCharacter) return;
    showEdit(
      retainerService.removeDraft(
        selectedCharacter.characterId,
        retainers,
        retainer,
      ),
    );
  }

  async function syncRetainersToCampaign() {
    const { selectedCharacter, setRecurringExpenses } = getContext();
    if (!selectedCharacter) return;
    const characterId = selectedCharacter.characterId;
    await run(characterId, async (active, progress) => {
      try {
        const saved = await retainerService.sync(characterId, {
          progress,
          changed(draft, write) {
            if (!active()) return;
            setRetainers(draft.retainers);
            if (!write) return;
            const { sent, result } = write;
            setRecurringExpenses((items) => {
              const filtered = items.filter(
                (item) =>
                  item.sourceType !== "retainer" ||
                  (item.sourceId !== sent.retainerId &&
                    item.sourceId !== result.retainer.retainerId),
              );
              return result.schedule
                ? [result.schedule, ...filtered]
                : filtered;
            });
          },
        });
        if (active() && saved) {
          setRetainers(saved.retainers);
          setRetainerDraftDirty(saved.dirty);
          setRetainerLastSyncedAt(new Date().toISOString());
        }
      } catch (error) {
        if (active())
          setRetainerDraftDirty(Boolean(loadRetainerDraft(characterId)));
        throw error;
      }
    });
  }

  async function refreshRetainersFromCampaign() {
    const id = getContext().selectedCharacter?.characterId;
    if (!id) return;
    if (
      loadRetainerDraft(id) &&
      !window.confirm(
        "Refresh Player Data will discard the unsynced retainer/fighting-force changes on this device. Continue?",
      )
    )
      return;
    await run(id, async (active) => {
      const data = await retainerService.replaceDraft(id, active);
      if (!data || !active()) return;
      setRetainers(data.retainers);
      setRetainerDraftDirty(false);
      setRetainerLastSyncedAt(new Date().toISOString());
    });
  }
  return {
    retainerProgress,
    persistLocalRetainers,
    saveRetainerRecord,
    removeRetainerRecord,
    syncRetainersToCampaign,
    refreshRetainersFromCampaign,
    retainers,
    setRetainers,
    retainerDraftDirty,
    setRetainerDraftDirty,
    retainerSyncing,
    setRetainerSyncing,
    retainerSyncError,
    setRetainerSyncError,
    retainerLastSyncedAt,
    setRetainerLastSyncedAt,
    editingRetainer,
    setEditingRetainer,
    retainerKind,
    setRetainerKind,
  };
}
