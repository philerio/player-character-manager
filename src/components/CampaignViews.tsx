export {RetainersView} from "./Hirelings";
import { Plus, Trash2, X } from "lucide-react";
import { FormEvent, useEffect, useRef, useState } from "react";
import { type SheetRetainer, type FightingForceGroup } from "../google-sheets-api";
import { type CoinType } from "../app/core";
import { FORCE_WEAPON_OPTIONS, forceArmorClass } from "../app/forces";
import { RECRUITMENT_SOLDIER_TYPES, soldierWageBreakdown, recruitEquipmentRules, forceEditorArmorOptions, forceEditorWeaponNames, forceEditorWeaponOptions, forceEditorGearValidation } from "../app/catalog";

export function RetainerModal({
  kind,
  retainer,
  isDm,
  onClose,
  onSave,
}: {
  kind: "individual" | "force";
  retainer: SheetRetainer | null;
  isDm: boolean;
  onClose: () => void;
  onSave: (input: {
    type: "individual" | "force";
    name: string;
    role: string;
    level?: number | "";
    amount: number;
    costCoin: CoinType;
    wageFrequency: "weekly" | "monthly" | "annually";
    hiringDate?: string;
    men?: number | "";
    roster?: FightingForceGroup[];
    clericFightingForce?: boolean;
  }) => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [clericFightingForce, setClericFightingForce] = useState(
    kind === "force" && Boolean(retainer?.clericFightingForce),
  );
  const modalRef = useRef<HTMLElement>(null);
  const [roster, setRoster] = useState<Array<{ rosterGroupId?: string; soldierType: string; men: string; armor: string; shield: boolean; weaponNames: string[]; missingSerjeants: number }>>(() => {
    if (kind !== "force") return [];
    const existing: FightingForceGroup[] = retainer?.roster?.length
      ? retainer.roster
      : retainer?.role
        ? [{ soldierType: retainer.role, men: Number(retainer.men || 0) }]
        : [{ soldierType: "", men: 0 }];
    return existing.map((entry) => ({
      rosterGroupId: entry.rosterGroupId,
      soldierType: entry.soldierType,
      men: entry.men ? String(entry.men) : "",
      armor: entry.armor || "None",
      shield: Boolean(entry.shield),
      weaponNames: entry.weapons?.map((weapon) => weapon.name) || entry.weaponNames || [],
      missingSerjeants: Number(entry.missingSerjeants || 0),
    }));
  });
  const forceWageBreakdowns = kind === "force"
    ? roster.map((entry) => soldierWageBreakdown(entry.soldierType, entry.men))
    : [];
  const standardAutomaticMonthlyUpkeep = forceWageBreakdowns.reduce(
    (total, breakdown) => total + (breakdown?.monthlyTotal || 0),
    0,
  );
  const automaticMonthlyUpkeep = clericFightingForce || retainer?.landService==="exempt" ? 0 : standardAutomaticMonthlyUpkeep;
  const forceStrength = roster.reduce((total, entry) => total + Number(entry.men || 0), 0);
  const hasManualWageTypes = kind === "force" && roster.some(
    (entry) => entry.soldierType && entry.men && !soldierWageBreakdown(entry.soldierType, entry.men),
  );

  useEffect(() => {
    modalRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    try {
      if (kind === "force") {
        if (clericFightingForce && forceStrength > 200) {
          throw new Error("A cleric fighting force cannot exceed 200 soldiers.");
        }
        for (const entry of roster) {
          const gearError = forceEditorGearValidation(
            entry.soldierType,
            entry.armor,
            entry.shield,
            entry.weaponNames,
          );
          if (gearError) {
            throw new Error(`${entry.soldierType || "Soldier group"}: ${gearError}`);
          }
        }
      }

      await onSave({
        type: kind,
        name: String(form.get("name") || "").trim(),
        role: kind === "individual" ? String(form.get("role") || "").trim() : "",
        level: kind === "individual" && form.get("level") ? Number(form.get("level")) : "",
        amount: kind === "force"
          ? clericFightingForce
            ? 0
            : automaticMonthlyUpkeep + Number(form.get("manualForceUpkeep") || 0)
          : Number(form.get("amount") || 0),
        costCoin: kind === "force" ? "gp" : String(form.get("costCoin") || "gp") as CoinType,
        wageFrequency: kind === "force" ? "monthly" : String(form.get("wageFrequency") || "monthly") as "weekly" | "monthly" | "annually",
        hiringDate: kind === "force" ? String(form.get("hiringDate") || "") : undefined,
        men: kind === "force"
          ? roster.reduce((total, entry) => total + Number(entry.men || 0), 0)
          : "",
        clericFightingForce: kind === "force" ? clericFightingForce : undefined,
        roster: kind === "force"
          ? roster.map((entry) => ({
                rosterGroupId: entry.rosterGroupId || crypto.randomUUID(),
                soldierType: entry.soldierType.trim(),
                men: Number(entry.men || 0),
                armor: entry.armor,
                shield: entry.shield,
                armorClass: forceArmorClass(entry.armor, entry.shield),
                weapons: entry.weaponNames.map((name) =>
                  FORCE_WEAPON_OPTIONS.find((weapon) => weapon.name === name) || {
                    name,
                    damageSmallMedium: "",
                    damageLarge: "",
                  }
                ),
                weaponNames: entry.weaponNames,
                missingSerjeants: entry.missingSerjeants,
            }))
          : undefined,
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save this record.");
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop retainer-modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section ref={modalRef} tabIndex={-1} className="modal retainer-modal ornamental-card" role="dialog" aria-modal="true" aria-labelledby="retainer-modal-title" onMouseDown={(event) => event.stopPropagation()}>
        <button className="modal-close retainer-modal-close" type="button" onClick={onClose} aria-label="Close"><X size={22} /></button>
        <div className="retainer-modal-scroll">
        <p className="eyebrow">{kind === "individual" ? "Named Personnel" : "Military Unit"}</p>
        <h2 id="retainer-modal-title">
          {retainer ? "Edit" : "Add"} {kind === "individual" ? "Individual Retainer" : "Fighting Force"}
        </h2>
        <p className="modal-intro">
          {kind === "individual"
            ? "Record the retainer’s identity, occupation, optional level, and continuing cost."
            : "Build a complete roster, set its hiring date, and choose monthly or annual upkeep."}
        </p>
        <form onSubmit={submit}>
          <label>
            {kind === "individual" ? "Name" : "Force name"}
            <input name="name" defaultValue={retainer?.name || ""} required maxLength={120} />
          </label>
          {kind === "force" && isDm && (
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={clericFightingForce}
                onChange={(event) => setClericFightingForce(event.target.checked)}
              />
              <span>
                <strong>Cleric fighting force</strong>
                <small>No upkeep for soldiers or serjeants; maximum 200 soldiers. Salaried individual officers remain separate retainers.</small>
              </span>
            </label>
          )}
          {kind === "force" && !isDm && clericFightingForce && (
            <p className="force-roster-total"><strong>Cleric fighting force</strong> · soldier and serjeant upkeep waived · 200-soldier maximum</p>
          )}
          {kind === "individual" && <label>
            Occupation
            <input
              name="role"
              defaultValue={retainer?.role || ""}
              placeholder="Scout, blacksmith, man-at-arms…"
              required
              maxLength={120}
            />
          </label>}
          {kind === "individual" ? (
            <label>
              Level <small>Optional</small>
              <input name="level" type="number" min="1" step="1" defaultValue={retainer?.level || ""} inputMode="numeric" />
            </label>
          ) : (
            <fieldset className="force-roster-editor">
              <legend>Soldier roster</legend>
              {roster.map((entry, index) => (
                <div className="force-roster-row" key={index}>
                  <div className="force-roster-basics">
                  <label>
                    Soldier type
                    <select
                      value={entry.soldierType}
                      onChange={(event) => {
                        const soldierType = event.target.value;
                        const rules = recruitEquipmentRules(soldierType);
                        const armorOptions = forceEditorArmorOptions(soldierType);
                        const allowedWeapons = new Set(forceEditorWeaponNames(soldierType));
                        setRoster((items) => items.map((item, itemIndex) => {
                          if (itemIndex !== index) return item;
                          const armor = armorOptions.some((option) => option.name === item.armor)
                            ? item.armor
                            : (armorOptions[0]?.name || "None");
                          return {
                            ...item,
                            soldierType,
                            armor,
                            shield: rules.shieldAllowed ? item.shield : false,
                            weaponNames: item.weaponNames.filter((name) => allowedWeapons.has(name)).slice(0, 3),
                          };
                        }));
                      }}
                      required
                    >
                      <option value="" disabled>Select soldier type</option>
                      {entry.soldierType && !RECRUITMENT_SOLDIER_TYPES.some((option) => option.value === entry.soldierType) && (
                        <option value={entry.soldierType}>{entry.soldierType} (existing type)</option>
                      )}
                      {RECRUITMENT_SOLDIER_TYPES.map((option) => (
                        <option value={option.value} key={option.value}>{option.label}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Number
                    <input
                      type="number"
                      min="1"
                      step="1"
                      inputMode="numeric"
                      value={entry.men}
                      onChange={(event) => setRoster((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, men: event.target.value } : item))}
                      required
                    />
                  </label>
                  <button
                    className="force-roster-remove"
                    type="button"
                    aria-label={`Remove soldier type ${index + 1}`}
                    disabled={roster.length === 1}
                    onClick={() => setRoster((items) => items.filter((_, itemIndex) => itemIndex !== index))}
                  >
                    <Trash2 size={18} />
                  </button>
                  </div>
                  <div className="force-loadout-editor" style={{ display: "grid", gridTemplateColumns: "1fr", gap: 12 }}>
                    {forceWageBreakdowns[index] && (
                      <p className="force-wage-breakdown">
                        <strong>{forceWageBreakdowns[index]!.monthlyTotal.toLocaleString()} gp/month</strong>
                        <span>
                          {forceWageBreakdowns[index]!.ordinary} soldiers at {forceWageBreakdowns[index]!.baseWage} gp +{" "}
                          {forceWageBreakdowns[index]!.serjeants} serjeant{forceWageBreakdowns[index]!.serjeants === 1 ? "" : "s"} at{" "}
                          {forceWageBreakdowns[index]!.baseWage * 10} gp
                        </span>
                      </p>
                    )}

                    <h4 style={{ margin: "2px 0 0" }}>Equipment</h4>

                    <div className="recruitment-equipment-list" style={{ maxHeight: "none", overflow: "visible" }}>
                      <label>
                        <span>
                          <strong>Armor</strong>
                          <small>Allowed for {entry.soldierType || "this troop type"}</small>
                        </span>
                        <select
                          value={entry.armor}
                          onChange={(event) =>
                            setRoster((items) =>
                              items.map((item, itemIndex) =>
                                itemIndex === index ? { ...item, armor: event.target.value } : item
                              )
                            )
                          }
                        >
                          {forceEditorArmorOptions(entry.soldierType).filter((option) => option.name === entry.armor || !option.name.includes(" or ")).map((option) => (
                            <option value={option.name} key={option.name}>
                              {option.name} · AC {option.ac}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label>
                        <span>
                          <strong>Weapons</strong>
                          <small>
                            {recruitEquipmentRules(entry.soldierType).requiredMissileWeapons
                              ? "Required weapon + melee weapon · maximum 3"
                              : recruitEquipmentRules(entry.soldierType).requireMelee
                                ? "At least 1 melee weapon · maximum 3"
                                : "Maximum 3 weapons"}
                          </small>
                        </span>
                        <select
                          value=""
                          disabled={entry.weaponNames.length >= 3}
                          onChange={(event) => {
                            const weaponName = event.target.value;
                            if (!weaponName) return;
                            setRoster((items) =>
                              items.map((item, itemIndex) => {
                                if (itemIndex !== index) return item;
                                if (item.weaponNames.includes(weaponName) || item.weaponNames.length >= 3) return item;
                                return { ...item, weaponNames: [...item.weaponNames, weaponName] };
                              })
                            );
                          }}
                        >
                          <option value="">
                            {entry.weaponNames.length >= 3 ? "Three-weapon limit reached" : "Add weapon…"}
                          </option>
                          {forceEditorWeaponOptions(entry.soldierType)
                            .filter((weapon) => !entry.weaponNames.includes(weapon.name))
                            .map((weapon) => (
                              <option value={weapon.name} key={weapon.name}>
                                {weapon.name}
                              </option>
                            ))}
                        </select>
                      </label>

                      {entry.weaponNames.map((weaponName) => {
                        const weapon = forceEditorWeaponOptions(entry.soldierType).find(
                          (item) => item.name === weaponName
                        );
                        return (
                          <div
                            key={weaponName}
                            style={{
                              display: "grid",
                              gridTemplateColumns: "minmax(0, 1fr) auto",
                              alignItems: "center",
                              gap: 10,
                              padding: "9px 11px",
                              borderBottom: "1px solid var(--line-soft)",
                            }}
                          >
                            <span style={{ display: "grid", gap: 2, minWidth: 0 }}>
                              <strong>{weaponName}</strong>
                              {weapon && (weapon.damageSmallMedium || weapon.damageLarge) && (
                                <small style={{ color: "var(--muted)" }}>
                                  {weapon.damageSmallMedium} vs S/M · {weapon.damageLarge} vs L
                                </small>
                              )}
                            </span>
                            <button
                              className="secondary-action"
                              type="button"
                              onClick={() =>
                                setRoster((items) =>
                                  items.map((item, itemIndex) =>
                                    itemIndex === index
                                      ? {
                                          ...item,
                                          weaponNames: item.weaponNames.filter((name) => name !== weaponName),
                                        }
                                      : item
                                  )
                                )
                              }
                            >
                              Remove
                            </button>
                          </div>
                        );
                      })}

                      {recruitEquipmentRules(entry.soldierType).shieldAllowed && (
                        <label>
                          <span>
                            <strong>Shield</strong>
                            <small>Optional</small>
                          </span>
                          <select
                            value={entry.shield ? "shield" : ""}
                            onChange={(event) =>
                              setRoster((items) =>
                                items.map((item, itemIndex) =>
                                  itemIndex === index
                                    ? { ...item, shield: event.target.value === "shield" }
                                    : item
                                )
                              )
                            }
                          >
                            <option value="">No shield</option>
                            <option value="shield">Shield</option>
                          </select>
                        </label>
                      )}
                    </div>

                    <div className="equipment-total">
                      <span>Armor Class</span>
                      <strong>AC {forceArmorClass(entry.armor, entry.shield)}</strong>
                    </div>
                  </div>
                </div>
              ))}
              <button
                className="secondary-action force-roster-add"
                type="button"
                onClick={() => setRoster((items) => [...items, { soldierType: "", men: "", armor: "None", shield: false, weaponNames: [], missingSerjeants: 0 }])}
              >
                <Plus size={17} /> Add Soldier Type
              </button>
              <p className="force-roster-total">
                Total strength: <strong>{forceStrength.toLocaleString()} men</strong>
                {clericFightingForce && <small> · maximum 200</small>}
              </p>
              <p className="force-roster-total">
                {clericFightingForce || retainer?.landService==="exempt"
                  ? <><strong>No soldier or serjeant upkeep</strong></>
                  : <>Automatic monthly upkeep: <strong>{automaticMonthlyUpkeep.toLocaleString()} gp</strong></>}
              </p>
            </fieldset>
          )}
          {kind === "force" && !clericFightingForce && hasManualWageTypes ? <label>
            Additional monthly upkeep for leader or existing custom types
            <input
              name="manualForceUpkeep"
              type="number"
              min="0"
              step="1"
              defaultValue={Math.max(0, Number(retainer?.wageGp || 0) - automaticMonthlyUpkeep)}
              inputMode="numeric"
            />
            <small>Standard soldier wages and serjeants are calculated automatically above.</small>
          </label> : kind === "force" ? null : <div className="retainer-cost-fields">
            <label>
              Recurring cost
              <input name="amount" type="number" min="0" step="1" defaultValue={retainer?.wageGp ?? ""} required inputMode="numeric" />
            </label>
            <label>
              Coin
              <select name="costCoin" defaultValue={retainer?.costCoin || "gp"}>
                <option value="pp">pp</option>
                <option value="gp">gp</option>
                <option value="sp">sp</option>
                <option value="cp">cp</option>
              </select>
            </label>
          </div>}
          {kind === "force" && (
            <label>
              Date hired
              <input
                name="hiringDate"
                type="date"
                defaultValue={String(retainer?.hiringDate || retainer?.createdAt || new Date().toISOString()).slice(0, 10)}
                required
              />
            </label>
          )}
          {kind !== "force" && <label>
            Cost frequency
            <select name="wageFrequency" defaultValue={retainer?.wageFrequency || "monthly"}>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="annually">Annual</option>
            </select>
          </label>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="retainer-modal-actions">
            <button className="secondary-action" type="button" onClick={onClose}>Cancel</button>
            <button className="primary-action" type="submit" disabled={saving}>
              {saving ? "Saving…" : retainer ? "Save Changes" : kind === "individual" ? "Add Retainer" : "Add Fighting Force"}
            </button>
          </div>
        </form>
        </div>
      </section>
    </div>
  );
}
