// A map or DM-managed location can have fields and settlements without
// running a player economy. Keep this predicate independent of monthly accounting.
export const playerOwnedSQL = `EXISTS (
 SELECT 1 FROM characters pc JOIN players controller ON controller.id=pc.player_id
 WHERE pc.id=t.character_id AND pc.active=1 AND controller.active=1 AND controller.role='player'
)`;
