import { useState } from "react";
import type { CharacterSheet } from "../../shared/characterSheet";
import {
  type MagicChange,
  type Spell,
  spellLimits,
  spellsAt,
  usage,
} from "../../shared/magic";
import {
  type Source,
  progressions,
  sourcesFor,
  usesBook,
} from "../../shared/spellSlots";
import { useMagic } from "../app/services/magic";
import "./MagicPanel.css";

const level = (rank: number) => rank + ([, "st", "nd", "rd"][rank] ?? "th");
type Save = (change: MagicChange) => Promise<boolean>;

export function MagicPanel({
  sheet,
  dm,
  disabled,
  editing,
  reload,
}: {
  sheet: CharacterSheet;
  dm: boolean;
  disabled: boolean;
  editing: boolean;
  reload?: () => void;
}) {
  const { book, busy, error, refresh, save } = useMagic(
    sheet.characterId,
    sheet.revision,
  );
  const [source, select] = useState<Source>(
    () =>
      sourcesFor(sheet.classes).find((key) =>
        spellLimits(sheet, key).some((s) => s.capacity),
      ) ?? sourcesFor(sheet.classes)[0],
  );
  const [rank, pick] = useState<number>();
  const [message, tell] = useState("");
  const outdated = book && book.sheetRevision !== sheet.revision;
  const entries = book?.entries ?? [];
  const choices = [
    ...new Set([...sourcesFor(sheet.classes), ...entries.map((s) => s.source)]),
  ];
  const slots = spellLimits(sheet, source);
  const arcane = usesBook(source);
  const { career, tradition, first, rows } = progressions[source];
  const rowsHere = entries
    .filter((s) => s.source === source)
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  const available = slots.some((s) => s.capacity);
  const noLevels = !slots.some((s) => s.base);
  const classLevel = sheet.classes.find((c) =>
    sourcesFor([c]).includes(source),
  )?.level;
  const total = (k: "ready" | "spent") =>
    rowsHere.reduce((n, s) => n + s[k], 0);
  async function submit(change: MagicChange) {
    tell("");
    const confirmed = await save(change);
    if (confirmed) {
      const name =
        change.kind === "add"
          ? change.name
          : entries.find((s) => s.id === change.id)?.name;
      tell(
        (change.kind === "cast"
          ? "Cast one copy of "
          : change.kind === "remove"
            ? "Removed "
            : "Saved ") +
          name +
          ".",
      );
      if (change.kind === "add") pick(undefined);
    }
    return confirmed;
  }
  return (
    <div className="magic-panel">
      <div className="magic-controls">
        {choices.length > 1 ? (
          <label>
            Spell source
            <select
              name="spellSource"
              value={source}
              disabled={busy}
              onChange={(e) => {
                select(e.target.value as Source);
                pick(undefined);
                tell("");
              }}
            >
              {choices.map((key) => (
                <option key={key}>{key}</option>
              ))}
            </select>
          </label>
        ) : (
          <strong>
            {source} · {arcane ? "Spellbook" : "Divine spells"}
          </strong>
        )}
        <button
          type="button"
          onClick={() => {
            tell("");
            pick(undefined);
            void refresh();
          }}
          disabled={busy}
        >
          Refresh spells
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {outdated && (
        <p role="alert">
          The saved sheet has changed.{" "}
          {editing ? (
            "Finish editing and reopen the sheet."
          ) : (
            <button type="button" onClick={reload}>
              Reload sheet
            </button>
          )}
        </p>
      )}
      {busy && !book && <p role="status">Checking spell records…</p>}
      {book && !outdated && (
        <>
          {editing && (
            <p className="magic-caution">
              Choose Done to use magic with your saved scores and levels.
            </p>
          )}
          <fieldset disabled={busy || disabled || editing}>
            <div className="magic-caption">
              <span>
                {arcane ? "Study" : "Pray for"} {tradition} spells
              </span>
              <strong>
                {total("ready")} ready · {total("spent")} spent
              </strong>
            </div>
            {noLevels && (
              <p className="magic-caution">
                {classLevel == null || classLevel < first
                  ? career +
                    " spells from this list begin at class level " +
                    first +
                    "."
                  : "This casting class is inactive."}{" "}
                Saved entries stay on file.
              </p>
            )}
            {classLevel != null &&
              classLevel >= first + rows.length &&
              career !== "Ranger" &&
              career !== "Paladin" && (
                <p>
                  Using the last printed row, level {first + rows.length - 1}.
                  Check further advancement with the DM.
                </p>
              )}
            {available && (
              <>
                <p>
                  Choose a spell level to{" "}
                  {arcane ? "record a spell" : "prepare a prayer"}. Counts show
                  free slots.
                </p>
                <div className="magic-slots">
                  {slots
                    .filter((s) => s.base > 0)
                    .map((slot) => {
                      const { remaining } = usage(entries, source, slot);
                      return (
                        <button
                          type="button"
                          key={slot.rank}
                          disabled={slot.locked}
                          aria-pressed={slot.rank === rank}
                          data-rank={slot.rank}
                          onClick={() => {
                            pick(slot.rank === rank ? undefined : slot.rank);
                            tell("");
                          }}
                        >
                          <span>{level(slot.rank)}</span>
                          <strong>
                            {slot.locked
                              ? "Locked"
                              : remaining < 0
                                ? "Over by " + -remaining
                                : remaining + " / " + slot.capacity}
                          </strong>
                          <small>
                            {slot.locked
                              ? "WIS " + slot.required
                              : slot.bonus
                                ? "+" + slot.bonus + " bonus"
                                : "free"}
                          </small>
                        </button>
                      );
                    })}
                </div>
                {slots.some((s) => s.base && s.locked) && (
                  <p className="magic-caution">
                    {slots
                      .filter((s) => s.base && s.locked)
                      .map(
                        (s) =>
                          level(s.rank) +
                          "-level spells require Wisdom " +
                          s.required +
                          ".",
                      )
                      .join(" ")}
                  </p>
                )}
              </>
            )}
            {rank != null && slots[rank - 1]?.capacity > 0 && (
              <SpellForm
                key={source + rank}
                source={source}
                rank={rank}
                entries={rowsHere}
                canPrepare={
                  usage(entries, source, slots[rank - 1]).remaining > 0
                }
                dm={dm}
                save={submit}
                close={() => pick(undefined)}
              />
            )}
            {rowsHere.length > 0 && (
              <div className="magic-list">
                {slots.map((slot) => {
                  const { spells, remaining } = usage(rowsHere, source, slot);
                  if (!spells.length) return null;
                  return (
                    <section key={slot.rank} className="spell-rank">
                      <h5>
                        {level(slot.rank)} level{" "}
                        <small>
                          {slot.capacity} slots
                          {slot.bonus
                            ? " · includes " + slot.bonus + " from Wisdom"
                            : ""}
                        </small>
                      </h5>
                      {!slot.capacity ? (
                        <p className="magic-caution">
                          Unavailable ·{" "}
                          {slot.base && slot.locked
                            ? "requires Wisdom " + slot.required
                            : "requires active " +
                              career +
                              " level " +
                              slot.from}
                          .
                        </p>
                      ) : (
                        remaining < 0 && (
                          <p className="magic-caution">
                            Over capacity by {-remaining}. Release excess copies
                            or clear spent slots after rest to resume casting.
                          </p>
                        )
                      )}
                      {spells.map((spell) => (
                        <SpellRow
                          key={spell.id}
                          spell={spell}
                          canCast={slot.capacity > 0 && remaining >= 0}
                          canPrepare={remaining > 0}
                          save={submit}
                        />
                      ))}
                    </section>
                  );
                })}
              </div>
            )}
            <p className="magic-feedback" role="status">
              {busy ? "Saving…" : message}
            </p>
            {rowsHere.some((s) => s.spent > 0) && (
              <p>
                Spent slots stay used. After rest, open Manage to recover the
                same spells or clear spent slots for different ones.
              </p>
            )}
          </fieldset>
        </>
      )}
    </div>
  );
}

function SpellForm({
  source,
  rank,
  entries,
  dm,
  canPrepare,
  save,
  close,
}: {
  source: Source;
  rank: number;
  entries: Spell[];
  dm: boolean;
  canPrepare: boolean;
  save: Save;
  close: () => void;
}) {
  const arcane = usesBook(source);
  const list = spellsAt(source, rank).filter(
    (n) => !entries.some((s) => s.rank === rank && s.name === n),
  );
  const [chosen, pick] = useState("");
  const [custom, setName] = useState("");
  const [book, setBook] = useState(
    entries.find((s) => s.book)?.book ?? "Spellbook",
  );
  const [notes, setNotes] = useState("");
  const name = chosen === "custom" ? custom.trim() : chosen;
  const add = (prepare: boolean) =>
    save({
      kind: "add",
      source,
      rank,
      prepare,
      name,
      book: arcane ? book : "",
      notes,
    });
  return (
    <div className="spell-editor">
      <div className="magic-fields">
        <label>
          {level(rank)}-level spell
          <select
            name="spellName"
            value={chosen}
            onChange={(e) => pick(e.target.value)}
          >
            <option value="">Choose a spell</option>
            {list.map((n) => (
              <option key={n}>{n}</option>
            ))}
            {dm && <option value="custom">Custom spell…</option>}
          </select>
        </label>
        {chosen === "custom" && (
          <label>
            Custom spell
            <input
              name="customSpell"
              value={custom}
              maxLength={100}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
        )}
        {arcane && (
          <label>
            Spellbook
            <input
              name="spellbook"
              maxLength={100}
              value={book}
              onChange={(e) => setBook(e.target.value)}
            />
          </label>
        )}
        <label>
          Notes
          <input
            name="spellNotes"
            placeholder="Page, components or DM ruling"
            maxLength={500}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>
      </div>
      {arcane && (
        <p>
          Record a spell after learning it. Leave the book blank if you know the
          spell but have no copy to study.
        </p>
      )}
      {!canPrepare && (
        <p>All slots are in use. You can still record the spell.</p>
      )}
      {!list.length && (
        <p>All printed spells at this level are already listed below.</p>
      )}
      <div className="magic-actions">
        <button
          type="button"
          className="magic-primary"
          disabled={!name || !canPrepare || (arcane && !book.trim())}
          onClick={() => void add(true)}
        >
          {arcane ? "Record & prepare" : "Prepare spell"}
        </button>
        <button type="button" disabled={!name} onClick={() => void add(false)}>
          {arcane ? "Record only" : "Save for later"}
        </button>
        <button type="button" onClick={close}>
          Cancel
        </button>
      </div>
    </div>
  );
}
function SpellRow({
  spell,
  canCast,
  canPrepare,
  save,
}: {
  spell: Spell;
  canCast: boolean;
  canPrepare: boolean;
  save: Save;
}) {
  const [mode, setMode] = useState<"view" | "edit" | "remove">("view");
  const [book, setBook] = useState(spell.book);
  const [notes, setNotes] = useState(spell.notes);
  const { id, source, ready, spent } = spell;
  const arcane = usesBook(source);
  const canStudy = !arcane || !!spell.book;
  async function act(
    kind: "cast" | "release" | "prepare" | "remove" | "clear" | "recover",
  ) {
    if (await save({ kind, id })) setMode("view");
  }
  return (
    <div className="spell-row" aria-label={spell.name} role="group">
      <div className="spell-line">
        <div>
          <strong>{spell.name}</strong>
          {spell.custom && " · DM"}
          <small>
            {ready} ready · {spent} spent
            {arcane ? " · " + (spell.book || "No book") : ""}
          </small>
          {spell.notes && <small>{spell.notes}</small>}
        </div>
        <div className="magic-actions">
          {ready > 0 && (
            <button
              type="button"
              className="magic-primary"
              disabled={!canCast}
              onClick={() => void act("cast")}
            >
              Cast
            </button>
          )}
          <button
            type="button"
            disabled={!canPrepare || !canStudy}
            onClick={() => void act("prepare")}
          >
            Prepare +1
          </button>
          <button
            type="button"
            onClick={() => {
              setBook(spell.book);
              setNotes(spell.notes);
              setMode(mode === "view" ? "edit" : "view");
            }}
          >
            {mode === "view" ? "Manage" : "Close"}
          </button>
        </div>
      </div>
      {mode === "edit" && (
        <div className="spell-editor">
          <div className="magic-actions">
            {!!ready && (
              <button type="button" onClick={() => void act("release")}>
                Release 1 prepared copy
              </button>
            )}
            {!ready && !spent && (
              <button type="button" onClick={() => setMode("remove")}>
                Remove spell
              </button>
            )}
          </div>
          {!!spent && (
            <>
              <p>
                After resting and {arcane ? "studying" : "praying"}, recover all{" "}
                {spent} spent copies of this spell or free their slots.
              </p>
              <div className="magic-actions">
                <button
                  type="button"
                  disabled={!canStudy || !canCast}
                  onClick={() => void act("recover")}
                >
                  Recover {spent}
                </button>
                <button type="button" onClick={() => void act("clear")}>
                  Clear spent slots
                </button>
              </div>
            </>
          )}
          <div className="magic-fields">
            {arcane && (
              <label>
                Spellbook
                <input
                  value={book}
                  maxLength={100}
                  onChange={(e) => setBook(e.target.value)}
                />
              </label>
            )}
            <label>
              Notes
              <input
                value={notes}
                maxLength={500}
                onChange={(e) => setNotes(e.target.value)}
              />
            </label>
            <button
              type="button"
              disabled={book === spell.book && notes === spell.notes}
              onClick={async () => {
                if (await save({ kind: "edit", id, book, notes }))
                  setMode("view");
              }}
            >
              Save details
            </button>
          </div>
        </div>
      )}
      {mode === "remove" && (
        <div className="magic-actions">
          <span>Remove {spell.name} from this record?</span>
          <button type="button" onClick={() => void act("remove")}>
            Confirm removal
          </button>
          <button type="button" onClick={() => setMode("view")}>
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
