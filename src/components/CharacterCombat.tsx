import { ChevronRight } from "lucide-react";
import { useState, useRef } from "react";
import type { SheetValues } from "./sheetValues";
import { signed } from "./sheetValues";
import { deferredViews } from "./deferredViews";
import "./CharacterCombat.css";

const WeaponCard = deferredViews(
  "weapon adjustments",
  () => import("./WeaponCard"),
).view((m) => m.WeaponCard);
type Combat = SheetValues["combat"];
type Modifiers = SheetValues["modifiers"];
type Card = { kind: "chart" } | { kind: "weapon"; id?: string; mode?: string };

function AttackRating({ attack }: { attack: NonNullable<Combat["attack"]> }) {
  return (
    <>
      THAC0 <b>{attack.thac0}</b>
      {attack.baseThac0 !== attack.thac0 && (
        <small>Base {attack.baseThac0}</small>
      )}
    </>
  );
}

export function AttackChart({ model }: { model: SheetValues }) {
  const {
    combat: { attack },
    effects: temporary,
  } = model;
  if (!attack) return null;
  return (
    <div className="attack-reference">
      <h5>
        <AttackRating attack={attack} />
        <small>{attack.source} · DMG 74</small>
      </h5>
      <p>Target AC above, required attack total below.</p>
      {!!temporary.attack && (
        <p>Includes {signed(temporary.attack)} to hit from conditions.</p>
      )}
      <dl className="attack-matrix">
        {attack.targets.map(({ ac, need, source, bonus, printed }) => (
          <div
            className={ac === 0 ? "zero-ac" : ""}
            key={ac}
            title={
              source +
              " · " +
              printed +
              (bonus ? " with +1 to hit" : "") +
              (temporary.attack
                ? " and " + signed(temporary.attack) + " from conditions"
                : "")
            }
          >
            <dt aria-label={"AC " + ac}>{ac}</dt>
            <dd>{need}</dd>
          </div>
        ))}
      </dl>
      {attack.targets.some((t) => t.bonus) && (
        <p>The class bonus of +1 to hit is already included in the table.</p>
      )}
      {attack.targets.some((t) => t.source !== attack.source) && (
        <p>
          Each AC uses the best available class. The class above supplies THAC0.
        </p>
      )}
    </div>
  );
}

export function CharacterCombat({
  model,
  preview,
  conditions,
}: {
  conditions?: React.ReactNode;
  model: SheetValues;
  preview: boolean;
}) {
  const {
    values: fields,
    held,
    rules,
    modifiers,
    combat,
    effects: temporary,
    attacks,
  } = model;
  const { attack, incomplete } = combat;
  const [card, setCard] = useState<Card>();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  function show(button: HTMLButtonElement, choice: Card) {
    const popup = dialog.current;
    if (!popup) return;
    trigger.current = button;
    setCard(choice);
    if (popup.showModal) popup.showModal();
    else popup.setAttribute("open", "");
    popup.scrollTop = 0;
  }
  function dismiss() {
    if (dialog.current?.close) dialog.current.close();
    else dialog.current?.removeAttribute("open");
    setCard(undefined);
    trigger.current?.focus({ preventScroll: true });
  }
  const chart = card?.kind === "chart";
  const title = chart ? "THAC0 chart" : "Weapon vs. armor";
  return (
    <section className="sheet-combat" aria-label="Combat and saving throws">
      {incomplete && (
        <p className="record-hint">
          Check the class and level in Edit Sheet. Only recognized active
          classes with levels contribute. A bard needs both earlier careers.
        </p>
      )}
      <div className="combat-grid">
        <section className="combat-attack">
          <h4>
            Combat
            {(preview || rules.pending.length > 0 || incomplete) &&
              " · preview"}
          </h4>
          <div className="attack-tools">
            {attack && (
              <h5>
                <button
                  className="chart-toggle combat-line"
                  aria-label="THAC0 chart"
                  type="button"
                  aria-haspopup="dialog"
                  onClick={(e) => show(e.currentTarget, { kind: "chart" })}
                >
                  <AttackRating attack={attack} />
                  <ChevronRight aria-hidden="true" />
                </button>
              </h5>
            )}
            <button
              className="weapon-toggle combat-line"
              aria-label="Weapon vs. armor"
              type="button"
              aria-haspopup="dialog"
              onClick={(e) => show(e.currentTarget, { kind: "weapon" })}
            >
              {attacks.length ? (
                "Weapon vs. armor"
              ) : (
                <>
                  Weapon <b>{model.load ? "Unarmed" : "Checking inventory…"}</b>
                </>
              )}
              <ChevronRight aria-hidden="true" />
            </button>
          </div>
          {attack && !!temporary.attack && (
            <p>
              Includes {signed(temporary.attack)} to hit from conditions. Apply
              weapon modifiers separately.
            </p>
          )}
          {attacks.length > 0 && (
            <div className="armed-list">
              {attacks.map(({ item, modes }) => (
                <div key={item.id}>
                  {modes.length ? (
                    modes.map(({ weapon, hit, damageText }) => (
                      <button
                        key={weapon.name}
                        type="button"
                        aria-haspopup="dialog"
                        title="Check this weapon against armor"
                        onClick={(e) =>
                          show(e.currentTarget, {
                            kind: "weapon",
                            id: item.id,
                            mode: weapon.name,
                          })
                        }
                      >
                        <span>
                          <b>
                            {item.name}
                            {!!item.magic && " " + signed(item.magic)}
                          </b>
                          {modes.length > 1 ||
                          item.name.toLowerCase() !== weapon.name.toLowerCase()
                            ? " · " + weapon.name
                            : ""}
                        </span>
                        <strong>{signed(hit)} to hit</strong>
                        <span>{damageText}</span>
                      </button>
                    ))
                  ) : (
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      onClick={(e) =>
                        show(e.currentTarget, { kind: "weapon", id: item.id })
                      }
                    >
                      <b>{item.name}</b>
                      <span>Choose a weapon type</span>
                    </button>
                  )}
                </div>
              ))}
              <p>
                Tap a weapon for armor adjustments. Missile attacks assume short
                range. Apply ammunition and any untrained penalty separately.
              </p>
            </div>
          )}
          {conditions}
          <p className="attack-bonuses">
            STR to hit <b>{signed(modifiers.strength?.hit)}</b> · Damage{" "}
            <b>{signed(modifiers.strength?.damage)}</b> · DEX missiles{" "}
            <b>{signed(modifiers.dexterity?.missile)}</b>
            {!!temporary.damage && (
              <>
                {" "}
                · Condition damage <b>{signed(temporary.damage)}</b>
              </>
            )}
          </p>
          {rules.bard && (
            <p>
              Use the earlier fighter level for attacks. Bard levels count as
              druid levels for saves.
            </p>
          )}
        </section>
        {!!combat.saves.length && (
          <div>
            <h4>Saving throws</h4>
            <dl className="sheet-targets">
              {combat.saves.map((save) => (
                <div key={save.label}>
                  <dt>{save.label}</dt>
                  <dd>{save.target}</dd>
                </div>
              ))}
            </dl>
            <details className="record-fold">
              <summary>Saving throw modifiers</summary>
              <SavingThrows combat={combat} modifiers={modifiers} />
            </details>
            {temporary.saves.some(Boolean) && (
              <p>Save bonuses include active conditions.</p>
            )}
          </div>
        )}
      </div>
      <dialog
        ref={dialog}
        className={"weapon-popup" + (chart ? " chart-popup" : "")}
        aria-label={title}
        onCancel={(e) => {
          e.preventDefault();
          dismiss();
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) dismiss();
        }}
      >
        <div>
          <div className="weapon-heading">
            <strong>{title}</strong>
            <button
              type="button"
              onClick={dismiss}
              aria-label={chart ? "Close THAC0 chart" : "Close weapon card"}
            >
              Close <span aria-hidden="true">×</span>
            </button>
          </div>
          {chart ? (
            <AttackChart model={model} />
          ) : (
            card && (
              <WeaponCard
                key={held.map((i) => i.id + "-" + i.magic).join(",")}
                text={fields.weapons}
                held={held}
                initialId={card.id}
                initialMode={card.mode}
                trained={fields.weaponProficiencies}
                classes={rules.active}
                race={rules.race}
                attack={attack}
                modifiers={modifiers}
              />
            )
          )}
        </div>
      </dialog>
    </section>
  );
}

export function SavingThrows({
  combat,
  modifiers,
}: {
  combat: Combat;
  modifiers: Modifiers;
}) {
  const { saves, monk, druid, paladin, racial } = combat;
  const poison = saves[0].poison;
  const mental = modifiers.wisdom.mental,
    dodge = modifiers.dexterity?.dodgeSave;
  const situational = [
    mental && "WIS vs. mental effects " + signed(mental),
    dodge && "DEX when dodging " + signed(dodge),
    druid && "Fire or lightning +2",
  ].filter(Boolean);
  return (
    <section className="combat-saves">
      <h5>
        Saving throws <small>DMG 79–81</small>
      </h5>
      <table aria-label="Saving throw targets">
        <thead>
          <tr>
            <th scope="col">Save against</th>
            <th scope="col">Base</th>
            <th scope="col">Bonus</th>
            <th scope="col">Need</th>
          </tr>
        </thead>
        <tbody>
          {saves.map((s) => (
            <tr key={s.label}>
              <th scope="row">
                {s.label}
                <small>{s.source}</small>
              </th>
              <td>{s.base}</td>
              <td>{signed(s.bonus)}</td>
              <td>{s.target}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Roll at least the number under <strong>Need</strong>. A natural 1 fails.
      </p>
      {(!!paladin || !!racial?.magic) && (
        <p>
          Already included ·{" "}
          {[
            paladin && "Paladin +2 to all",
            racial?.magic &&
              "Racial " + signed(racial.magic) + " vs. devices and spells",
          ]
            .filter(Boolean)
            .join(" · ")}
          .
        </p>
      )}
      {poison != null && !(monk && monk >= 11) && (
        <p>
          <strong>Poison only · need {poison}</strong> with the racial{" "}
          {signed(racial?.poison)}.
        </p>
      )}
      {racial && racial.magic == null && (
        <p>Check Constitution before applying racial saves.</p>
      )}
      {!!situational.length && (
        <p>When applicable, adjust your roll · {situational.join(" · ")}.</p>
      )}
      {monk && (
        <p>
          Use petrification to deflect ordinary missiles. A successful save
          avoids damage.
          {monk >= 9 && " A failed save halves damage when possible."}
          {monk >= 11 && " Immune to poison."}
        </p>
      )}
      <details>
        <summary>Which save applies?</summary>
        <p>
          Use the effect’s specified save first. A polymorph wand uses the wand
          save. Breath that petrifies or transforms uses petrification or
          polymorph. Use Spell when a spell calls for no other category.
        </p>
      </details>
    </section>
  );
}
