import type { ScoutUnit, terrains } from "./knowledge";

export type Ground = (typeof terrains)[number];
export type Service = "mercenary" | "pledged" | "exempt";
export type LandAddress = {
  characterId: string;
  territoryId: string;
  hexId: string;
};
export type Force = {
  id: string;
  name: string;
  service: Service;
  monthly: number;
  cleric: boolean;
  groups: { type: string; group?: string; men: number; free: number }[];
};
export type Adjustment = { label: string; value: number; percent: boolean };
export type Effects = {
  military?: Adjustment;
  economy?: Adjustment;
  treasury?: {
    coin: "gp" | "pp" | "sp" | "cp";
    delta: number;
    revision: number;
  };
  troops?: {
    force: string;
    index: number;
    delta: number;
    before: number;
    type: string;
  };
};
export type Project = {
  id: string;
  // Present only for player-submitted, text-only work requests.
  discussion?: string;
  orderPlace?: string;
  kind: ProjectKind;
  cell: string;
  title: string;
  request: string;
  status:
    | "requested"
    | "active"
    | "paused"
    | "review"
    | "done"
    | "denied"
    | "cancelled";
  progress: number;
  area: number;
  workers: number;
  allocations: ScoutUnit[];
  opened: number;
  started?: number;
  readyAt?: number;
  closedAt?: number;
  // Existing trees and completed orchards placed during setup are mature.
  firstCropYear?: number;
  orchardPolicy?: import("./capacity").OrchardPolicy;
  timer?: WorkTimer;
  terrain?: Ground;
  reason?: string;
  result?: string;
  vein?: string;
  // Ongoing employment at a completed mine, separate from its construction crew.
  mining?: {
    miners: number;
    since: number;
    engineer?: import("./mining").Engineer;
    longHaul?: boolean;
    reserves?: import("./mining").OreReserve[];
    dwarfAvailable?: boolean;
  };
  engineerFor?: string;
  mix?: import("./capacity").Mix;
  deposit?: import("./capacity").Deposit;
  // An older asset matched by the DM. Stored only in private_data.
  match?: string;
  effects?: Effects;
  note?: string;
  roll?: number;
  chance?: number;
};
export type Footprint = Pick<
  Project,
  "kind" | "status" | "area" | "cell" | "vein"
>;
export type LandBoard = {
  heldAt?: number;
  parcelCounts?: import("./census").ParcelCounts;
  inherited?: Footprint[];
  revision: number;
  timeLock?: import("./availability").TimeLock;
  asOf: number;
  calendar?: Pick<
    import("./worldClock").WorldCalendar,
    "zone" | "months" | "era" | "startYear" | "epochYear"
  >;
  rates: WorkRates;
  rateVersion: number;
  labor: number;
  workforce?: import("./census").Workforce;
  reserved: number;
  farms: string[];
  mappedFields?: string[];
  setting?: number;
  census?: { known: number; controlled?: number; published?: number };
  forces: Force[];
  projects: Project[];
  chance?: Record<Ground, number>;
  treasuryRevision?: number;
};
export type LandCommand = LandAddress & {
  commandId: string;
  revision: number;
  order:
    | {
        op: "create";
        orchardPolicy?: import("./capacity").OrchardPolicy;
        rateVersion?: number;
        kind: ProjectKind;
        cell: string;
        area: number;
        title: string;
        request: string;
        workers: number;
        allocations: ScoutUnit[];
      }
    | { op: "rename"; name: string; previous: string }
    | { op: "crew"; id: string; workers: number; allocations: ScoutUnit[] }
    | {
        op: "miners";
        id: string;
        miners: number;
        hire?: import("./mining").Engineer;
      }
    | { op: "engineer"; id: string; action: "attract" | "dismiss" }
    | { op: "mineFreight"; id: string; longHaul: boolean }
    | ({ op: "oreReserve"; id: string; basis?: "project" } & Omit<
        import("./mining").OreReserve,
        "projectLb"
      >)
    | { op: "pause" | "resume" | "cancel"; id: string }
    | { op: "progress"; id: string; progress: number; note?: string }
    | { op: "duration"; id: string; workerDays: number | null }
    | { op: "rates"; rates: WorkRates; rateVersion: number }
    | ({ op: "mineRates" } & import("./mining").MineSettings)
    | { op: "approve" | "deny"; id: string; reason: string; note: string }
    | {
        op: "complete";
        id: string;
        reason: string;
        note: string;
        effects: Effects;
        setting: number;
      }
    | { op: "note"; id: string; note: string }
    | { op: "terms"; force: string; service: Service }
    | import("./census").CensusOrder
    | import("./capacity").CapacityOrder
    | import("./harvest").ForecastOrder
    | { op: "setup"; pending: boolean }
    | { op: "placeImprovement"; cell: string; kind: ProjectKind }
    | import("./rent").RentOrder
    | import("./holdingAccounts").UpkeepOrder
    | import("./market").MarketOrder
    | import("./supply").TradeAction
    | import("./harvest").AttractionOrder
    | { op: "population"; residents: number | null }
    | { op: "chances"; chance: Record<Ground, number>; setting: number };
};
export const catalog = {
  clear: "Clear woodland",
  scrub: "Clear scrub",
  field: "Prepare fields",
  pasture: "Establish pasture",
  orchard: "Plant orchard",
  timber: "Establish logging camp",
  prospect: "Prospect for ore",
  mine: "Build mine",
  house: "Build dwelling",
  barn: "Build barn",
  granary: "Build granary",
  store: "Build warehouse",
  stables: "Build stables",
  well: "Dig well",
  mill: "Build mill",
  smith: "Build smithy",
  inn: "Build inn",
  shrine: "Build shrine",
  tower: "Build watchtower",
  barracks: "Build barracks",
  fort: "Build fort",
  keep: "Build keep",
  custom: "Request specific work",
} as const;
export type ProjectKind = keyof typeof catalog;
export type WorkRates = Record<Exclude<ProjectKind, "custom">, number>;
// Campaign starting estimates in worker-days per site or per full subhex.
// A crew of 50 needs about eight months to prepare a full subhex.
export const defaultWorkRates: WorkRates = {
  clear: 18000,
  scrub: 3000,
  field: 12000,
  pasture: 4500,
  orchard: 9000,
  timber: 150,
  prospect: 30,
  mine: 2400,
  house: 300,
  barn: 240,
  granary: 400,
  store: 600,
  stables: 360,
  well: 60,
  mill: 900,
  smith: 450,
  inn: 1200,
  shrine: 300,
  tower: 1800,
  barracks: 1500,
  fort: 6000,
  keep: 24000,
};
export function scalesWithArea(kind: ProjectKind) {
  return (
    terrainWork(kind) ||
    kind === "field" ||
    kind === "pasture" ||
    kind === "orchard"
  );
}
// Store work in person-milliseconds so changing crews never rounds a partial
// day down to the displayed whole percentage. A paused timer has no due date.
export type WorkTimer = {
  total: number;
  remaining: number;
  since: number;
  due?: number;
};
export const workDay = 86400000;
export function workBudget(
  rates: WorkRates,
  kind: Exclude<ProjectKind, "custom">,
  area: number,
) {
  return (rates[kind] * workDay * (scalesWithArea(kind) ? area : 100)) / 100;
}
export function crewSize(workers: number, allocations: ScoutUnit[]) {
  return workers + allocations.reduce((n, a) => n + a.men, 0);
}
export function remainingWork(t: WorkTimer, now: number) {
  if (t.due === undefined || now <= t.since) return t.remaining;
  if (now >= t.due) return 0;
  return Math.max(
    1,
    Math.round(t.remaining * ((t.due - now) / (t.due - t.since))),
  );
}
export function workDuration(remaining: number, people: number) {
  return Math.ceil(remaining / Math.max(1, people));
}
// The local viewer needs no project names, notes, personnel or survey results.
export type MapWork = Pick<
  Project,
  "cell" | "kind" | "progress" | "area" | "status"
>;
export const categories: Record<string, ProjectKind[]> = {
  "Land and farming": [
    "clear",
    "scrub",
    "timber",
    "field",
    "pasture",
    "orchard",
  ],
  Minerals: ["prospect", "mine"],
  Construction: [
    "house",
    "barn",
    "granary",
    "store",
    "stables",
    "well",
    "mill",
    "smith",
    "inn",
    "shrine",
    "tower",
    "barracks",
    "fort",
    "keep",
  ],
  "Special requests": ["custom"],
};
export const existingImprovements: ProjectKind[] = [
  "field",
  "pasture",
  "orchard",
  "timber",
  "mine",
  ...categories.Construction,
];
export const improvementName = (kind: ProjectKind) => {
  const name = catalog[kind].replace(
    /^(Build|Establish|Prepare|Plant|Dig) /,
    "",
  );
  return name[0].toUpperCase() + name.slice(1);
};
export const serviceLabel: Record<Service, string> = {
  mercenary: "Mercenaries",
  pledged: "Pledged · paid",
  exempt: "Pledged · no upkeep",
};
export const statusLabel: Record<Project["status"], string> = {
  active: "In progress",
  review: "Awaiting confirmation",
  requested: "Sent to DM",
  paused: "Paused",
  denied: "Denied",
  done: "Completed",
  cancelled: "Cancelled",
};
export function staffed(p: Project) {
  return p.status === "active";
}
export function terrainWork(kind: ProjectKind) {
  return kind === "clear" || kind === "scrub";
}
export function isBuilding(kind: ProjectKind) {
  return categories.Construction.includes(kind);
}
export function usesSpace(kind: ProjectKind) {
  return kind !== "prospect" && kind !== "custom";
}
// A change of ownership preserves the physical ground committed to work,
// without sharing the previous owner's instructions or crews.
export function parcelWork(board: LandBoard, cell: string): Footprint[] {
  return [...board.projects, ...(board.inherited ?? [])].filter(
    (p) => p.cell === cell,
  );
}
export function availableArea(
  kind: ProjectKind,
  terrain: Ground | undefined,
  work: Footprint[],
) {
  const reserved = work.filter(
    (p) => p.status !== "cancelled" && p.status !== "denied",
  );
  const total = (list: Footprint[]) => list.reduce((n, p) => n + p.area, 0);
  const woods = terrain === "Forest" || terrain === "Pine forest";
  const clearing = reserved.filter((p) => terrainWork(p.kind));
  if (terrainWork(kind) || kind === "timber")
    return (
      100 - total(clearing) - total(reserved.filter((p) => p.kind === "timber"))
    );
  const usable =
    woods || terrain === "Scrub"
      ? total(clearing.filter((p) => p.status === "done"))
      : 100;
  return (
    usable -
    // Buildings occupy a site within worked land. A full farm can still
    // support a structure, and a barn cannot reduce the field yield.
    total(
      reserved.filter(
        (p) =>
          !terrainWork(p.kind) &&
          p.kind !== "timber" &&
          isBuilding(kind) === isBuilding(p.kind),
      ),
    )
  );
}
export function restriction(
  kind: ProjectKind,
  terrain: Ground | undefined,
  work: Footprint[],
  farm: boolean,
  mappedField = false,
) {
  if (kind === "custom") return "";
  if (!terrain) return "Scout or obtain a terrain report first.";
  if (terrain === "Ocean" || terrain === "Pond") return "Requires dry land.";
  const woods = terrain === "Forest" || terrain === "Pine forest";
  if ((kind === "clear" || kind === "timber") && !woods)
    return "Requires woodland.";
  if (kind === "scrub" && terrain !== "Scrub") return "Requires scrub.";
  if (kind === "prospect") {
    const prior = work.filter(
      (p) => p.kind === "prospect" && p.status !== "cancelled",
    );
    if (prior.some((p) => p.vein)) return "Vein already located.";
    if (prior.some((p) => p.status !== "done"))
      return "A survey is already underway.";
    if (prior.length >= 3) return "All three surveys are complete.";
    return "";
  }
  if (kind === "mine") {
    if (!work.some((p) => p.kind === "prospect" && p.vein))
      return "Requires a known vein.";
    if (work.some((p) => p.kind === "mine" && p.status !== "cancelled"))
      return "Mine already planned or built.";
  }
  if (farm && !isBuilding(kind))
    return "Already assigned to a settlement’s farmland.";
  if (
    mappedField &&
    ["field", "pasture", "orchard", "timber", "clear", "scrub"].includes(kind)
  )
    return "Fields already occupy this subhex.";
  if (
    ["field", "pasture", "orchard"].includes(kind) &&
    !woods &&
    terrain !== "Scrub" &&
    terrain !== "Plain"
  )
    return "Requires suitable open ground.";
  if (terrain === "Marsh") return "Requires dry ground or a special request.";
  if (availableArea(kind, terrain, work) <= 0)
    return (woods || terrain === "Scrub") &&
      !terrainWork(kind) &&
      kind !== "timber"
      ? "Clear more ground first."
      : "No uncommitted land remains.";
  return "";
}
