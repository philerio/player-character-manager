// Run against the production build. Count every eagerly loaded chunk, not
// just the entry file that Vite names "index".
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const html = readFileSync("dist/index.html", "utf8");
const initial = new Set(
  [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.js)"/g)].map((m) => m[1]),
);
assert(initial.size > 0, "Could not find startup scripts");
let raw = 0,
  gzip = 0;
for (const path of initial) {
  const bytes = readFileSync("dist" + path);
  assert(
    !/\/(CampaignCalendar|PurchaseModal|equipment)-/.test(path),
    path + " loaded the calendar view or catalog at startup",
  );
  assert(
    !/\/(?:MapEditor|mapEditor|mapImport|xlsx|LocalViewer|LocalArt)-/.test(
      path,
    ),
    path + " must stay off the startup path",
  );
  raw += bytes.length;
  gzip += gzipSync(bytes).length;
  assert(
    !/\/(dm-tools|RouteButton|RouteEditor|routes|Transport|TravelDesk|TravelParty|WaterTravel|WorldPresence)-/.test(
      path,
    ),
    path + " loaded DM or travel controls at startup",
  );
  assert(
    !/\/(Inbox|InboxButton|mailValidation|ChatButton|Dialogue)-/.test(path),
    path + " loaded mail at startup",
  );
  assert(
    !/\/(BotDrafts|CampaignBotAccess|CampaignBotHealth|[Cc]hronicle|chronicleValidation|draftValidation)-/.test(
      path,
    ),
    path + " loaded Campaign Bot tools at startup",
  );
  assert(
    !/\/(WorldView|AtlasViewport|worldAtlas|LocalViewer|localExample)-/.test(
      path,
    ),
    path + " loaded world maps at startup",
  );
  assert(
    !/\/(xlsx|demoApi|useLegacyWallet|TerritorySection|CampaignViews|Diagnostics|PlayerManagement|CommandCenter|DeviceSaves|AccountViews|JournalViews|BackendResults|WalletViews|TransferPanel|ObligationDetails|DraftReviewDialog|CharacterRegistration|CharacterSheetEditor|CharacterSheetView|CharacterDialogs|PrintSheet|PrintableRecord|[Aa]bilityModifiers|[Cc]haracterRules|[Cc]haracterAbilities|[Cc]haracterCombat|[Ww]eaponCard|CharacterRoster)-/.test(
      path,
    ),
    path + " loaded at startup",
  );
}
console.log("Startup JavaScript", { files: initial.size, bytes: raw, gzip });
assert(initial.size <= 5, "Unexpected extra requests at startup");
assert(
  raw < 480000 && gzip < 142000,
  "Startup grew beyond the 03.8a budget. Measure before changing the limits.",
);
