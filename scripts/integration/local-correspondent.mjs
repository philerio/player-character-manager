// Synthetic fixture for tests of immediate NPC conversations. Give both
// correspondents a real shared address and use the normal delivery path.
export async function localCorrespondent(
  app,
  sessionToken,
  {
    npcId,
    name = "The Keeper",
    title = "",
    characterId = "player-character",
    free = false,
  } = {},
) {
  const here = await app.db
    .prepare("SELECT hex_id FROM geo_presence WHERE character_id=?")
    .bind(characterId)
    .first();
  if (!here)
    await app.call("world.move", {
      sessionToken,
      characterId,
      expectedVersion: 0,
      operation: "place",
      target: { hexId: "damocles/I5" },
      commandId: crypto.randomUUID(),
    });
  const id =
    npcId ??
    (
      await app.call("mail.npc", {
        sessionToken,
        commandId: crypto.randomUUID(),
        name,
        title,
      })
    ).npcId;
  await app.call("mail.address", {
    sessionToken,
    npcId: id,
    code: (here?.hex_id ?? "damocles/I5").split("/")[1],
    expectedVersion: 0,
  });
  if (free)
    await app.call("mail.rates", {
      sessionToken,
      expectedVersion: 1,
      foot: 0,
      mounted: 5,
    });
  return { voice: "npc", npcId: id };
}
