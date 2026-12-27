import {
  basicStock,
  pricedGoods,
  validStock,
  defaultStock,
  shopTypes,
  sellsEquipment,
} from "../shared/provisioner";
import {
  panoramaProblem,
  type Panorama,
  type Listing,
} from "../shared/settlement";
import {
  activeGrantSql,
  requireGrant,
  type BotBinding,
  type BotGrant,
} from "./botConnection";
import { verifyPersonal } from "./botLookup";
import { ApiError } from "./errors";
import type { Row } from "./ruleContext";
import { commandHash } from "./game";

export const stockTool = {
  name: "provisionerStock",
  description:
    "On the personal DM's instruction list equipment shops by regional hexId, including each trade's default catalogue IDs. Replace one shop's stock using its siteId, serviceId and expectedVersion. Supply the complete list of catalogue IDs or reset to the trade default. No price or other place edits.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["grantRevision", "operation"],
    properties: {
      grantRevision: { type: "integer", minimum: 1 },
      operation: { type: "string", enum: ["list", "replace", "reset"] },
      hexId: { type: "string", maxLength: 160 },
      siteId: { type: "string", maxLength: 160 },
      serviceId: { type: "string", maxLength: 80 },
      expectedVersion: { type: "integer", minimum: 1 },
      stock: {
        type: "array",
        items: { type: "string" },
        uniqueItems: true,
        maxItems: pricedGoods.length,
      },
    },
    oneOf: [
      { properties: { operation: { const: "list" } }, required: ["hexId"] },
      {
        properties: { operation: { const: "replace" } },
        required: ["siteId", "serviceId", "expectedVersion", "stock"],
      },
      {
        properties: { operation: { const: "reset" } },
        required: ["siteId", "serviceId", "expectedVersion"],
      },
    ],
  },
  annotations: { readOnlyHint: false, idempotentHint: true },
};

export async function botStock(
  db: D1Database,
  env: BotBinding,
  grant: BotGrant,
  proof: string | null,
  input: Row,
) {
  await verifyPersonal(env, grant, proof, input, "provisionerStock");
  await requireGrant(db, env, grant);
  const { operation, hexId, siteId, serviceId, expectedVersion, stock } = input;
  const invalid = () =>
    new ApiError(400, "Check the shop and catalogue items.");
  const changed = () =>
    new ApiError(409, "Read the current shop stock before editing.");
  const fields =
    operation === "list"
      ? ["hexId"]
      : [
          "siteId",
          "serviceId",
          "expectedVersion",
          ...(operation === "replace" ? ["stock"] : []),
        ];
  if (
    Object.keys(input).some(
      (k) => !["operation", "grantRevision", ...fields].includes(k),
    )
  )
    throw invalid();
  const id = (s: unknown, n = 160) =>
    typeof s === "string" && s.trim() && s.length <= n;
  if (operation === "list") {
    if (!id(hexId)) throw invalid();
    const { results } = await db
      .prepare(
        `SELECT s.name,s.id siteId,r.version,json_extract(r.details,'$.panorama.entries') entries
      FROM geo_sites s JOIN geo_directory_revisions r ON r.site_id=s.id
      WHERE s.hex_id=? AND r.version=(SELECT max(version) FROM geo_directory_revisions WHERE site_id=s.id)
      AND json_type(r.details,'$.panorama.entries')='array' ORDER BY s.id`,
      )
      .bind(hexId)
      .all<Row>();
    return {
      ok: true,
      defaults: Object.fromEntries(
        shopTypes.map((trade) => [trade, defaultStock(trade)]),
      ),
      catalogue: pricedGoods.map(({ id, name, amount, coin, category }) => ({
        id,
        name,
        category,
        amount,
        coin,
        // Older callers use this flag for the provisioner only.
        default: basicStock.includes(id),
      })),
      shops: results.flatMap(({ name, siteId, version, entries }) => {
        const listings: Listing[] = JSON.parse(entries);
        return listings.flatMap(({ id, name: shop, type, stock }) => {
          if (!sellsEquipment(type)) return [];
          const localDefault = defaultStock(type, listings);
          return [
            {
              name,
              siteId,
              version,
              serviceId: id,
              shop: shop ?? null,
              trade: type,
              stock: stock ?? localDefault,
              inherited: stock === undefined,
              localDefault,
            },
          ];
        });
      }),
    };
  }
  if (
    !id(siteId) ||
    !id(serviceId, 80) ||
    !Number.isSafeInteger(expectedVersion) ||
    expectedVersion < 1 ||
    !(operation === "reset" || (operation === "replace" && validStock(stock)))
  )
    throw invalid();
  const command = "bot-stock:" + (await commandHash(input));
  const version = expectedVersion + 1;
  const receipt = { ok: true, siteId, serviceId, version };
  const current = await db
    .prepare(
      "SELECT version,actor_id,command_id,details FROM geo_directory_revisions WHERE site_id=? ORDER BY version DESC LIMIT 1",
    )
    .bind(siteId)
    .first<Row>();
  if (current?.command_id === command && current.actor_id === grant.dmId)
    return receipt;
  if (!current || current.version !== expectedVersion) throw changed();
  const details = JSON.parse(current.details);
  const panorama: Panorama = details.panorama;
  const shop = panorama?.entries.find(
    (e) => e.id === serviceId && sellsEquipment(e.type),
  );
  if (!shop) throw changed();
  if (operation === "reset") delete shop.stock;
  else shop.stock = stock;
  if (panoramaProblem(panorama)) throw invalid();
  // Preserve the whole DM record. A concurrent directory edit or revoked grant wins.
  const saved = await db
    .prepare(
      `INSERT INTO geo_directory_revisions(site_id,version,actor_id,command_id,details)
     SELECT ?,?,?,?,? WHERE (SELECT max(version) FROM geo_directory_revisions WHERE site_id=?)=? AND ${activeGrantSql}`,
    )
    .bind(
      siteId,
      version,
      grant.dmId,
      command,
      JSON.stringify(details),
      siteId,
      expectedVersion,
      grant.revision,
      grant.dmId,
    )
    .run();
  if (saved.meta.changes !== 1) throw changed();
  return receipt;
}
