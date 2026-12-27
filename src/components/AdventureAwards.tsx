import {
  adventureLoot,
  type AdventureConclusion,
} from "../../shared/adventure";
export function AdventureAwards({ summary }: { summary: AdventureConclusion }) {
  const { shares, xp } = summary;
  const each = Math.floor(xp / shares.length);
  const loot = adventureLoot({ ...summary, xp: 0 });
  return (
    <div className="adventure-awards">
      {xp > 0 && (
        <>
          <b>
            {xp.toLocaleString()} XP · {each.toLocaleString()} each
          </b>
          {xp % shares.length > 0 && (
            <p>{xp % shares.length} XP left over after dividing equally.</p>
          )}
          {shares.map((row) => (
            <div key={row.characterId}>
              {row.name} · +{row.xp.toLocaleString()} XP
              {row.xp < each ? " (limited by class or training rules)" : ""}
            </div>
          ))}
        </>
      )}
      {loot && (
        <>
          <p>
            <b>Party treasure</b>
          </p>
          <p>{loot}</p>
          <small>
            Players divide treasure in chat and update their own sheets.
          </small>
        </>
      )}
      {!loot && !xp && <p>No awards</p>}
    </div>
  );
}
