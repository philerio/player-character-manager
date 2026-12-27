import type { ReactNode } from "react";
import type { abilityModifiers } from "../../shared/abilityModifiers";
import {
  fieldNames,
  type Scores,
  type SheetPatch,
} from "../../shared/characterSheet";
import "./AbilityModifiers.css";

function signed(n: number) {
  return n > 0 ? "+" + n : String(n);
}
function line(title: string, value: ReactNode) {
  return (
    <div>
      <dt>{title}</dt>
      <dd>{value}</dd>
    </div>
  );
}
function note(text: ReactNode) {
  return <p className="modifier-note">{text}</p>;
}
function bonusText({ rank, slots }: { rank: number; slots: number }) {
  return "+" + slots + " " + ["1st", "2nd", "3rd", "4th"][rank - 1];
}
const review = "No table entry. Ask the DM to review this score.";

export function strengthText({ strength, exceptionalStrength: p }: SheetPatch) {
  if (strength !== 18 || p == null) return strength;
  if (p === 0) return "18/0";
  return "18/" + (p === 100 ? "00" : String(p).padStart(2, "0"));
}

export function AbilityModifiers({
  fields,
  results,
  preview,
  sequential,
  waiting,
  bard,
}: {
  fields: SheetPatch;
  results: ReturnType<typeof abilityModifiers>;
  preview: boolean;
  sequential: boolean;
  waiting: boolean;
  bard: boolean;
}) {
  const {
    strength: s,
    intelligence: { languages, arcane },
    wisdom: { mental, divine },
    dexterity: d,
    constitution: c,
    charisma: ch,
  } = results;
  function group(key: keyof Scores, reference: string, content: ReactNode) {
    const score = key === "strength" ? strengthText(fields) : fields[key];
    return (
      <section className={"modifier-" + key}>
        <h5>
          {fieldNames[key]} · {score ?? "—"}
          <small>{reference}</small>
        </h5>
        {score == null
          ? note("Enter " + fieldNames[key] + " to see modifiers.")
          : (content ?? note(review))}
      </section>
    );
  }
  return (
    <>
      {preview && <h4>Ability modifiers · preview</h4>}
      <p className="record-hint">
        Based on {preview ? "the scores above" : "your saved scores"} and class
        levels. These modifiers leave your recorded HP and AC unchanged.
      </p>
      {results.unknownClass &&
        note(
          "Ask the DM to check the class. Only recognized classes contribute class-specific modifiers.",
        )}
      {results.missingLevel &&
        note(
          "Enter the missing class level to confirm level-dependent benefits.",
        )}
      <div className="record-modifiers">
        {group(
          "strength",
          s?.giant ? "DMG 145" : "PHB 9",
          s && (
            <>
              {s.band && note("Exceptional Strength · " + s.band)}
              {s.giant && note("Giant strength reference")}
              {s.checkPercentile &&
                note(
                  waiting
                    ? "Using plain 18 while the previous class is inactive."
                    : "Using plain 18. Ask the DM to check exceptional Strength for this class.",
                )}
              <dl>
                {line("Melee to hit", signed(s.hit))}
                {line("Melee damage", signed(s.damage))}
                {line("Weight allowance", signed(s.weight) + " gp wt.")}
                {line("Open doors", s.doors.join(" in "))}
                {s.locked && line("Force a locked door", s.locked.join(" in "))}
                {line("Bend bars / lift gates", s.bend + "%")}
              </dl>
              {s.locked &&
                note(
                  "One attempt for a locked, barred or magically held door.",
                )}
              {results.monk &&
                note("Monks receive no Strength bonus to hit or damage.")}
            </>
          ),
        )}
        {group(
          "intelligence",
          "PHB 10",
          <>
            {languages ? (
              <>
                <dl>
                  {line(
                    "Additional languages",
                    languages.count ?? languages.base,
                  )}
                </dl>
                {languages.count == null
                  ? note("Base allowance before racial limits.")
                  : languages.base !== languages.count &&
                    note(
                      fields.race +
                        " limit applied to a base of " +
                        languages.base +
                        " (PHB 15–17).",
                    )}
              </>
            ) : (
              note("Languages · " + review)
            )}
            {arcane.map(({ name, spells }, i) => (
              <div key={i}>
                <h6>{name} · arcane spells</h6>
                {spells.current === 0 ? (
                  note("Begins at class level " + spells.firstLevel + ".")
                ) : (
                  <>
                    <dl>
                      {line(
                        "Spell level by class",
                        spells.current ?? "Unknown",
                      )}
                      {line(
                        "Chance to learn",
                        spells.learn == null ? "DM review" : spells.learn + "%",
                      )}
                      {spells.learn != null &&
                        line(
                          "Known per spell level",
                          spells.minimum + "–" + spells.maximum,
                        )}
                    </dl>
                    {note("Intelligence does not restrict spell levels.")}
                  </>
                )}
              </div>
            ))}
          </>,
        )}
        {group(
          "wisdom",
          "PHB 11",
          <>
            {mental == null ? (
              note(review)
            ) : (
              <dl>{line("Mental saves", signed(mental))}</dl>
            )}
            {note("Only against magic that attacks the will.")}
            {divine.map(({ name, spells }, i) => (
              <div key={i}>
                <h6>{name} · divine spells</h6>
                <dl>
                  {line(
                    "Highest usable spell level",
                    spells.current ?? "Unknown",
                  )}
                </dl>
                {spells.failure == null ? (
                  note("Spell bonuses and failure need DM review.")
                ) : (
                  <>
                    <dl>
                      {line("Spell failure", spells.failure + "%")}
                      {line(
                        "Bonus spells now",
                        spells.current == null
                          ? "Unknown"
                          : spells.bonuses
                              .filter((b) => b.active)
                              .map(bonusText)
                              .join(", ") || "None",
                      )}
                    </dl>
                    {spells.bonuses.some((b) => !b.active) &&
                      note(
                        "Requires class level (PHB 20–21) · " +
                          spells.bonuses
                            .filter((b) => !b.active)
                            .map(
                              (b) =>
                                bonusText(b) + " at " + name + " " + b.from,
                            )
                            .join(", ") +
                          ".",
                      )}
                  </>
                )}
                {note(
                  name === "Cleric"
                    ? "6th-level spells require Wisdom 17. 7th-level spells require Wisdom 18."
                    : "Wisdom does not restrict Druid spell levels.",
                )}
              </div>
            ))}
          </>,
        )}
        {group(
          "dexterity",
          "PHB 11–12",
          d && (
            <>
              <dl>
                {line("Missile attacks", signed(d.missile))}
                {line(
                  "Personal surprise (segments)",
                  signed(d.surpriseSegments),
                )}
                {line("AC adjustment", signed(d.armorClass))}
                {line("Saves to dodge", signed(d.dodgeSave))}
              </dl>
              {note(
                results.monk
                  ? "Monks ignore the AC adjustment."
                  : "Ignore the AC adjustment against rear attacks, giant missiles and magic (DMG 28).",
              )}
              {d.hasSkills && (
                <>
                  <h6>Thief skills · percentage points</h6>
                  {d.skills ? (
                    <dl>
                      {d.skills.pickPockets != null &&
                        line("Pick pockets", signed(d.skills.pickPockets))}
                      {line("Open locks", signed(d.skills.openLocks))}
                      {line("Find / remove traps", signed(d.skills.findTraps))}
                      {line("Move silently", signed(d.skills.moveSilently))}
                      {line("Hide in shadows", signed(d.skills.hide))}
                    </dl>
                  ) : (
                    note(review)
                  )}
                </>
              )}
            </>
          ),
        )}
        {group(
          "constitution",
          "PHB 12",
          c && (
            <>
              <dl>
                {line("System shock", c.shock + "%")}
                {line("Resurrection survival", c.resurrection + "%")}
              </dl>
              {c.dice.length > 0 && (
                <>
                  <h6>HP per Hit Die</h6>
                  <dl>
                    {c.dice.map((die, i) => (
                      <div key={i}>
                        <dt>
                          {die.name} · levels {die.first}–{die.last}
                        </dt>
                        <dd>{signed(die.adjustment)}</dd>
                      </div>
                    ))}
                  </dl>
                  {note("Minimum 1 HP per die. Flat gains stay unchanged.")}
                  {c.dice.some((die) => die.flat) &&
                    note(
                      "Past the final Hit Die for " +
                        c.dice
                          .filter((die) => die.flat)
                          .map((die) => die.name)
                          .join(", ") +
                        ".",
                    )}
                  {sequential &&
                    note(
                      bard
                        ? "Bard Hit Dice add to the earlier total (PHB 118)."
                        : waiting
                          ? "Retain previous HP until the current class exceeds the previous level (PHB 33)."
                          : "Only the current profession gains new HP (PHB 33).",
                    )}
                  {!sequential &&
                    c.dice.length > 1 &&
                    note("Adjust each class’s dice before dividing (PHB 19).")}
                </>
              )}
            </>
          ),
        )}
        {group(
          "charisma",
          "PHB 13",
          ch && (
            <>
              <dl>
                {line("Henchman limit", ch.limit)}
                {line("Reaction", signed(ch.reaction) + "%")}
                {line("Loyalty base", signed(ch.loyalty) + "%")}
              </dl>
              {ch.base !== ch.limit &&
                note(
                  "Class level limits the normal maximum of " + ch.base + ".",
                )}
              {note("Base modifiers only. Individual attitudes stay private.")}
            </>
          ),
        )}
      </div>
    </>
  );
}
