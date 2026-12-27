import { useState } from "react";
import { proficiencies, weaponProfile } from "../../shared/weaponProfiles";
import type { GearItem } from "../../shared/gear";
import type { SheetPatch } from "../../shared/characterSheet";
import type { assessCharacter } from "../../shared/characterRules";
import type { abilityModifiers } from "../../shared/abilityModifiers";
import {
  type characterCombat,
  attackTarget,
  targetClasses,
} from "../../shared/characterCombat";
import {
  armorTypes,
  ranges,
  sheetWeapons,
  weapons,
  weaponAttack,
  type ArmorType,
  type Range,
} from "../../shared/weaponCard";

type Modifiers = ReturnType<typeof abilityModifiers>;
type Rules = ReturnType<typeof assessCharacter>;
type Combat = ReturnType<typeof characterCombat>;

function signed(n?: number) {
  return n == null ? "—" : n > 0 ? "+" + n : String(n);
}

export function WeaponCard({
  text,
  held = [],
  initialId,
  initialMode,
  trained,
  classes = [],
  race,
  attack,
  modifiers,
}: {
  text: SheetPatch["weapons"];
  held?: GearItem[];
  initialId?: string;
  initialMode?: string;
  trained?: SheetPatch["weaponProficiencies"];
  classes?: Rules["active"];
  race: Rules["race"];
  attack: Combat["attack"];
  modifiers: Modifiers;
}) {
  const heldTypes = held.map((item) => ({
    item,
    types: sheetWeapons(item.weapon || item.name).matched,
  }));
  const equipped = heldTypes.filter((h) => h.item.location === "equipped");
  const initial = equipped.find((h) => h.item.id === initialId) ?? equipped[0];
  const { matched, unmatched } = sheetWeapons(
    equipped.length
      ? equipped.map((h) => h.item.weapon || h.item.name).join("\n")
      : [...held.map((i) => i.weapon || i.name), text].join("\n"),
  );
  const preferred = (mode: string) =>
    equipped.find((h) => h.types.some((w) => w.name === mode))?.item.id ?? "";
  const training = proficiencies(classes);
  const [penalty, adjust] = useState(0);
  const [copy, selectCopy] = useState(initial?.item.id ?? "");
  const [name, setName] = useState(
    initialMode ?? (initial ? initial.types[0]?.name : matched[0]?.name) ?? "",
  );
  const [armor, setArmor] = useState<ArmorType>();
  const [range, setRange] = useState<Range>("Short");
  const [ac, setAc] = useState("");
  const chosen = weapons.find((w) => w.name === name);
  const profile = chosen && weaponProfile(chosen.name);
  const proficient = chosen && sheetWeapons(trained).matched.includes(chosen);
  const copies = heldTypes
    .filter(({ types }) => chosen && types.includes(chosen))
    .map((h) => h.item);
  const selected =
    copies.length === 1 ? copies[0] : copies.find((i) => i.id === copy);
  const magic = selected?.magic ?? 0;
  const attackRoll =
    chosen && weaponAttack(chosen, armor, range, race, modifiers);
  const result = attackRoll && {
    ...attackRoll,
    total:
      attackRoll.total == null
        ? undefined
        : attackRoll.total + magic + (proficient ? 0 : penalty),
  };
  const base = ac === "" ? undefined : attackTarget(attack?.row, Number(ac));
  const die =
    base != null && result?.total != null ? base - result.total : undefined;
  const card =
    equipped.length && chosen
      ? [chosen]
      : chosen && !matched.includes(chosen)
        ? [chosen, ...matched]
        : matched;
  return (
    <div className="weapon-card">
      <p>Use the armor type the DM names. The target’s AC is separate.</p>
      {equipped.length > 0 && chosen && (
        <div className="armor-quick">
          <h6>
            {selected && selected.name !== chosen.name
              ? selected.name + " · "
              : ""}
            {chosen.name}
            {magic ? " " + signed(magic) : ""}
          </h6>
          <div className="armor-buttons">
            {armorTypes.map((type, i) => (
              <button
                type="button"
                key={type}
                aria-pressed={armor === type}
                onClick={() => setArmor(armor === type ? undefined : type)}
              >
                <span>{type}</span>
                <b>{signed(chosen.values[i])}</b>
              </button>
            ))}
          </div>
          <p>
            Select an armor type to apply its modifier. Select it again to
            clear.
          </p>
        </div>
      )}
      <div className="weapon-selectors">
        <label>
          Weapon
          <select
            name="attackWeapon"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              adjust(0);
              selectCopy(preferred(e.target.value));
              setRange("Short");
            }}
          >
            <option value="">Choose a weapon</option>
            {!!matched.length && (
              <optgroup label={equipped.length ? "Equipped" : "On this sheet"}>
                {matched.map((w) => (
                  <option key={w.name}>{w.name}</option>
                ))}
              </optgroup>
            )}
            {[false, true].map((missile) => (
              <optgroup
                key={String(missile)}
                label={missile ? "Missiles and thrown weapons" : "Melee"}
              >
                {weapons
                  .filter((w) => w.missile === missile && !matched.includes(w))
                  .map((w) => (
                    <option key={w.name}>{w.name}</option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label>
          Armor type
          <select
            name="targetArmor"
            value={armor ?? ""}
            onChange={(e) =>
              setArmor(armorTypes.find((a) => a === e.target.value))
            }
          >
            <option value="">No adjustment</option>
            {armorTypes.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
        {chosen?.missile && (
          <label>
            Range
            <select
              name="missileRange"
              value={range}
              onChange={(e) => setRange(e.target.value as Range)}
            >
              {Object.keys(ranges).map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
        )}
        {attack && (
          <label>
            Target AC
            <select
              name="targetAC"
              value={ac}
              onChange={(e) => setAc(e.target.value)}
            >
              <option value="">Unknown</option>
              {targetClasses.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        )}
        {copies.length > 1 && (
          <label>
            Carried copy
            <select
              name="weaponCopy"
              value={copy}
              onChange={(e) => selectCopy(e.target.value)}
            >
              <option value="">No item bonus</option>
              {copies.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} ({signed(i.magic)}) ·{" "}
                  {i.location === "equipped" ? "Equipped" : "Carried"}
                </option>
              ))}
            </select>
          </label>
        )}
        {chosen && !proficient && training.length > 0 && (
          <label>
            Proficiency
            <select
              value={penalty}
              onChange={(e) => adjust(Number(e.target.value))}
            >
              <option value="0">Unconfirmed · no penalty</option>
              {training.map((t, i) => (
                <option key={i} value={t.penalty}>
                  Untrained · {t.name} {t.penalty}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="attack-preview" aria-live="polite">
        {chosen && result && (
          <>
            <p>
              <strong>
                {chosen.name} · {armor ?? "No armor adjustment"} ·{" "}
                {signed(result.adjustment)}
              </strong>
            </p>
            <p>
              {chosen.missile ? "DEX" : "STR"} {signed(result.ability)}
              {!!result.elf && " · Elf +1"}
              {chosen.missile &&
                " · " + range + " range " + signed(result.distance)}
              {" · Weapon vs. armor " + signed(result.adjustment)}
              {selected && " · " + selected.name + " " + signed(magic)}
              {proficient
                ? " · Proficient"
                : penalty
                  ? " · Untrained " + signed(penalty)
                  : ""}
            </p>
            <p>
              {result.total == null ? (
                "Check the missing ability modifier."
              ) : (
                <strong>Roll modifier {signed(result.total)}</strong>
              )}
              {base != null &&
                " · AC " + ac + " requires a total of " + base + "."}
            </p>
            {die != null && (
              <p className="attack-die">
                {die > 20
                  ? "Needs " + (die - 20) + " more to hit even on a 20."
                  : die <= 1
                    ? "Any roll meets the listed total."
                    : "Need " + die + " or higher on the die."}
              </p>
            )}
          </>
        )}
        {!chosen &&
          (base != null
            ? "AC " + ac + " requires an attack total of " + base + "."
            : "Select a weapon to check its adjustments.")}
      </div>
      <p>
        {profile && (
          <>
            Base damage · S/M {profile.small} · L {profile.large} ·{" "}
            {profile.details}
            <br />
          </>
        )}
        Apply ammunition magic and special circumstances separately.
      </p>
      {!!unmatched.length && (
        <p>
          Choose a specific weapon above for unrecognized entries ·{" "}
          {unmatched.join(", ")}
        </p>
      )}
      {!equipped.length && !!card.length && (
        <>
          <h5>
            Weapon adjustments <small>PHB 38</small>
          </h5>
          <p>No weapon equipped. These are reference values only.</p>
          <div className="weapon-rows">
            {card.map((w) => (
              <section
                key={w.name}
                className={w === chosen ? "chosen-weapon" : ""}
              >
                <h6>{w.name}</h6>
                <dl>
                  {armorTypes.map((type, i) => (
                    <div
                      key={type}
                      className={armor === type ? "chosen-armor" : ""}
                    >
                      <dt>{type}</dt>
                      <dd>{signed(w.values[i])}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
