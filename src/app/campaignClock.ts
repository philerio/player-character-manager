import { campaignZone } from "../../shared/worldClock";
// Display only. The Worker checks deadlines independently on each job.
let anchor: { epoch: number; elapsed: number } | undefined;
let zone: string = campaignZone;

export function observeCampaignTime(stamp: string | null, timeZone?: unknown) {
  if (!stamp) return;
  const epoch = Date.parse(stamp);
  if (!Number.isFinite(epoch)) return;
  if (typeof timeZone === "string" && timeZone !== zone) {
    try {
      zone = new Intl.DateTimeFormat("en-US", { timeZone }).resolvedOptions()
        .timeZone;
    } catch {
      // Older backends can omit the zone. Keep the last usable calendar.
    }
  }
  if (anchor && epoch < anchor.epoch) return;
  anchor = { epoch, elapsed: performance.now() };
}

export function campaignNow() {
  return anchor
    ? anchor.epoch + performance.now() - anchor.elapsed
    : Date.now();
}

export function campaignDate() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(campaignNow());
  const part = (name: string) => parts.find((p) => p.type === name)!.value;
  return [part("year"), part("month"), part("day")].join("-");
}
