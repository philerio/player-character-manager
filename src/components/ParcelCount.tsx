import type { ParcelCounts } from "../../shared/census";

export function ParcelCount({
  counts,
  cell,
}: {
  counts?: ParcelCounts;
  cell: string;
}) {
  const count = counts?.[cell];
  if (!count) return null;
  return (
    <p className="parcel-count">
      <strong>{count.residents.toLocaleString()}</strong> residents ·{" "}
      {count.taxable === undefined
        ? "Taxable count pending"
        : count.taxable.toLocaleString() + " taxable"}
    </p>
  );
}
