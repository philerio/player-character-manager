import { coastalSchedules } from "../shared/waterChart.ts";
import { mkdirSync, writeFileSync } from "node:fs";
import { syntheticDatabase } from "./performance/fixture.mjs";
import { printedDetails } from "./printed-services.mjs";
import { convertWorkbook } from "./import-workbook.mjs";
import { fixtureSheets } from "./d1-fixture.mjs";
// Start the local campaign with just the printed atlas. Legacy subhex
// examples belong to the disposable integration fixtures only.
const sheets = fixtureSheets();
sheets["Territory Hexes"] = [];
const result = convertWorkbook(sheets);
if (result.errors.length) throw Error(result.errors.join("\n"));
// Use the public labels in a fresh in-memory schema. Only seed the local
// fixture. This does not alter any configured establishment on later starts.
const db = syntheticDatabase();
const printed = db
  .prepare(
    "SELECT site_id id,caption name,hex_id hexId FROM geo_printed_labels ORDER BY site_id",
  )
  .all();
const quote = (value) =>
  db.prepare("SELECT quote(?) AS value").get(value).value;
const defaults = printed
  .map((site) => {
    const details = printedDetails(site);
    return (
      "UPDATE geo_sites SET kind=" +
      quote(details.kind) +
      " WHERE id=" +
      quote(site.id) +
      ";\nINSERT INTO geo_directory_revisions(site_id, version, actor_id, command_id, details) VALUES (" +
      [
        quote(site.id),
        1,
        quote("dm"),
        quote("public-services-" + site.id),
        quote(JSON.stringify(details)),
      ].join(",") +
      ");"
    );
  })
  .join("\n");
const passages = coastalSchedules()
  .map(
    ({ id, details: d }) =>
      "INSERT INTO geo_water_routes(id,revision,origin,destination,details) VALUES(" +
      [quote(id), 1, quote(d.from), quote(d.to), quote(JSON.stringify(d))].join(
        ",",
      ) +
      ");",
  )
  .join("\n");
db.close();
mkdirSync("migration-output", { recursive: true });
writeFileSync(
  "migration-output/local-seed.sql",
  result.sql + "\n" + defaults + "\n" + passages + "\n",
  {
    flag: "wx",
    mode: 0o600,
  },
);
console.log(
  "Synthetic local seed written. Accounts: dm/player/other@example.test; password: local-test-password.",
);
