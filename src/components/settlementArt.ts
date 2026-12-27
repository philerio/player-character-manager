import { coastal } from "../../shared/waterChart";

const art = import.meta.glob("../assets/world/settlements/*.webp", {
  eager: true,
  import: "default",
}) as Record<string, string>;
export function panoramaURL(culture: string, scene: string, hexId?: string) {
  if (hexId && ["Town", "City"].includes(scene) && coastal(hexId))
    culture = "coastal";
  return art[
    "../assets/world/settlements/" +
      culture.toLowerCase() +
      "-" +
      scene.toLowerCase() +
      ".webp"
  ];
}
