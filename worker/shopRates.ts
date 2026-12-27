import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";
import { ApiError } from "./errors";

const current =
  "coalesce((SELECT json_extract(value,'$.version') FROM settings WHERE key=?),0)=?";

const policies = {
  resale: {
    key: "market.equipmentResale",
    label: "resale rate",
    percent: 50,
    max: 100,
  },
  exchange: {
    key: "market.exchangeFee",
    label: "exchange fee",
    percent: 4,
    max: 99,
  },
};
type Policy = keyof typeof policies;
function checkPercent(policy: Policy, value: number) {
  const { max, label } = policies[policy];
  if (!Number.isSafeInteger(value) || value < 0 || value > max)
    throw new ApiError(
      400,
      `Enter a whole percentage from 0 to ${max} for the ${label}.`,
    );
}
export async function readRate(access: SessionAccess, policy: Policy) {
  const { key, percent } = policies[policy];
  const row = await access.db
    .prepare("SELECT value FROM settings WHERE key=?")
    .bind(key)
    .first<{ value: string }>();
  const rates: { version: number; percent: number } = row
    ? JSON.parse(row.value)
    : { version: 0, percent };
  checkPercent(policy, rates.percent);
  access.requireCurrent(current, key, rates.version);
  return rates;
}
export async function saveRate(
  access: SessionAccess,
  policy: Policy,
  { percent, expectedVersion }: Row,
) {
  const { key, label } = policies[policy];
  checkPercent(policy, percent);
  const rates = { percent, version: expectedVersion + 1 };
  const saved = await access.first(
    access.db
      .prepare(
        "INSERT INTO settings(key,value) SELECT ?,? WHERE " +
          current +
          " ON CONFLICT(key) DO UPDATE SET value=excluded.value RETURNING key",
      )
      .bind(key, JSON.stringify(rates), key, expectedVersion),
  );
  if (!saved)
    throw new ApiError(409, `The ${label} changed. Reload before saving.`);
  return { ok: true, ...rates };
}
