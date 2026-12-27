import type { PopulationGroup } from "../../shared/population";

// These are private source figures. Only the DM's editor and census review
// receive them, never the player's map or scouting descriptions.
export function PopulationGroups({ groups }: { groups: PopulationGroup[] }) {
  return (
    <ul>
      {groups.map((g, i) => (
        <li key={i}>
          <strong>{[g.siteName, g.group].filter(Boolean).join(" · ")}</strong>
          {" · "}
          {g.kind} {g.count.toLocaleString()}
          {g.reaction && " · " + g.reaction}
        </li>
      ))}
    </ul>
  );
}
