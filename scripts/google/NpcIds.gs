// Bound to the NPC spreadsheet. No network access, extra menus or credentials.
// If the project already has either trigger, call its helper from that trigger.
function onEdit(e) {
  if (e && e.range) fillNpcIds_([e.range.getSheet()]);
}

function onOpen(e) {
  // Catch edits made while offline, missed events and imports on the next open.
  if (e && e.source) fillNpcIds_(e.source.getSheets());
}

function fillNpcIds_(sheets) {
  const names = [
    "Commoners",
    "Nobles",
    "Sages",
    "Adventurers",
    "Enemies",
    "Unique",
  ];
  const targets = sheets.filter((sheet) => names.includes(sheet.getName()));
  if (!targets.length) return;
  const lock = LockService.getDocumentLock();
  if (!lock || !lock.tryLock(5000)) return;
  try {
    for (const sheet of targets) {
      const rows = sheet.getLastRow() - 1;
      if (rows < 1) continue;
      const headers = sheet
        .getRange(1, 1, 1, sheet.getLastColumn())
        .getDisplayValues()[0]
        .map((value) => value.trim().toLowerCase());
      const name = headers.indexOf("name");
      const id = headers.indexOf("npc id");
      if (
        name < 0 ||
        id < 0 ||
        name !== headers.lastIndexOf("name") ||
        id !== headers.lastIndexOf("npc id")
      )
        continue;

      const people = sheet.getRange(2, name + 1, rows, 1).getDisplayValues();
      const column = sheet.getRange(2, id + 1, rows, 1);
      const values = column.getValues();
      const formulas = column.getFormulas();
      const needsId = (i) =>
        i < rows &&
        people[i][0].trim() &&
        !people[i][0].trim().startsWith("#") &&
        values[i][0] === "" &&
        !formulas[i][0];
      for (let i = 0; i < rows;) {
        if (!needsId(i)) {
          i++;
          continue;
        }
        const start = i;
        while (needsId(i)) i++;
        const range = sheet.getRange(start + 2, id + 1, i - start, 1);
        // Never rewrite a saved ID, even if another editor pasted one meanwhile.
        if (!range.isBlank()) continue;
        range.setValues(
          Array.from({ length: i - start }, () => [
            "NPC-" + Utilities.getUuid().replace(/-/g, "").toUpperCase(),
          ]),
        );
      }
    }
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}
