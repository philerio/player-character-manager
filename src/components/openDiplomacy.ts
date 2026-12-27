import type { Launch } from "../../shared/diplomacy";
export function openDiplomacy(detail: Launch = {}) {
  window.dispatchEvent(new CustomEvent("pcm-diplomacy", { detail }));
}
