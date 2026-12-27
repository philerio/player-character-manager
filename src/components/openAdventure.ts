export type AdventureLaunch = { characterId?: string; location?: string };
export function openAdventure(detail: AdventureLaunch = {}) {
  window.dispatchEvent(new CustomEvent("pcm-adventure", { detail }));
}
export function adventureChanged() {
  for (const name of [
    "pcm-chat-refresh",
    "pcm-chat-changed",
    "pcm-decisions-changed",
    "pcm-account-refresh",
    "pcm-travel-changed",
  ])
    window.dispatchEvent(new Event(name));
}
