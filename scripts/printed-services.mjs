// Initialize ordinary public establishments only on unused printed sites.
// A real directory revision keeps chat, lodging and stabling tied to a place.
import { capitalKind } from "../shared/capitals.ts";
import { presetPanorama } from "../shared/servicePresets.ts";

export function printedDetails(site) {
  const size = capitalKind(site.hexId.split("/").at(-1));
  const kind = size === "Keep" || size === "Town" ? size : "City";
  return {
    name: site.name,
    hexId: site.hexId,
    kind,
    panorama: presetPanorama(kind),
  };
}
export async function initializePrintedServices(call) {
  const sites = [];
  for (let offset = 0; ;) {
    const page = await call("world.sites", { offset });
    sites.push(
      ...page.sites.filter(
        (s) =>
          s.caption && !s.version && !s.cellKey && s.id.startsWith("printed/"),
      ),
    );
    if (!page.more || !page.sites.length) break;
    offset += page.sites.length;
  }
  for (const site of sites) {
    await call("world.site.save", {
      siteId: site.id,
      expectedVersion: 0,
      commandId: "public-services-" + site.id,
      details: printedDetails(site),
    });
  }
  return sites.length;
}
