import { afterEach, expect, it, vi } from "vitest";
import { campaignDay, campaignZone, nextCivilDay } from "../shared/worldClock";
import { campaignDate, nextCampaignDate } from "../src/app/campaignClock";

afterEach(() => {
  vi.useRealTimers();
});

it("keeps the Eastern evening on the campaign day after UTC has rolled forward", () => {
  // 8:30 PM Eastern on 29 Dec 2026 is 01:30 UTC on 30 Dec.
  const evening = new Date("2026-12-30T01:30:00.000Z");
  expect(evening.toISOString().slice(0, 10)).toBe("2026-12-30");
  expect(campaignDay(evening)).toBe("2026-12-29");
  expect(campaignDay(evening, campaignZone)).toBe("2026-12-29");
  expect(nextCivilDay("2026-12-29")).toBe("2026-12-30");
});

it("uses the campaign day across the spring daylight-saving change", () => {
  // 8:30 PM Eastern on 8 Mar 2026 is already 9 Mar in UTC, after the clocks
  // sprang forward that morning.
  const evening = new Date("2026-03-09T00:30:00.000Z");
  expect(evening.toISOString().slice(0, 10)).toBe("2026-03-09");
  expect(campaignDay(evening)).toBe("2026-03-08");
  // 3:30 AM Eastern on the spring-forward morning is still 8 Mar.
  expect(campaignDay(new Date("2026-03-08T07:30:00.000Z"))).toBe("2026-03-08");
});

it("uses the campaign day across the autumn daylight-saving change", () => {
  // 8:30 PM Eastern on 1 Nov 2026 is 01:30 UTC on 2 Nov, after clocks fell back.
  const evening = new Date("2026-11-02T01:30:00.000Z");
  expect(evening.toISOString().slice(0, 10)).toBe("2026-11-02");
  expect(campaignDay(evening)).toBe("2026-11-01");
});

it("reports the campaign date and tomorrow from the shared clock", () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-30T01:30:00.000Z"));
  expect(campaignDate()).toBe("2026-12-29");
  expect(nextCampaignDate()).toBe("2026-12-30");
});
