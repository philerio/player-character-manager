import { logout, sendJournalEntryToDiscord } from "../google-sheets-api";
import type { JournalView } from "../components/JournalViews";
import type { useAppController } from "./useAppController";
import type { ComponentProps } from "react";

export function useAccountCommands(
  controller: ReturnType<typeof useAppController>,
) {
  const onSignOut: ComponentProps<"button">["onClick"] = () => {
    const {
      setAuthenticated,
      setCharacters,
      selectedCharacterIdRef,
      setSelectedCharacterId,
    } = controller;
    void logout()
      .catch(() => {})
      .finally(() => {
        selectedCharacterIdRef.current = "";
        setSelectedCharacterId("");
        setAuthenticated(false);
        setCharacters([]);
      });
  };

  const onSendJournal: ComponentProps<typeof JournalView>["onSend"] = async (
    entry,
  ) => {
    const { selectedCharacter } = controller;

    if (!selectedCharacter) throw new Error("Select a character first.");
    if (entry.syncPending || entry.entryId.startsWith("local-"))
      throw new Error(
        "Wait for this journal entry to sync before sending it to Discord.",
      );
    await sendJournalEntryToDiscord({
      characterId: selectedCharacter.characterId,
      entryId: entry.entryId,
    });
  };
  return { onSignOut, onSendJournal };
}
