import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { randomUUID } from "node:crypto";

function fixture(locked = false) {
  const state = { released: 0, writes: 0 };
  const script = {
    LockService: {
      getDocumentLock: () => ({
        tryLock: () => !locked,
        releaseLock: () => state.released++,
      }),
    },
    SpreadsheetApp: { flush() {} },
    Utilities: { getUuid: randomUUID },
  };
  runInNewContext(
    readFileSync(new URL("NpcIds.gs", import.meta.url), "utf8"),
    script,
  );
  function sheet(name, rows) {
    return {
      getName: () => name,
      getLastRow: () => rows.length,
      getLastColumn: () => rows[0].length,
      getRange(y, x, h, w) {
        const cells = () =>
          rows.slice(y - 1, y - 1 + h).map((r) => r.slice(x - 1, x - 1 + w));
        return {
          getDisplayValues: cells,
          getValues: () =>
            cells().map((r) => r.map((v) => (v.startsWith("=") ? "" : v))),
          getFormulas: () =>
            cells().map((r) => r.map((v) => (v.startsWith("=") ? v : ""))),
          isBlank: () => cells().every((r) => r.every((c) => c === "")),
          setValues(values) {
            assert.equal(rows[0][x - 1], "NPC ID");
            assert.equal(w, 1);
            assert.equal(h, values.length);
            state.writes++;
            values.forEach(([id], i) => {
              assert.equal(rows[y - 1 + i][x - 1], "");
              rows[y - 1 + i][x - 1] = id;
            });
          },
        };
      },
    };
  }
  return {
    sheet,
    state,
    edit: (s) => script.onEdit({ range: { getSheet: () => s } }),
    open: (tabs) => script.onOpen({ source: { getSheets: () => tabs } }),
  };
}
test("multirow edits allocate literal IDs only for named rows and leave moved identities intact", () => {
  const { sheet, state, edit, open } = fixture();
  const rows = [
    ["NPC ID", "Name"],
    ["NPC-EXISTING", "A"],
    ["", "B"],
    ["", "B"],
    ["", " "],
    ['=""', "C"],
    ["", "#REF!"],
  ];
  const source = sheet("Sages", rows);
  edit(source);
  const ids = rows.slice(2, 4).map((r) => r[0]);
  for (const id of ids) assert.match(id, /^NPC-[0-9A-F]{32}$/);
  assert.notEqual(ids[0], ids[1]);
  assert.equal(rows[1][0], "NPC-EXISTING");
  assert.deepEqual(
    rows.slice(4).map((r) => r[0]),
    ["", '=""', ""],
  );
  rows[2][1] = "Renamed";
  edit(source);
  const moved = [["Name", "NPC ID"], rows.splice(2, 1)[0].reverse()];
  open([source, sheet("Nobles", moved)]);
  assert.deepEqual(moved[1], ["Renamed", ids[0]]);
  assert.equal(state.writes, 1);
  assert.equal(state.released, 3);
});
test("on open fills missing IDs on all six tabs and ignores ambiguous headers or unrelated sheets", () => {
  const { sheet, state, open } = fixture();
  const tabs = [
    "Commoners",
    "Nobles",
    "Sages",
    "Adventurers",
    "Enemies",
    "Unique",
    "Other",
  ];
  const data = tabs.map(() => [
    ["Name", "NPC ID"],
    ["Person", ""],
  ]);
  open([
    ...tabs.map((t, i) => sheet(t, data[i])),
    sheet("Unique", [
      ["Name", "NPC ID", "NPC ID"],
      ["A", "", ""],
    ]),
  ]);
  assert.equal(state.writes, 6);
  assert.equal(data[6][1][1], "");
  assert.equal(new Set(data.slice(0, 6).map((d) => d[1][1])).size, 6);
});
test("a busy document is left alone", () => {
  const { sheet, state, edit } = fixture(true);
  edit(
    sheet("Commoners", [
      ["Name", "NPC ID"],
      ["Person", ""],
    ]),
  );
  assert.equal(state.writes, 0);
});
