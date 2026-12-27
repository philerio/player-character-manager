import { build } from "vite";

// Use the same route, departure and scheduler as the app. Only the disposable
// test binding gets a caller-controlled clock and encounter roll.
export async function prepareTrip(app) {
  const dm = await app.login("dm"),
    sessionToken = await app.login("player"),
    characterId = "player-character";
  await app.call("sheet.update", {
    sessionToken,
    characterId,
    section: "basics",
    expectedRevision: 1,
    commandId: "ready",
    changes: {
      strength: 18,
      intelligence: 14,
      wisdom: 12,
      dexterity: 16,
      constitution: 15,
      charisma: 11,
      currentHp: 8,
      maximumHp: 8,
      armorClass: 0,
      race: "Human",
      alignment: "Neutral",
    },
  });
  await app.call("world.move", {
    sessionToken: dm,
    characterId,
    expectedVersion: 0,
    target: { hexId: "damocles/M4" },
    operation: "place",
    commandId: "place",
  });
  await app.call("finance.read", { sessionToken, characterId });
  const query = {
    sessionToken,
    characterId,
    expectedVersion: 1,
    target: { hexId: "damocles/G4" },
    via: [],
  };
  return { dm, sessionToken, characterId, query };
}

export async function travelWorker() {
  const { output } = await build({
    configFile: false,
    logLevel: "silent",
    build: { ssr: "worker/walks.ts", write: false, minify: false },
  });
  const { advanceWalks } = await import(
    "data:text/javascript;base64," +
      Buffer.from(output.find((o) => o.isEntry).code).toString("base64")
  );
  return advanceWalks;
}
