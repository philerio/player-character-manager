import {
  abilities,
  fieldNames,
  type SheetFields,
} from "../../shared/characterSheet";
import { castingSheet, effectText } from "../../shared/conditions";
import { classAbilities } from "../../shared/characterAbilities";
import { thiefSkills } from "../../shared/thiefSkills";
import { sourcesFor } from "../../shared/spellSlots";
import { spellLimits } from "../../shared/magic";
import type { Snapshot } from "../app/services/sheetPrint";
import { strengthText } from "./AbilityModifiers";
import { sheetValues, signed } from "./sheetValues";
import { CurrentHp } from "./CurrentHp";

function scores(fields: SheetFields) {
  return abilities.map((k) => (
    <div key={k}>
      <dt title={fieldNames[k]}>{k.slice(0, 3).toUpperCase()}</dt>
      <dd>{(k === "strength" ? strengthText(fields) : fields[k]) ?? "—"}</dd>
    </div>
  ));
}

function Magic({ data }: { data: Snapshot }) {
  const { sheet, conditions, spells } = data;
  const sources = sourcesFor(sheet.classes);
  if (!sources.length) return null;
  const casting = castingSheet(sheet, conditions.entries, conditions.now);
  return (
    <details>
      <summary>Memorized spells</summary>
      {sources.map((source) => {
        const slots = spellLimits(casting, source);
        const memorized = spells
          .filter((s) => s.source === source && (s.ready || s.spent))
          .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
        return (
          <div key={source}>
            <b>{source}</b>
            {!memorized.length && <p>No spells prepared.</p>}
            {memorized.map((spell) => {
              const slot = slots.find((s) => s.rank === spell.rank);
              return (
                <div key={spell.id} className="reference-row">
                  <span>
                    L{spell.rank} · {spell.name}
                  </span>
                  <b>
                    {!slot?.capacity || slot.locked
                      ? "Locked"
                      : spell.ready + " ready"}
                    {spell.spent ? " · " + spell.spent + " spent" : ""}
                  </b>
                </div>
              );
            })}
          </div>
        );
      })}
    </details>
  );
}

export function CharacterReference({
  data,
  editable,
}: {
  data: Snapshot;
  editable: boolean;
}) {
  const { sheet, gear, conditions } = data;
  const { effects, speedText, attacks, combat, load, rules } = sheetValues(
    sheet,
    conditions,
    gear,
  );
  const f = effects.fields;
  const equipment = load?.rows.filter((r) => r.carried) ?? [];
  const talents = rules.progress
    .filter((p) => p.active)
    .flatMap(({ name, level }) => {
      const skills = thiefSkills(name, level, rules.race, f.dexterity);
      return [
        ...classAbilities(name, level),
        ...(skills?.rows ?? []).map(
          (r) => r.label + " " + (r.total == null ? "—" : r.total + "%"),
        ),
      ];
    });
  return (
    <div className="reference-body">
      <div className="reference-stats">
        <div>
          HP
          <CurrentHp sheet={sheet} values={f} editable={editable} />
        </div>
        <div>
          AC<strong>{f.armorClass ?? "—"}</strong>
        </div>
        <div>
          Move<strong>{speedText}</strong>
        </div>
      </div>
      <dl>{scores(f)}</dl>
      <details open>
        <summary>
          Weapons <small>THAC0 {combat.attack?.thac0 ?? "—"}</small>
        </summary>
        {attacks.map(({ item, modes }) => (
          <div key={item.id}>
            <b>
              {item.name}
              {item.magic ? " " + signed(item.magic) : ""}
            </b>
            {!modes.length && <p>Check weapon type.</p>}
            {modes.map(({ weapon, hit, damageText, profile }) => (
              <div key={weapon.name}>
                <p>
                  {item.name !== weapon.name && weapon.name + " · "}
                  <b>{signed(hit)} to hit</b> · {damageText}
                </p>
                {profile && <small>{profile.details}</small>}
              </div>
            ))}
          </div>
        ))}
        {!attacks.length && (
          <p>{sheet.fields.weapons || "No weapon equipped."}</p>
        )}
      </details>
      <details>
        <summary>Saving throws</summary>
        {combat.saves.map((s) => (
          <div key={s.label} className="reference-row">
            <span>{s.label}</span>
            <b>{s.target}</b>
          </div>
        ))}
        {!combat.saves.length && <p>Check class and level.</p>}
        {combat.monk && combat.monk >= 11 ? (
          <p>Immune to poison</p>
        ) : (
          combat.saves[0]?.poison != null && (
            <p>Poison only · {combat.saves[0].poison}</p>
          )
        )}
        {combat.druid && <p>Fire or lightning +2</p>}
      </details>
      <Magic data={data} />
      <details>
        <summary>Equipment</summary>
        {equipment.map(({ item, where }) => (
          <div key={item.id} className="reference-row">
            <span>
              {item.name}
              {item.magic ? " " + signed(item.magic) : ""}
              {item.quantity > 1 ? " × " + item.quantity : ""}
            </span>
            <small>{where}</small>
          </div>
        ))}
        {!equipment.length && !sheet.fields.carriedGear && (
          <p>No carried equipment recorded.</p>
        )}
        {sheet.fields.armorAndShields && <p>{sheet.fields.armorAndShields}</p>}
        {sheet.fields.carriedGear && <p>{sheet.fields.carriedGear}</p>}
      </details>
      {!!talents.length && (
        <details>
          <summary>Class abilities</summary>
          {talents.map((t, i) => (
            <p key={i}>{t}</p>
          ))}
        </details>
      )}
      {!!(effects.active.length || effects.warnings.length) && (
        <details>
          <summary>Active effects</summary>
          {effects.active.map((c) => (
            <p key={c.id}>
              <b>{c.name}</b>
              {c.scope && " · " + c.scope}
              {c.adjustments.map((a) => " · " + effectText(a))}
            </p>
          ))}
          {effects.warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </details>
      )}
    </div>
  );
}
