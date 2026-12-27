import { services, serviceLabel } from "../shared/settlement";
// Read only the columns used by correspondence and private proprietor profiles.
export const tabs = [
  "Commoners",
  "Nobles",
  "Sages",
  "Adventurers",
  "Enemies",
  "Unique",
];
type Grid = string[][];
type Values = { range: string; values?: Grid };
export type DirectorySource = {
  key: string;
  owner?: string;
  read: (ranges: string[]) => Promise<Values[]>;
};
class SheetIssue extends Error {}
function problem(reason: string): never {
  throw new SheetIssue(reason);
}
export function sheetIssue(error: unknown) {
  return error instanceof SheetIssue
    ? error.message
    : "The directory could not be read. Check the connection and try again.";
}

// Loopback development always uses the fixture even if secrets exist.
export type DirectoryBinding = { ALLOWED_ORIGINS: string; NPC_SHEET?: string };
export function directorySource(env: DirectoryBinding): DirectorySource {
  if (!env.NPC_SHEET || !/^https:\/\/[a-z0-9.-]+$/i.test(env.ALLOWED_ORIGINS))
    return localDirectory;
  try {
    const secret = JSON.parse(env.NPC_SHEET);
    if (
      ![
        "owner",
        "spreadsheetId",
        "clientId",
        "clientSecret",
        "refreshToken",
      ].every((k) => typeof secret[k] === "string" && secret[k].trim())
    )
      throw Error();
    return { ...googleDirectory(secret), owner: secret.owner };
  } catch {
    throw Error("Invalid NPC directory settings.");
  }
}

// For the connected server only. Pass server secrets with read-only Sheets
// consent. Neither the browser nor a mail command can configure this reader.
export function googleDirectory(
  secrets: {
    spreadsheetId: string;
    clientId: string;
    clientSecret: string;
    refreshToken: string;
  },
  request: typeof fetch = fetch,
): DirectorySource {
  const { spreadsheetId, clientId, clientSecret, refreshToken } = secrets;
  if (!/^[\w-]+$/.test(spreadsheetId)) throw Error("Invalid spreadsheet ID");
  let accessToken: string | undefined;
  return {
    key: "google:" + spreadsheetId,
    async read(ranges) {
      if (!accessToken) {
        const token = await request("https://oauth2.googleapis.com/token", {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(10000),
          body: new URLSearchParams({
            client_id: clientId,
            client_secret: clientSecret,
            refresh_token: refreshToken,
            grant_type: "refresh_token",
          }),
        });
        if (!token.ok) throw Error("Authorization failed");
        const auth = await token.json<{ access_token: string }>();
        if (!auth.access_token) throw Error("Authorization failed");
        accessToken = auth.access_token;
      }
      const url = new URL(
        "https://sheets.googleapis.com/v4/spreadsheets/" +
          spreadsheetId +
          "/values:batchGet",
      );
      for (const range of ranges) url.searchParams.append("ranges", range);
      const res = await request(url.toString(), {
        headers: { Authorization: "Bearer " + accessToken },
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) throw Error("Sheet unavailable");
      return (await res.json<{ valueRanges: Values[] }>()).valueRanges;
    },
  };
}

// Keep development offline, even if unrelated Google credentials are present.
// Match the real tab shapes, including the different name column on Nobles.
const samples = [
  ["Alys Reed", "Market square", "", "NPC-TEST0001"],
  ["Torren Ash", "North keep", "Baron", "NPC-TEST0002"],
  ["Mira Quill", "Old library", "", "NPC-TEST0003"],
  ["Finn Grey", "West gate", "", "NPC-TEST0004"],
  ["The Cinder", "Black tower", "", "NPC-TEST0005"],
  ["Lantern Keeper", "Marsh road", "", "NPC-TEST0006"],
];
export const localDirectory: DirectorySource = {
  key: "fictional",
  async read(ranges) {
    return ranges.map((range) => {
      const [tab, area] = range.split("!"),
        i = tabs.indexOf(tab);
      const grid: Grid = [[], []];
      for (const [j, column] of [
        i === 1 ? "C" : "B",
        "A",
        i === 1 ? "I" : "",
        "PQSPPP"[i],
      ].entries()) {
        if (!column) continue;
        const index = column.charCodeAt(0) - 65;
        grid[0][index] = ["Name", "Location", "Title", "NPC ID"][j];
        grid[1][index] = samples[i][j];
      }

      {
        const profile =
          i === 0
            ? [
                "J2",
                "Tavern",
                "",
                "42",
                "Welcomes travelers and keeps their secrets.",
                "A former drover who bought the tavern with her sister.",
              ]
            : i === 1
              ? [
                  "I5",
                  "Noble residence",
                  "Damocles",
                  "54",
                  "Insists on proper introductions.",
                  "Baron of the northern march.",
                ]
              : ["", "", "", "", "", ""];
        [
          "Hex",
          "Service",
          "Settlement",
          "Age",
          "General tendencies",
          "Bio",
        ].forEach((key, j) => {
          const index = j === 5 ? 9 : j + 3;
          grid[0][index] = key;
          grid[1][index] = profile[j];
        });
      }
      const col = area.charCodeAt(0) - 65;
      return {
        range,
        values: area === "A1:Z1" ? [grid[0]] : grid.map((row) => [row[col]]),
      };
    });
  },
};
function cell(value: unknown, limit: number, where: string) {
  if (value == null) return "";
  if (
    typeof value !== "string" ||
    value.length > limit ||
    /[\x00-\x1f\x7f]/.test(value) ||
    value.startsWith("#")
  )
    problem("Check the value in " + where + ".");
  return value.trim();
}

const serviceColumns: Record<string, string[]> = {
  Hex: ["hex", "regional hex", "world hex", "hex number", "hex id"],
  Service: ["service", "service type", "business", "establishment"],
  Settlement: ["settlement", "settlement name", "town"],
  Age: ["age"],
  Tendencies: ["general tendencies", "tendencies"],
  Bio: ["bio", "biography", "description", "npc bio"],
};
function trade(name: string) {
  const key = name.toLowerCase().replaceAll("’", "'");
  return (
    services.find((t) =>
      [t, serviceLabel(t)].some(
        (label) => label.toLowerCase().replaceAll("’", "'") === key,
      ),
    ) ?? name
  );
}
export async function readNpcs(
  source: DirectorySource,
  waiting: string[] = [],
) {
  async function read(ranges: string[]) {
    const results = await source.read(ranges);
    if (!Array.isArray(results) || results.length !== ranges.length)
      problem("Some tabs could not be read. Check all six tabs.");
    return ranges.map((range, i) => {
      const item = results[i],
        actual = item?.range?.replaceAll("'", "");
      if (
        !actual ||
        actual.split(":")[0] !== range.split(":")[0] ||
        !Array.isArray(item.values) ||
        !item.values.length ||
        item.values.some((row) => !Array.isArray(row))
      )
        problem("Check the headers in " + range + ".");
      return item.values;
    });
  }
  const headers = await read(tabs.map((t) => t + "!A1:Z1"));
  const columns = tabs.flatMap((tab, i) => {
    const row = headers[i][0].map((v) => v?.trim().toLowerCase());
    const optional: Record<string, string> = {};
    for (const [field, aliases] of Object.entries(serviceColumns)) {
      const header = aliases.find((h) => row.includes(h));
      if (header) optional[field] = header;
    }
    return [
      "Name",
      "NPC ID",
      "Location",
      ...(tab === "Nobles" ? ["Title"] : []),
      ...(optional.Hex && optional.Service ? Object.keys(optional) : []),
    ].map((field) => {
      const k = optional[field] ?? field.toLowerCase(),
        n = row.indexOf(k);
      if (n < 0 || n !== row.lastIndexOf(k))
        problem("Check the " + field + " header in " + tab + ".");
      const letter = String.fromCharCode(65 + n);
      return {
        tab,
        field,
        header: k,
        range: tab + "!" + letter + "1:" + letter,
      };
    });
  });
  const grids = await read(columns.map((c) => c.range));
  const seen = new Set<string>();
  const records = [];
  for (const tab of tabs) {
    const fields = new Map<string, Grid>();
    columns.forEach((c, i) => {
      if (c.tab !== tab) return;
      if (grids[i][0][0]?.trim().toLowerCase() !== c.header)
        problem("The headers changed. Please sync again.");
      fields.set(c.field, grids[i]);
    });
    const end = Math.max(...Array.from(fields.values(), (g) => g.length));
    for (let n = 1; n < end; n++) {
      const where = tab + " row " + (n + 1);
      const get = (f: string, max: number) =>
        cell(fields.get(f)?.[n]?.[0], max, where);
      const name = get("Name", 120),
        key = get("NPC ID", 80);
      if (!name && !key) continue;
      // A name and its on-edit ID can arrive in separate Sheet revisions.
      // Do not guess the identity or block unrelated additions.
      if (name && !key) {
        waiting.push(where);
        continue;
      }
      if (!name || !/^NPC-[A-Z0-9_-]{4,76}$/.test(key) || seen.has(key))
        problem("Check the name and unique NPC ID in " + where + ".");
      seen.add(key);

      const hex = get("Hex", 80)
          .replace(/^damocles\s*[/·-]?\s*/i, "")
          .toUpperCase(),
        service = get("Service", 160);
      const bio = (field: string) => {
        const value = fields.get(field)?.[n]?.[0];
        if (value == null || value === "") return undefined;
        if (
          typeof value !== "string" ||
          value.length > 4000 ||
          /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value) ||
          value.startsWith("#")
        )
          problem("Check " + field + " in " + where + ".");
        return value.trim() || undefined;
      };
      const assignment =
        hex && service
          ? {
              hexId: "damocles/" + hex,
              service: trade(service),
              place: get("Settlement", 160),
              profile: {
                age: get("Age", 48) || undefined,
                tendencies: bio("Tendencies"),
                description: bio("Bio"),
              },
            }
          : undefined;
      records.push({
        assignment,
        key,
        name,
        title: get("Title", 160),
        location: get("Location", 240),
        category: tab,
      });
    }
  }
  if (!records.length) problem("No named NPCs found. Check the directory.");
  return records;
}
