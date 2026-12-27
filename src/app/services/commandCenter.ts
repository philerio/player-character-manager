import { validAvailability } from "../../../shared/availability";
import type { SheetCharacter, SheetPlayer } from "../../../shared/campaign";

// Keep the authenticated actor distinct from each PC. There is deliberately
// no running-character, wallet or message lookup in this projection.
export type CommandTarget = {
  actorId: string;
  characterId: string;
  ownerId: string;
  owner: string;
  name: string;
  profession: string;
  requests: number | null;
  deadline?: { kind: "training" | "adventure"; at: number };
};

export function commandRoster(
  actor: SheetPlayer | null,
  players: SheetPlayer[],
  characters: SheetCharacter[],
) {
  if (actor?.role !== "dm" || !actor.active) return [];
  const owners = new Map(
    players.map((p) => [p.playerId, p.displayName || p.playerId]),
  );
  return characters
    .map((c): CommandTarget => {
      const status = validAvailability(c.availability) ? c.availability : null;
      const course = status?.commitment;
      return {
        actorId: actor.playerId,
        characterId: c.characterId,
        ownerId: c.playerId,
        owner: owners.get(c.playerId) || c.playerId,
        name: c.name,
        profession: [c.class, c.classLevels?.join(" / ") || c.level]
          .filter(Boolean)
          .join(" "),
        requests: status ? (status.trainingRequests ?? 0) : null,
        ...(course?.dueAt
          ? { deadline: { kind: course.kind, at: Date.parse(course.dueAt) } }
          : {}),
      };
    })
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name) ||
        a.owner.localeCompare(b.owner) ||
        a.characterId.localeCompare(b.characterId),
    );
}

export function findCharacters(rows: CommandTarget[], query: string) {
  const term = query.trim().toLowerCase();
  return !term
    ? rows
    : rows.filter((r) =>
        [r.name, r.owner, r.profession, r.characterId].some((s) =>
          s.toLowerCase().includes(term),
        ),
      );
}

export function rosterSummary(rows: CommandTarget[]) {
  return {
    training: rows.filter((x) => x.requests),
    unknown: rows.filter((x) => x.requests === null).length,
    deadlines: rows
      .filter((x) => x.deadline)
      .sort((a, b) => a.deadline!.at - b.deadline!.at),
  };
}
