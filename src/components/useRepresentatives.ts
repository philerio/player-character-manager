import { useEffect, useState } from "react";
import {
  statusOf,
  type Registry,
  type Mission,
  type Entry,
} from "../../shared/diplomacy";
import { postSheetAction } from "../google-sheets-api";

export function useRepresentatives(
  characterId?: string,
  rosterVersion?: string,
) {
  const [state, set] = useState<{ pc: string; book?: Registry }>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!characterId) return;
    const pc = characterId;
    let seq = 0;
    function read() {
      const check = ++seq;
      if (document.hidden) return;
      if (!navigator.onLine) {
        set({ pc });
        return;
      }
      void postSheetAction("diplomacy.mine", { characterId: pc })
        .then((book) => {
          if (check === seq) set({ pc, book });
        })
        .catch(() => {
          if (check === seq) set({ pc });
        });
    }
    read();
    const timer = window.setInterval(read, 30000);
    const events = [
      "focus",
      "pcm-diplomacy-update",
      "pcm-holding-refresh",
      "offline",
      "online",
    ];
    events.forEach((key) => window.addEventListener(key, read));
    document.addEventListener("visibilitychange", read);
    return () => {
      seq++;
      window.clearInterval(timer);
      events.forEach((key) => window.removeEventListener(key, read));
      document.removeEventListener("visibilitychange", read);
    };
  }, [characterId, attempt, rosterVersion]);
  const current = state?.pc === characterId ? state : undefined;
  return {
    book: current?.book,
    failed: !!current && !current.book,
    refresh: () => retry((n) => n + 1),
  };
}
export function assignment(book: Registry | undefined, id: string) {
  return book?.missions.find(
    (m) => m.retainer === id && (m.back === undefined || m.back > book.now),
  );
}
export function legLabel(m: Entry<Mission>, now: number) {
  const returning = m.back != null;
  const end = m.back ?? m.arrival;
  if (end <= now) return "";
  const begin = returning ? m.updated : m.departed;
  const ms = 86400000;
  const days = begin ? Math.ceil((end - begin) / ms) : 0;
  return (
    (days > 1
      ? "Day " +
        Math.max(1, Math.min(days, Math.floor((now - begin!) / ms) + 1)) +
        " of " +
        days +
        " · "
      : "") +
    (returning ? "Back " : "Arrives ") +
    new Date(end).toLocaleString("en-US", {
      timeZone: "America/New_York",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }) +
    " ET"
  );
}
export const mandateHints = {
  Messenger: "Deliver the message and return with an answer.",
  Negotiator: "Discuss terms and bring them back for approval.",
  Plenipotentiary: "Agree within the instructions you give.",
};
export function greeting(name: string, as?: string) {
  return (
    "To " +
    name.replace(/^Local authority of /, "the local authority of ") +
    ",\n\n" +
    (as ? "I write as " + as + ". " : "")
  );
}
export function currentTerms(
  book: Registry,
  faction: string,
  capacity?: string,
) {
  return book.terms.filter((t) => {
    if (
      !t.factions.includes(faction) ||
      !["Active", "Upcoming"].includes(statusOf(t, book.today))
    )
      return false;
    if (!capacity || capacity === "self") return true;
    if (capacity.startsWith("land:"))
      return t.lands.includes(capacity.slice(5));
    return t.factions.includes(capacity.slice(8));
  });
}
