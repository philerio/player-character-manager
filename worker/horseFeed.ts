import type { GearChange, GearItem } from "../shared/gear";
import { readChoice } from "./conveyance";
import { guard } from "./parties";
import { ApiError } from "./errors";
import { grainSource } from "../shared/gear";

export async function travelAnimal(
  db: D1Database,
  id: string,
  items: GearItem[],
  batch: D1PreparedStatement[],
) {
  const { choice, token } = await readChoice(db, id);
  if (choice.mode === "Foot") return;
  const mount = choice.mode === "Drive" ? choice.team[0] : choice.mount;
  const animal = items.find((i) => i.id === mount && i.kind === "Mount");
  if (!animal) throw new ApiError(409, "Check the traveling mount.");
  batch.push(
    ...guard(
      db,
      "(SELECT token FROM geo_transport_choices WHERE character_id=?)=?",
      id,
      token,
    ),
  );
  return {
    mount,
    name: animal.name,
    wagon: choice.mode === "Drive" ? choice.wagon : undefined,
  };
}
export async function useGrain(
  db: D1Database,
  s: { id: string; actor: string; gear: { items: GearItem[] } },
  animal: Awaited<ReturnType<typeof travelAnimal>>,
  quantity: number,
  changes: GearChange[],
  batch: D1PreparedStatement[],
  required: boolean,
) {
  const items = s.gear.items;
  let source: "gear" | "pack" | "wagon" | "missed" = "missed",
    command: string | null = null;
  for (const kind of ["gear", "pack"] as const) {
    for (const item of items) {
      if (!quantity || grainSource(item, items, animal?.mount) !== kind)
        continue;
      const amount = Math.min(quantity, item.quantity);
      changes.push({ kind: "use", id: item.id, quantity: amount });
      quantity -= amount;
      source = kind;
    }
  }
  if (quantity && animal?.wagon) {
    const wagon = animal.wagon;
    const sql =
      "FROM geo_transport_wagons w JOIN geo_transport_here h ON h.wagon=w.id AND h.character_id=w.owner WHERE w.id=? AND w.owner=?";
    const load = await db
      .prepare("SELECT w.items,w.revision " + sql)
      .bind(wagon, s.id)
      .first<{ items: string; revision: number }>();
    if (!load) throw new ApiError(409, "The wagon location changed.");
    batch.push(
      ...guard(
        db,
        "EXISTS(SELECT 1 " + sql + " AND w.revision=?)",
        wagon,
        s.id,
        load.revision,
      ),
    );
    const cargo: GearItem[] = JSON.parse(load.items);
    const used: { id: string; quantity: number }[] = [];
    for (const i of cargo) {
      if (!quantity || !grainSource(i, cargo)) continue;
      const n = Math.min(quantity, i.quantity);
      used.push({ id: i.id, quantity: n });
      i.quantity -= n;
      quantity -= n;
    }
    if (used.length) {
      source = "wagon";
      command = "grain-" + crypto.randomUUID();
      const count = used.reduce((sum, u) => sum + u.quantity, 0);
      batch.push(
        db
          .prepare(
            "UPDATE geo_transport_wagons SET revision=revision+1,items=? WHERE id=?",
          )
          .bind(JSON.stringify(cargo.filter((i) => i.quantity)), wagon),
        db
          .prepare(
            "INSERT INTO geo_transport_history(wagon,actor,character_id,operation,command_id,details,saved_ms) VALUES(?,?,?,'feed',?,?,?)",
          )
          .bind(
            wagon,
            s.actor,
            s.id,
            command,
            JSON.stringify({
              detail:
                (required ? "Shared grain" : "Fed mount") +
                " · " +
                count +
                " daily serving(s)",
              used,
            }),
            Date.now(),
          ),
      );
    }
  }
  if (required && quantity)
    throw new ApiError(
      409,
      "Not enough grain with you, your selected mount or your wagon.",
    );
  return { source, command };
}
