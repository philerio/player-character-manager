// Persisted bit values. Keep these stable when adding new campaign events.
export const alertBits = {
  letters: 1,
  decisions: 2,
  announcements: 4,
  money: 8,
  training: 16,
  character: 32,
  scouting: 64,
  territory: 128,
} as const;
export type AlertTopic = keyof typeof alertBits;
export const alertTopics = Object.keys(alertBits) as AlertTopic[];
export function validTopics(value: unknown): value is AlertTopic[] {
  return (
    Array.isArray(value) &&
    value.length <= alertTopics.length &&
    value.every((t) => alertTopics.includes(t)) &&
    new Set(value).size === value.length
  );
}
export type AlertOptions = { banners: boolean; topics: AlertTopic[] };
export type MailPreferences = AlertOptions & {
  version: number;
  cursor: number;
};
export type SavePreferences = AlertOptions & { expectedVersion: number };
export type AlertSignal = {
  cursor: number;
  eligible: boolean;
  banner: boolean;
};
