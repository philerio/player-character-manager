import assert from "node:assert/strict";

// The provisioner fixture has already packed 95 coin weight. Fill all
// but one more slot and let two different authorized accounts race.
export async function cargoRace(app, dm, owner, wagon, target) {
  const guest = {
    sessionToken: await app.login("other"),
    characterId: "other-character",
  };
  const board = (who) => app.call("world.transport", who);
  const command = async (who, operation, extra) => ({
    ...who,
    operation,
    wagon,
    stamp: (await board(who)).stamp,
    commandId: crypto.randomUUID(),
    ...extra,
  });
  const change = (input, expected = 200) =>
    app.call("world.transport.change", input, false, expected);
  await app.call("sheet.update", {
    ...guest,
    expectedRevision: 1,
    commandId: "guest-ready",
    section: "basics",
    changes: {
      strength: 16,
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
    characterId: guest.characterId,
    operation: "place",
    target,
    expectedVersion: 0,
    commandId: "guest-place",
  });
  const { accountId, version } = await app.call("finance.open", {
    ...guest,
    collect: false,
  });
  await app.call("finance.post", {
    ...guest,
    accountId,
    version,
    commandId: "silver",
    label: "Silver",
    coin: "sp",
    amount: 1,
    kind: "income",
  });
  await change(await command(owner, "grant", { name: "Test other" }));
  const item = async (kind, weight, location) => {
    const prev = await app.call("gear.read", owner);
    const next = await app.call("gear.change", {
      ...owner,
      commandId: crypto.randomUUID(),
      expectedRevision: prev.revision,
      change: {
        kind: "add",
        item: {
          kind,
          name: "Ballast " + kind,
          weight,
          quantity: 1,
          location,
          bulk: 0,
          magic: 0,
          notes: "",
        },
      },
    });
    return next.items.at(-1).id;
  };
  const pack = await item("Container", 20, "carried"),
    stone = await item("Gear", 14884, pack);
  const loading = await command(owner, "load", { item: pack, quantity: 1 });
  assert.equal((await change(loading)).used, 14999);
  assert.equal(
    (await change({ ...loading, sessionToken: await app.login("player") }))
      .used,
    14999,
  );
  const coins = (gp, sp) => ({ coins: { gp, sp, cp: 0, pp: 0 } });
  const funds = (await board(owner)).balance;
  const commands = [
    await command(owner, "load", coins(1, 0)),
    await command(guest, "load", coins(0, 1)),
  ];
  const results = await Promise.all(commands.map((c) => change(c, [200, 409])));
  assert.equal(results.filter((r) => r.ok).length, 1);
  const winner = results.findIndex((r) => r.ok);
  const { used } = await change(commands[winner]);
  assert.equal(used, 15000);
  assert.equal((await board(guest)).wagons[0].used, 15000);
  assert.equal(
    (await board(owner)).balance.gp,
    funds.gp - Number(winner === 0),
  );
  assert.equal((await board(guest)).balance.sp, Number(winner === 0));
  await change(
    await command(winner ? guest : owner, "unload", {
      coins: commands[winner].coins,
    }),
  );
  await change(await command(guest, "unload", { item: pack, quantity: 1 }));
  const inventory = (await app.call("gear.read", guest)).items;
  assert.equal(inventory.filter((x) => x.id === pack).length, 1);
  assert.equal(inventory.find((x) => x.id === stone).location, pack);
  assert(
    !(await app.call("gear.read", owner)).items.some(
      (x) => x.id === pack || x.id === stone,
    ),
  );
  const revoked = await command(guest, "unload", coins(1, 0));
  const [grant] = (await board(owner)).wagons[0].grants;
  await change(await command(owner, "revoke", { token: grant.token }));
  await change(revoked, [403, 409]);
  assert.equal((await board(guest)).wagons.length, 0);
  assert.equal((await board(guest)).balance.sp, 1);
  assert.deepEqual((await board(owner)).balance, funds);
  assert.equal((await board(owner)).wagons[0].used, 95);
  console.log(
    "PASS 09.16 concurrent final coin, replay, nested cargo, per-denomination balances and revoked access",
  );
}
