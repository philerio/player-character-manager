import { sellsEquipment, validStock } from "./provisioner";
import { templeSpells, type Cure } from "./temple";
export const cultures = ["Lowland", "Northern"] as const;
export const scenes = ["Village", "Town", "City", "Keep", "Castle"] as const;
export const services = [
  "Provisioner",
  "Tavern",
  "Inn",
  "Stable",
  "Smithy",
  "Armorer",
  "Weaponsmith",
  "Recruitment",
  "Training",
  "Magical services",
  "Temple",
  "Market",
  "Harbor",
  "Guildhall",
  "Moneychanger",
  "Library",
  "Noble residence",
  "Healer",
  "Sage",
  "Black market",
  "Thieves’ guild",
  "Other service",
] as const;
export const underworld = (type: string) =>
  type === "Black market" || type === "Thieves’ guild";
export const extras = ["Person", "Rumor", "Landmark"] as const;
const types = [...services, ...extras];
export type Service = (typeof services)[number];
export const profileLimits = {
  name: 160,
  age: 48,
  tendencies: 1000,
  description: 1000,
};
export type Proprietor = Partial<Record<keyof typeof profileLimits, string>>;
export type Listing = {
  profile?: Proprietor;
  id: string;
  type: (typeof types)[number];
  name?: string;
  description?: string;
  closed?: boolean;
  // Absent inherits the PHB selection. An explicit empty list means sold out.
  stock?: string[];
  // An omitted list offers Cure Light Wounds. An empty list means chat only for healing.
  cures?: Cure[];
  npcId?: string;
  npcName?: string;
  thiefOnly?: boolean;
  // Undefined is available to all visitors. An empty list is DM only.
  characters?: string[];
};
export type Picture = { data: string; safe: boolean };
export type Panorama = {
  open: boolean;
  culture: (typeof cultures)[number];
  scene?: (typeof scenes)[number];
  image?: Picture;
  map?: Picture;
  entries: Listing[];
};
export type Door = {
  key: string;
  name: string;
  kind?: string;
  scene?: Panorama["scene"];
  culture?: Panorama["culture"];
  cellKey?: string;
};
export function serviceLabel(type: Listing["type"]) {
  switch (type) {
    case "Smithy":
      return "Blacksmith";
    case "Harbor":
      return "Docks";
    case "Stable":
      return "Stables";
    default:
      return type;
  }
}
export function listingName(
  entries: Visit["entries"],
  entry: Visit["entries"][number],
) {
  const label = entry.name ?? serviceLabel(entry.type);
  const same = entries.filter(
    (e) => e.name === entry.name && e.type === entry.type,
  );
  return same.length > 1
    ? label + " " + (1 + same.findIndex((e) => e.id === entry.id))
    : label;
}
export type Visit = Door & {
  kind: string;
  culture: Panorama["culture"];
  scene: (typeof scenes)[number];
  image?: string;
  map?: string;
  entries: (Pick<Listing, "id" | "type" | "name" | "description" | "closed"> & {
    npc?: string;
    automatic?: boolean;
  })[];
};
export function trainerName(place: Visit, entry: Visit["entries"][number]) {
  const label = listingName(place.entries, entry);
  return [place.name, label, entry.npc !== label && entry.npc]
    .filter(Boolean)
    .join(" · ");
}
export { presets } from "./servicePresets";
export function serviceSize(kind: string, scene: Panorama["scene"]) {
  if (kind === "Shire") return "Hamlet";
  if (kind === "Dwelling" || kind === "Thorp" || kind === "Hamlet") return kind;
  return kind === "Settlement" && scene ? scene : sceneFor(kind);
}
export const subsistence = (kind: string) =>
  kind === "Thorp" || kind === "Dwelling";
// Existing temples and guilds still handle conversations in a tiny settlement.
// Their new equipment counters follow the same subsistence rule as other shops.
export function availableService(kind: string, type: string) {
  return (
    !subsistence(kind) ||
    !sellsEquipment(type) ||
    type === "Temple" ||
    type === "Thieves’ guild"
  );
}
export function sceneFor(kind: string) {
  if (kind === "Keep" || kind === "Castle") return kind;
  if (kind === "Fort" || kind === "Tower") return "Keep";
  return kind === "City"
    ? "City"
    : kind === "Town" || kind === "Settlement"
      ? "Town"
      : "Village";
}
export function emptyPanorama(): Panorama {
  return { open: false, culture: "Lowland", entries: [] };
}
export function guestView(
  door: Door,
  kind: string,
  p: Panorama,
  pc: string,
  thief = false,
): Visit {
  const manual = subsistence(kind);
  const entries: Listing[] = [...p.entries];
  if (manual) {
    let id = "@locals";
    while (entries.some((e) => e.id === id)) id += "-";
    entries.unshift({
      id,
      type: "Other service",
      name: "Ask the locals",
      description:
        "This community lives on what it produces. Ask the DM about any help or supplies.",
    });
  }
  const visible: Visit = {
    ...door,
    kind,
    culture: p.culture,
    scene: p.scene ?? sceneFor(kind),
    ...(p.image?.safe ? { image: p.image.data } : {}),
    ...(p.map?.safe ? { map: p.map.data } : {}),
    entries: entries
      .filter(
        (e) =>
          availableService(kind, e.type) &&
          (thief || (!e.thiefOnly && !underworld(e.type))) &&
          (!e.characters || e.characters.includes(pc)),
      )
      .map(({ id, type, name, description, closed, profile }) => ({
        id,
        type,
        name,
        description,
        closed,
        // Publish only the name entered for visitors. A linked NPC can have a secret identity.
        ...(profile?.name ? { npc: profile.name } : {}),
      })),
  };
  // Hidden and closed counters override the default too.
  if (
    (kind === "Town" || kind === "City") &&
    !entries.some((e) => e.type === "Moneychanger")
  ) {
    let id = "@moneychanger";
    while (entries.some((e) => e.id === id)) id += "-";
    visible.entries.push({ id, type: "Moneychanger", automatic: true });
  }
  return visible;
}
const object = (v: unknown, keys: string[]) =>
  !!v &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  Object.keys(v).every((k) => keys.includes(k));
const text = (v: unknown, n: number) =>
  typeof v === "string" && !!v.trim() && v.length <= n && !v.includes("\0");
function pictureValid(pic: Picture) {
  if (
    !object(pic, ["safe", "data"]) ||
    typeof pic.safe !== "boolean" ||
    typeof pic.data !== "string" ||
    pic.data.length > 560000 ||
    !/^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/.test(pic.data)
  )
    return false;
  try {
    const bytes = atob(pic.data.split(",")[1]);
    if (
      bytes.slice(0, 4) !== "RIFF" ||
      bytes.slice(8, 15) !== "WEBPVP8" ||
      bytes.length < 30
    )
      return false;
    const view = new DataView(
      Uint8Array.from(bytes.slice(0, 30), (c) => c.charCodeAt(0)).buffer,
    );
    return view.getUint32(4, true) + 8 === bytes.length;
  } catch {
    return false;
  }
}
export function panoramaProblem(p: Panorama) {
  if (
    !object(p, ["culture", "scene", "entries", "image", "open", "map"]) ||
    typeof p.open !== "boolean" ||
    !cultures.includes(p.culture) ||
    (p.scene !== undefined && !scenes.includes(p.scene))
  )
    return "Choose a settlement appearance and visibility.";
  if (!Array.isArray(p.entries) || p.entries.length > 80)
    return "Use up to 80 settlement entries.";
  const ids = new Set<string>();
  for (const e of p.entries) {
    if (
      !object(e, [
        "id",
        "type",
        "name",
        "description",
        "characters",
        "closed",
        "stock",
        "cures",
        "npcId",
        "npcName",
        "profile",
        "thiefOnly",
      ]) ||
      !text(e.id, 80) ||
      ids.has(e.id) ||
      !types.includes(e.type) ||
      (e.thiefOnly !== undefined && typeof e.thiefOnly !== "boolean")
    )
      return "Check the settlement entries for unknown types or duplicate IDs.";
    if (
      e.stock !== undefined &&
      (!sellsEquipment(e.type) || !validStock(e.stock))
    )
      return "Choose priced catalogue items for a shop without duplicates.";
    if (
      e.cures !== undefined &&
      (e.type !== "Temple" ||
        !Array.isArray(e.cures) ||
        templeSpells(e.cures).length !== e.cures.length)
    )
      return "Choose each available healing spell once, at a temple.";
    if (
      e.profile !== undefined &&
      (["Rumor", "Landmark"].includes(e.type) ||
        !object(e.profile, Object.keys(profileLimits)) ||
        Object.entries(e.profile).some(
          ([key, value]) =>
            !text(value, profileLimits[key as keyof Proprietor]),
        ))
    )
      return "Check the private profile fields.";
    if (e.npcName !== undefined && (!e.npcId || !text(e.npcName, 160)))
      return "Check the linked NPC.";
    ids.add(e.id);
    if (
      (e.name !== undefined && !text(e.name, 100)) ||
      (e.description !== undefined && !text(e.description, 500)) ||
      (e.npcId !== undefined && !text(e.npcId, 160))
    )
      return "Use a name up to 100 characters and a description up to 500.";
    if (
      e.type === "Rumor"
        ? !e.description
        : !e.name && ["Other service", "Person", "Landmark"].includes(e.type)
    )
      return e.type === "Rumor"
        ? "Enter the rumor."
        : "Name the " + e.type.toLowerCase() + ".";
    if (
      e.closed !== undefined &&
      (typeof e.closed !== "boolean" || !services.some((s) => s === e.type))
    )
      return "Only services have opening status.";
    if (
      e.characters !== undefined &&
      (!Array.isArray(e.characters) ||
        e.characters.length > 250 ||
        e.characters.some((id) => !text(id, 120)) ||
        new Set(e.characters).size !== e.characters.length)
    )
      return "Check the selected characters.";
  }
  if ([p.image, p.map].some((pic) => pic !== undefined && !pictureValid(pic!)))
    return "Choose a supported settlement image.";
  if (new TextEncoder().encode(JSON.stringify(p)).length > 800000)
    return "Use smaller settlement images or shorten descriptions.";
}
