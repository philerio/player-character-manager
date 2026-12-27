import type { Service, scenes, Panorama } from "./settlement";
const village: Service[] = ["Provisioner", "Inn", "Tavern", "Smithy", "Stable"];
const town: Service[] = [
  ...village,
  "Armorer",
  "Weaponsmith",
  "Recruitment",
  "Training",
  "Temple",
  "Moneychanger",
  "Guildhall",
];
export const presets: Record<
  (typeof scenes)[number] | "Hamlet" | "Dwelling" | "Thorp",
  Service[]
> = {
  Dwelling: [],
  Thorp: [],
  Hamlet: ["Provisioner"],
  Village: village,
  Town: town,
  City: [...town, "Magical services", "Library", "Noble residence"],
  Keep: ["Stable", "Smithy", "Noble residence"],
  Castle: ["Provisioner", "Stable", "Smithy", "Temple", "Noble residence"],
};
export function presetPanorama(kind: "Town" | "City" | "Keep"): Panorama {
  return {
    open: true,
    culture: "Lowland",
    scene: kind,
    entries: presets[kind].map((type) => ({
      id: "default-" + type.toLowerCase().replaceAll(" ", "-"),
      type,
    })),
  };
}
