import { useEffect, useState } from "react";
import type { Career } from "../../shared/characterSheet";
import type { Recipient, SheetEffect } from "../../shared/rulings";
import { readCharacterSheet } from "../google-sheets-api";

function Amount({
  name,
  value,
  onChange,
}: {
  name: "HP" | "XP";
  value: number;
  onChange: (n: number) => void;
}) {
  const [minus, loss] = useState(value < 0);
  return (
    <div className="ruling-amount">
      <label>
        {name} change
        <select
          aria-label={name + " direction"}
          value={minus ? "loss" : "gain"}
          onChange={(e) => {
            const negative = e.target.value === "loss";
            loss(negative);
            onChange(Math.abs(value) * (negative ? -1 : 1));
          }}
        >
          <option value="gain">{name === "HP" ? "Heal" : "Award XP"}</option>
          <option value="loss">{name === "HP" ? "Damage" : "Remove XP"}</option>
        </select>
      </label>
      <label>
        {name} amount
        <input
          aria-label={name + " amount"}
          type="number"
          inputMode="numeric"
          min="0"
          step="1"
          placeholder="0"
          value={Math.abs(value) || ""}
          onChange={(e) => {
            const amount = Number(e.target.value);
            if (amount >= 0) onChange(amount * (minus ? -1 : 1));
          }}
        />
      </label>
    </div>
  );
}
export function RulingEffects({
  recipient,
  change,
}: {
  recipient: Recipient;
  change: (effect?: SheetEffect) => void;
}) {
  const { characterId, effect } = recipient;
  const [classes, list] = useState<Career[]>();
  const [error, fail] = useState(false);
  const removing = !!effect && effect.xp < 0;
  useEffect(() => {
    if (!removing) return;
    let active = true;
    fail(false);
    void readCharacterSheet(characterId, true).then(
      (data) => {
        if (active) list(data.classes);
      },
      () => {
        if (active) fail(true);
      },
    );
    return () => {
      active = false;
    };
  }, [characterId, removing]);
  if (!effect)
    return (
      <button
        type="button"
        className="ruling-link"
        onClick={() => change({ hp: 0, xp: 0, slot: 1 })}
      >
        Adjust HP or XP
      </button>
    );
  return (
    <div className="ruling-effects">
      <b>Sheet changes</b>
      <Amount
        name="HP"
        value={effect.hp}
        onChange={(hp) => change({ ...effect, hp })}
      />
      <Amount
        name="XP"
        value={effect.xp}
        onChange={(xp) =>
          change({ ...effect, xp, slot: xp < 0 ? effect.slot : 1 })
        }
      />
      {removing &&
        (error ? (
          <p role="alert">
            Classes unavailable. Check the sheet before removing XP.
          </p>
        ) : !classes ? (
          <p>Checking classes…</p>
        ) : (
          <label>
            Remove XP from
            <select
              value={effect.slot}
              onChange={(e) =>
                change({ ...effect, slot: Number(e.target.value) })
              }
            >
              {classes.map((c) => (
                <option value={c.slot} key={c.slot}>
                  {c.label} · {c.xp ?? "Unrecorded"} XP
                </option>
              ))}
            </select>
          </label>
        ))}
      <small>
        Changes apply to saved HP and XP when you confirm. Temporary modifiers
        stay separate.
      </small>
      <button type="button" className="ruling-link" onClick={() => change()}>
        Remove sheet changes
      </button>
    </div>
  );
}
