import type { Snapshot } from "../app/services/sheetPrint";
import { useDeadline } from "../app/deadlines";
import {
  abilities,
  fieldNames,
  equipmentFields,
  skillFields,
  sequential,
} from "../../shared/characterSheet";
import { castingSheet, effectText } from "../../shared/conditions";
import { armorTypes } from "../../shared/weaponCard";
import { sourcesFor } from "../../shared/spellSlots";
import { spellLimits } from "../../shared/magic";
import {
  racialAbilities,
  classAbilities,
} from "../../shared/characterAbilities";
import { thiefSkills } from "../../shared/thiefSkills";
import { strengthText } from "./AbilityModifiers";
import { sheetValues, signed, type SheetValues } from "./sheetValues";

function PaperCharts({ model, name }: { model: SheetValues; name: string }) {
  const {
    combat: { attack },
    attacks,
    effects,
  } = model;
  return (
    <section className="paper-charts">
      <h2>{name} · Combat reference</h2>
      <h3>
        THAC0 {attack?.thac0 ?? "—"}
        {attack &&
          attack.baseThac0 !== attack.thac0 &&
          " (Base " + attack.baseThac0 + ")"}{" "}
        · Required attack totals
      </h3>
      {attack ? (
        <>
          {[attack.targets.slice(0, 11), attack.targets.slice(11)].map(
            (row, i) => (
              <table className="paper-matrix" key={i}>
                <tbody>
                  <tr>
                    <th>Target AC</th>
                    {row.map((t) => (
                      <th key={t.ac}>{t.ac}</th>
                    ))}
                  </tr>
                  <tr>
                    <th>Need</th>
                    {row.map((t) => (
                      <td key={t.ac}>{t.need}</td>
                    ))}
                  </tr>
                </tbody>
              </table>
            ),
          )}
          <p>
            Class and level bonuses are included.
            {!!effects.attack &&
              " Includes " +
                signed(effects.attack) +
                " to hit from conditions."}{" "}
            Add the weapon’s modifier to the roll.
          </p>
        </>
      ) : (
        <p>Complete the class and level to see attack totals.</p>
      )}
      <h3>Equipped weapons against armor</h3>
      <p>
        Use the armor type named by the DM, independently of the target’s AC.
        Apply a column only when the DM calls for it.
      </p>
      {attacks.length ? (
        <table className="paper-armor">
          <thead>
            <tr>
              <th>Weapon</th>
              {armorTypes.map((type) => (
                <th key={type}>{type}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {attacks.map(({ item, modes }) =>
              modes.length ? (
                modes.map(({ weapon }) => (
                  <tr key={item.id + weapon.name}>
                    <th>
                      {item.name}
                      {item.magic ? " " + signed(item.magic) : ""}
                      {weapon.name !== item.name && (
                        <small>{weapon.name}</small>
                      )}
                    </th>
                    {weapon.values.map((v, i) => (
                      <td key={i}>{signed(v)}</td>
                    ))}
                  </tr>
                ))
              ) : (
                <tr key={item.id}>
                  <th>{item.name}</th>
                  <td colSpan={9}>
                    Choose a specific weapon type in Equipment.
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      ) : (
        <p>No weapon equipped.</p>
      )}
      {attacks.flatMap(({ item, modes }) =>
        modes.map(({ weapon, profile }) => (
          <p className="paper-line" key={item.id + weapon.name}>
            <b>{weapon.name}</b> · {profile?.details}
          </p>
        )),
      )}
    </section>
  );
}
function scores(m: SheetValues) {
  const {
    strength: s,
    intelligence: { languages },
    wisdom: w,
    dexterity: d,
    constitution: c,
    charisma: ch,
  } = m.modifiers;
  return {
    strength:
      s &&
      "Hit " +
        signed(s.hit) +
        " · Damage " +
        signed(s.damage) +
        " · Weight " +
        signed(s.weight) +
        " cn · Doors " +
        s.doors.join(" in ") +
        " · Bend bars " +
        s.bend +
        "%",
    intelligence:
      languages &&
      "Additional languages " + (languages.count ?? languages.base),
    wisdom: w.mental != null ? "Mental saves " + signed(w.mental) : undefined,
    dexterity:
      d &&
      "Missiles " +
        signed(d.missile) +
        " · Surprise " +
        signed(d.surpriseSegments) +
        " · AC " +
        signed(d.armorClass) +
        " · Dodge " +
        signed(d.dodgeSave),
    constitution:
      c &&
      [
        "Shock " + c.shock + "%",
        "Resurrection " + c.resurrection + "%",
        ...c.dice.map(
          (die) =>
            die.name +
            " HP/HD " +
            signed(die.adjustment) +
            " through level " +
            die.last,
        ),
      ].join(" · "),
    charisma:
      ch &&
      "Henchmen " +
        ch.limit +
        " · Reaction " +
        signed(ch.reaction) +
        "% · Loyalty " +
        signed(ch.loyalty) +
        "%",
  };
}

export function PrintableRecord({
  data,
  portrait,
  charts,
  hitPoints,
}: {
  data: Snapshot;
  portrait?: string;
  charts: boolean;
  hitPoints?: React.ReactNode;
}) {
  const { sheet, conditions, gear, courses, spells } = data;
  const deadline = useDeadline();
  const { name, classes, fields } = sheet;
  const model = sheetValues(sheet, conditions, gear);
  const { combat, attacks, speedText, load, effects, rules } = model;
  const values = effects.fields,
    details = scores(model);
  const hp = (f: typeof fields) =>
    (f.currentHp ?? "—") + " / " + (f.maximumHp ?? "—");
  const sources = sourcesFor(classes);
  const casting = castingSheet(sheet, conditions.entries, conditions.now);
  const stats = [
    ["Hit points", hp(values), hp(fields)],
    ["Armor class", values.armorClass, fields.armorClass],
    ["THAC0", combat.attack?.thac0, combat.attack?.baseThac0],
    ["Movement", speedText],
    [
      "Carried load",
      load
        ? (load.personal.missing.length ? "≥ " : "") +
          load.personal.known.toLocaleString("en-US") +
          " cn"
        : "—",
    ],
  ] as const;
  const lists = [...skillFields, ...equipmentFields].filter((k) =>
    fields[k]?.trim(),
  );
  return (
    <article
      className="sheet-paper"
      aria-label={name + " printable character sheet"}
    >
      <header>
        {portrait && <img src={portrait} alt="" />}
        <div>
          <small>AD&amp;D · Player character record</small>
          <h2>{name}</h2>
          <p>
            {fields.race ?? "Race pending"} ·{" "}
            {fields.alignment ?? "Alignment pending"}
            {fields.heightInches && " · " + fields.heightInches + " in"}
            {fields.weightLb && " · " + fields.weightLb + " lb"}
          </p>
        </div>
        <div className="paper-careers">
          {classes.map((c) => (
            <p key={c.slot}>
              <b>
                {c.label} · Level {c.level ?? "—"}
              </b>{" "}
              · {c.xp?.toLocaleString("en-US") ?? "—"} XP
            </p>
          ))}
          {sequential(classes) && <p>Sequential classes</p>}
          {courses.map((c) => (
            <p key={c.slot}>
              {classes.find((row) => row.slot === c.slot)?.label} ·{" "}
              {c.day
                ? "Training due " +
                  (c.dueAt ? deadline(Date.parse(c.dueAt)) : c.day)
                : "Training requested"}
            </p>
          ))}
          <small>{new Date(conditions.now).toLocaleDateString()}</small>
        </div>
      </header>
      {sheet.missing.length > 0 && <p>Missing · {sheet.missing.join(", ")}</p>}
      {rules.pending.map((issue) => (
        <p key={issue.id}>DM review · {issue.message}</p>
      ))}
      <div className="paper-stats">
        {stats.map(([title, value, base]) => (
          <div key={title}>
            <small>{title}</small>
            {title === "Hit points" && hitPoints ? (
              hitPoints
            ) : (
              <strong>{value ?? "—"}</strong>
            )}
            {base != null && base !== value && <small>Base {base}</small>}
          </div>
        ))}
      </div>
      {effects.active.map((c) => (
        <p key={c.id} className="paper-line">
          <b>{c.name}</b>
          {c.scope ? " · Only " + c.scope : ""}
          {c.adjustments.length > 0 &&
            " · " + c.adjustments.map(effectText).join(", ")}
          {c.blocks && " · Cannot join map adventures"}
          {c.until !== null && " · Until " + deadline(c.until)}
          {c.notes && " · " + c.notes}
        </p>
      ))}
      {effects.warnings.map((w) => (
        <p key={w}>{w}</p>
      ))}
      <h3>Ability scores &amp; adjustments</h3>
      <table className="paper-scores">
        <tbody>
          {abilities.map((key) => {
            const value =
                key === "strength" ? strengthText(values) : values[key],
              base = key === "strength" ? strengthText(fields) : fields[key];
            return (
              <tr key={key}>
                <th>{fieldNames[key]}</th>
                <td>
                  <b>{value ?? "—"}</b>
                  {value !== base && <small>Base {base ?? "—"}</small>}
                </td>
                <td>{details[key] ?? "Check score"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="paper-combat">
        <div>
          <h3>Equipped weapons</h3>
          {!attacks.length && <p>No weapon equipped.</p>}
          {attacks.map(({ item, modes }) => (
            <div key={item.id} className="paper-line">
              <b>
                {item.name}
                {item.magic ? " " + signed(item.magic) : ""}
              </b>
              {!modes.length && " · Check weapon type"}
              {modes.map(({ weapon, hit, damageText }) => (
                <p key={weapon.name}>
                  {item.name !== weapon.name && weapon.name + " · "}
                  <b>{signed(hit)} to hit</b> · {damageText}
                </p>
              ))}
            </div>
          ))}
          {!!attacks.length && (
            <p>
              Short range for missiles. Apply ammunition and untrained penalties
              separately.
            </p>
          )}
          {!!effects.attack && (
            <p>THAC0 includes {signed(effects.attack)} to hit.</p>
          )}
          {load && (
            <p>
              {load.head.kind === "uncovered"
                ? "Uncovered head · AC 10 · 1 in 6, or 1 in 2 against intelligent opponents"
                : load.head.kind === "great"
                  ? "Great helm · " +
                    (load.head.ac != null
                      ? "head AC " + load.head.ac + " · "
                      : "") +
                    "60° vision"
                  : "Helmet worn"}
            </p>
          )}
        </div>
        <div>
          <h3>Saving throws</h3>
          {combat.saves.length ? (
            <table>
              <thead>
                <tr>
                  <th>Save against</th>
                  <th>Base</th>
                  <th>Bonus</th>
                  <th>Need</th>
                </tr>
              </thead>
              <tbody>
                {combat.saves.map((s) => (
                  <tr key={s.label}>
                    <th>{s.label}</th>
                    <td>{s.base}</td>
                    <td>{signed(s.bonus)}</td>
                    <td>
                      <b>{s.target}</b>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p>Check class and level.</p>
          )}
          {combat.monk && combat.monk >= 11 ? (
            <p>Immune to poison</p>
          ) : (
            combat.saves[0]?.poison != null && (
              <p>Poison only · need {combat.saves[0].poison}</p>
            )
          )}
          {combat.druid && <p>Fire or lightning +2</p>}
        </div>
      </div>
      <h3>Abilities &amp; skills</h3>
      {rules.race && (
        <p>
          <b>{fields.race}</b> ·{" "}
          {racialAbilities(rules.race, values.constitution, rules.branch).join(
            " ",
          )}
        </p>
      )}
      {rules.progress.map(({ name, level, active }, i) => {
        const skills = thiefSkills(name, level, rules.race, values.dexterity);
        return (
          <div key={i}>
            <p>
              <b>{classes[i].label}</b> ·{" "}
              {active
                ? classAbilities(name, level).join(" ")
                : "Previous abilities inactive"}
            </p>
            {active && skills?.rows && (
              <p>
                {skills.rows
                  .map(
                    (r) =>
                      r.label + " " + (r.total == null ? "—" : r.total + "%"),
                  )
                  .join(" · ")}
              </p>
            )}
          </div>
        );
      })}
      {lists
        .filter((k) => skillFields.some((v) => v === k))
        .map((k) => (
          <p className="paper-text" key={k}>
            <b>{fieldNames[k]}</b> · {fields[k]}
          </p>
        ))}
      {sources.length > 0 && (
        <>
          <h3>Magic</h3>
          {sources.map((source) => {
            const slots = spellLimits(casting, source).filter((s) => s.base);
            return (
              <div key={source}>
                <p>
                  <b>{source}</b> ·{" "}
                  {slots.length
                    ? slots
                        .map(
                          (s) =>
                            "L" +
                            s.rank +
                            " × " +
                            s.capacity +
                            (s.locked ? " (locked)" : ""),
                        )
                        .join(" · ")
                    : "No available slots"}
                </p>
                {spells
                  .filter((s) => s.source === source)
                  .sort(
                    (a, b) => a.rank - b.rank || a.name.localeCompare(b.name),
                  )
                  .map((s) => (
                    <p key={s.id} className="paper-line">
                      L{s.rank} · <b>{s.name}</b> · {s.ready} ready · {s.spent}{" "}
                      spent{s.book && " · " + s.book}
                      {s.notes && " · " + s.notes}
                    </p>
                  ))}
              </div>
            );
          })}
        </>
      )}
      <h3>Equipment &amp; carried gear</h3>
      {load && (
        <>
          <p>
            Coins carried · {load.coins ?? "Unknown"}
            {load.personal.missing.length > 0 &&
              " · To confirm movement, check " +
                load.personal.missing
                  .map((m) =>
                    m.startsWith("open the Wallet") ? "carried coins" : m,
                  )
                  .join(", ")}
          </p>
          {load.rows.length > 0 && (
            <table className="paper-items">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Qty</th>
                  <th>Location</th>
                  <th>Load (cn)</th>
                </tr>
              </thead>
              <tbody>
                {load.rows.map(({ item, where, carried, total }) => (
                  <tr key={item.id}>
                    <th>
                      {item.name}
                      {item.magic ? " " + signed(item.magic) : ""}
                      {item.notes && <small>{item.notes}</small>}
                    </th>
                    <td>{item.quantity}</td>
                    <td>
                      {where}
                      {!carried && where !== "stored" && " · off character"}
                    </td>
                    <td>{total ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
      {equipmentFields.map(
        (k) =>
          fields[k]?.trim() && (
            <p className="paper-text" key={k}>
              <b>{fieldNames[k]} (paper)</b> · {fields[k]}
            </p>
          ),
      )}
      {charts && <PaperCharts model={model} name={name} />}
    </article>
  );
}
