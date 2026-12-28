import { SOLDIER_MONTHLY_WAGES_GP } from "../../shared/soldierPay";
import type { Offer } from "../../shared/recruitment";

export function offerTitle(offer: Offer) {
  const category = offer.soldierType.replace(/^Select any type of /, "");
  if (category === offer.soldierType) return offer.quantity + " × " + category;
  return "Choose " + offer.quantity + " " + category;
}

export function SoldierType({
  choices,
  value,
  onChange,
}: {
  choices: string[];
  value: string;
  onChange: (type: string) => void;
}) {
  if (choices.length < 2) return null;
  return (
    <label className="recruitment-force-field">
      Soldier type
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {choices.map((type) => {
          const wage = SOLDIER_MONTHLY_WAGES_GP[type];
          return (
            <option key={type} value={type}>
              {type[0].toUpperCase() + type.slice(1)} ·{" "}
              {wage ? wage + " gp/month" : "Discuss wage"}
            </option>
          );
        })}
      </select>
    </label>
  );
}
