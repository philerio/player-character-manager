import { useEffect, useId, useState } from "react";
import type { LetterInput, NpcSuggestion } from "../../shared/mail";
import { postSheetAction } from "../google-sheets-api";
import { captureSession } from "../app/services/campaign";
import { signature } from "./NpcDirectory";

export type Voice = {
  name: string;
  title: string;
  npc?: NpcSuggestion;
  characterId?: string;
};
export function dmSender(voice: Voice): LetterInput["from"] {
  if (voice.npc) return { voice: "npc", npcId: voice.npc.npcId };
  if (voice.characterId)
    return { voice: "character", characterId: voice.characterId };
  const name = voice.name.trim(),
    title = voice.title.trim();
  if (!name || name.toLowerCase() === "dm") return { voice: "dm" };
  return { voice: "mask", name, ...(title ? { title } : {}) };
}

type Suggestion = { id: string; value: Voice; label: string; detail: string };
export function SendAs({
  voice,
  change,
  characters,
}: {
  voice: Voice;
  change: (voice: Voice) => void;
  characters: { name: string; id: string }[];
}) {
  const id = useId();
  const [open, show] = useState(false),
    [index, point] = useState(-1);
  const [result, update] = useState<{
    query: string;
    matches: NpcSuggestion[];
    failed?: boolean;
  }>();
  const typed = voice.name.trim();
  const sender = dmSender(voice);
  const query = sender.voice === "mask" && open ? typed : "";
  useEffect(() => {
    if (!query) return;
    let current = true;
    const session = captureSession();
    const timer = setTimeout(async () => {
      try {
        session.check();
        const { matches } = await postSheetAction("mail.suggest", { query });
        if (current && session.current()) update({ query, matches });
      } catch {
        if (current && session.current())
          update({ query, matches: [], failed: true });
      }
    }, 180);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query]);
  const suggestions: Suggestion[] = query
    ? characters
        .filter((c) => c.name.toLowerCase().includes(query.toLowerCase()))
        .map((c) => ({
          id: "pc:" + c.id,
          value: { characterId: c.id, name: c.name, title: "" },
          label: c.name,
          detail: "Your character",
        }))
    : [];
  if (query && result?.query === query)
    for (const n of result.matches) {
      suggestions.push({
        id: n.npcId,
        value: { name: n.name, npc: n, title: "" },
        label: signature(n),
        detail: [n.category ?? "Directory", n.location]
          .filter(Boolean)
          .join(" · "),
      });
    }
  const picks = suggestions.slice(0, 5);
  function pick(item: Suggestion) {
    change(item.value);
    point(-1);
    show(false);
  }
  return (
    <div
      className="letter-sender"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          show(false);
          point(-1);
        }
      }}
    >
      <label htmlFor={id}>Send as</label>
      <input
        type="text"
        id={id}
        name="sendAs"
        role="combobox"
        placeholder="DM"
        maxLength={120}
        autoComplete="off"
        value={voice.name}
        aria-autocomplete="list"
        aria-expanded={!!picks.length}
        aria-controls={picks.length ? id + "-choices" : undefined}
        aria-activedescendant={picks[index] ? id + "-" + index : undefined}
        aria-describedby={id + "-hint"}
        onFocus={() => show(true)}
        onChange={(e) => {
          point(-1);
          show(true);
          change({
            name: e.target.value,
            title:
              e.target.value.trim() && sender.voice === "mask"
                ? voice.title
                : "",
          });
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter") {
            e.preventDefault();
            if (picks[index]) pick(picks[index]);
            else show(false);
          }
          if (e.key === "Escape" && open && query) {
            e.preventDefault();
            e.stopPropagation();
            show(false);
            point(-1);
          }
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            show(true);
            if (picks.length)
              point(
                e.key === "ArrowDown"
                  ? (index + 1) % picks.length
                  : index <= 0
                    ? picks.length - 1
                    : index - 1,
              );
          }
        }}
      />
      {!!picks.length && (
        <div
          className="letter-suggestions"
          id={id + "-choices"}
          role="listbox"
          aria-label="Matching senders"
        >
          {picks.map((p, i) => (
            <button
              type="button"
              key={p.id}
              id={id + "-" + i}
              role="option"
              aria-selected={i === index}
              tabIndex={-1}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(p)}
            >
              <strong>{p.label}</strong>
              <small>{p.detail}</small>
            </button>
          ))}
        </div>
      )}
      <small id={id + "-hint"} aria-live="polite">
        {voice.npc
          ? ["Directory", voice.npc.title, voice.npc.location]
              .filter(Boolean)
              .join(" · ")
          : voice.characterId
            ? "Your character"
            : sender.voice === "dm"
              ? "Leave blank for DM or type a name."
              : result?.query === typed && result.failed
                ? "Suggestions unavailable. You can still use this name for this conversation."
                : "This conversation only. Choose a match to use a saved identity."}
      </small>
      {sender.voice === "mask" && (
        <label>
          Title (optional)
          <input
            name="maskTitle"
            maxLength={160}
            value={voice.title}
            onFocus={() => show(false)}
            onChange={(e) => change({ ...voice, title: e.target.value })}
          />
        </label>
      )}
    </div>
  );
}
