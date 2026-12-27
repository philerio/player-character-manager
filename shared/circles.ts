// One fare per passage, shared in whole gold pieces.
export const circleLimit = 12;
export function circleFare(count: number) {
  if (!Number.isInteger(count) || count < 1 || count > circleLimit)
    throw new RangeError("Choose 1–12 travelers.");
  return count <= 6 ? 1000 : 2000;
}
export type CircleSite = {
  siteId: string;
  hexId: string;
  code: string;
  name: string;
};
export type CircleShare = { token: string; gp: number };
export type CircleVisit = { characterId: string; visit: number };
export type CirclePlan = { destination: string; shares: CircleShare[] };
export type CircleBoard = {
  characterId: string;
  origin: CircleSite;
  destinations: CircleSite[];
  self: string;
  leader: string;
  availableGp: number;
  stamp: string;
  riders: { token: string; name: string; here: boolean }[];
  proposal?: CirclePlan & { approved: string[] };
};
export type CircleOrder = CircleVisit & {
  commandId: string;
  stamp: string;
  operation: "propose" | "approve" | "decline" | "cancel" | "depart";
  plan?: CirclePlan;
};
export type CircleResult = {
  characterId: string;
  arrival?: CircleSite;
  count?: number;
};
