// Private DM aids. Nothing in this module resolves a mission or changes a roster.
export type LoyaltyProfile = {
  version: number;
  base: number;
  note: string;
  since: string;
};
export type LoyaltyKind = "individual" | "mercenary" | "pledged" | "clerical";
export type LoyaltyContext = {
  characterId: string;
  retainerId: string;
  name: string;
  character: string;
  kind: LoyaltyKind;
  hired?: string;
  today: string;
  charisma?: number;
  charismaAdjustment?: number;
};
export type LoyaltyRecord = LoyaltyContext & {
  profile: LoyaltyProfile;
  reference: ReturnType<typeof assessLoyalty>;
};
export const serviceNames = {
  individual: "Individual",
  mercenary: "Mercenary force",
  pledged: "Pledged force",
  clerical: "Clerical force",
};
const serviceBonus = { individual: 0, mercenary: 0, pledged: 10, clerical: 20 };
export const defaultLoyalty = { version: 0, base: 50, note: "", since: "" };

// Eastern civil dates. Treat an anniversary at the end of a shorter
// month as its last day, including February 29 in a non-leap year.
function anniversary(date: string, months: number) {
  const [y, m, d] = date.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + months, 0)).getUTCDate();
  return new Date(Date.UTC(y, m + months - 1, Math.min(last, d)))
    .toISOString()
    .slice(0, 10);
}
export function assessLoyalty(
  context: LoyaltyContext,
  profile: Pick<LoyaltyProfile, "base" | "since">,
  situation = 0,
) {
  const { kind, today, hired, charismaAdjustment } = context;
  const start = profile.since || hired;
  const tenure =
    !start || start > today
      ? undefined
      : today < anniversary(start, 1)
        ? -5
        : today < anniversary(start, 12)
          ? 0
          : today <= anniversary(start, 60)
            ? 10
            : 25;
  const service = serviceBonus[kind];
  const total =
    profile.base +
    (charismaAdjustment ?? 0) +
    (tenure ?? 0) +
    service +
    situation;
  return {
    base: profile.base,
    service,
    tenure,
    situation,
    total,
    target: Math.min(100, Math.max(0, total)),
  };
}

// A roll stays in the open DM panel. It never posts to chat or campaign history.
export function rollCheck(
  target: number,
  draw = () => Math.floor(Math.random() * 100) + 1,
) {
  const roll = draw();
  return {
    roll,
    target,
    passed: roll <= target,
    margin: Math.abs(roll - target),
  };
}
