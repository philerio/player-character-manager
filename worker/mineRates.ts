import {
  defaultMineRates,
  mineLimits,
  type MineSettings,
} from "../shared/mining";
import { coinValueInCopper } from "../shared/coins";

// One campaign-wide revision, independent of individual holding clocks.
export const mineRatesKey = "market.mineRates";
export const mineVersionCheck =
  "coalesce((SELECT json_extract(value,'$.version') FROM settings WHERE key=?),0)=?";

export function parseMineRates(value?: string | null): MineSettings {
  if (!value) return { version: 0, ...defaultMineRates };
  const saved: MineSettings = JSON.parse(value);
  saved.commissionPercent ??= defaultMineRates.commissionPercent;
  // Older campaigns have seven rates. Preserve the DM's existing gold
  // price when seeding the new platinum rate.
  saved.yields.platinum ??= defaultMineRates.yields.platinum;
  saved.prices.platinum ??= Math.min(
    mineLimits.price,
    (saved.prices.gold * coinValueInCopper.pp) / coinValueInCopper.gp,
  );
  return saved;
}

export async function readMineRates(db: D1Database) {
  return parseMineRates(
    (
      await db
        .prepare("SELECT value FROM settings WHERE key=?")
        .bind(mineRatesKey)
        .first<{ value: string }>()
    )?.value,
  );
}
