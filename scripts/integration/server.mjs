import assert from "node:assert/strict";

// Use the same client mutation ID across players and across retries.
// Each authorized player must still get exactly one entry in their own journal.
export async function groupSaves(app) {
  const roster = [
    ["player", "player-character"],
    ["other", "other-character"],
    ...Array.from({ length: 98 }, (_, i) => [
      "user-" + (i + 1),
      "world-" + (i + 1),
    ]),
  ];
  const sessions = [];
  for (let i = 0; i < roster.length; i += 5) {
    sessions.push(
      ...(await Promise.all(
        roster.slice(i, i + 5).map(async ([role, characterId]) => ({
          sessionToken: await app.login(role),
          characterId,
          clientMutationId: "campaign-turn",
          title: "Council vote",
          notes: "Vote from " + role,
        })),
      )),
    );
  }
  const save = async (input) =>
    (await app.call("journal.create", input)).entry.entryId;
  const ids = new Set();
  for (let i = 0; i < sessions.length; i += 20) {
    const group = sessions.slice(i, i + 20);
    const entries = await Promise.all(group.map(save));
    assert.deepEqual(await Promise.all(group.map(save)), entries);
    await Promise.all(
      group.map(async (input, index) => {
        const { sessionToken, characterId } = input;
        const { journal } = await app.call(
          "journal-status",
          { sessionToken, characterId },
          true,
        );
        const votes = journal.filter((e) => e.title === input.title);
        assert.equal(votes.length, 1);
        assert.equal(votes[0].entryId, entries[index]);
        assert.equal(votes[0].notes, input.notes);
        assert(journal.every((e) => e.characterId === characterId));
        ids.add(votes[0].entryId);
      }),
    );
  }
  assert.equal(ids.size, 100);
  console.log(
    "PASS 100 player journals in groups of 20, retries and isolated readback",
  );
  return sessions.map(({ sessionToken, characterId }) => ({
    sessionToken,
    characterId,
  }));
}

const coins = (gp) => ({ pp: 0, gp, sp: 0, cp: 0 });
export async function finances(app) {
  const payer = {
    sessionToken: await app.login("player"),
    characterId: "second",
  };
  const recipient = {
    sessionToken: await app.login("other"),
    characterId: "other-character",
  };
  const open = (identity) =>
    app.call("finance.open", { ...identity, collect: true });
  const { accountId, version } = await open(payer);
  const receiver = await open(recipient);
  const book = await app.call("finance.post", {
    ...payer,
    accountId,
    version,
    commandId: "fund",
    label: "Supplies",
    kind: "income",
    coin: "gp",
    amount: 30,
  });
  const send = {
    ...payer,
    accountId,
    version: book.version,
    sourceId: accountId,
    sourceRevision: book.accounts.find((a) => a.id === accountId).revision,
    destinationId: receiver.accountId,
    destinationName: "Test other",
    coins: coins(20),
    note: "Courier",
  };
  const attempts = ["pay-first", "pay-second"].map((commandId) => ({
    ...send,
    commandId,
  }));
  const results = await Promise.all(
    attempts.map((input) =>
      app.call("finance.transfer", input, false, [200, 409]),
    ),
  );
  const winner = results.findIndex((r) => r.ok);
  assert.equal(results.filter((r) => r.ok).length, 1);
  await app.restart();
  const receipt = await app.call("finance.transfer", attempts[winner]);
  assert(receipt.transferId);
  assert.equal(receipt.transferId, results[winner].transferId);
  const debit = await open(payer),
    credit = await open(recipient);
  assert.equal(debit.balance.gp, 10);
  assert.equal(credit.balance.gp, 20);
  const invoice = await app.call("finance.obligation", {
    ...recipient,
    accountId: receiver.accountId,
    version: credit.version,
    commandId: "invoice",
    kind: "request",
    description: "Stable",
    debtorId: accountId,
    debtorName: "Zelda",
    coins: coins(4),
  });
  const request = {
    ...payer,
    accountId,
    version: debit.version,
    obligationId: invoice.obligationId,
    revision: 1,
    commandId: "pay-invoice",
    kind: "pay",
    sourceId: accountId,
    sourceRevision: debit.accounts.find((a) => a.id === accountId).revision,
    party: "Test other",
    coins: coins(4),
  };
  await app.call("finance.obligation", { ...request, revision: 0 }, false, 403);
  await app.call("finance.obligation", {
    ...payer,
    accountId,
    version: debit.version,
    obligationId: invoice.obligationId,
    kind: "approve",
    revision: 0,
    commandId: "approve-invoice",
  });
  await app.call("finance.obligation", request);
  await app.call("finance.obligation", request);
  assert.equal((await open(payer)).balance.gp, 6);
  assert.equal((await open(recipient)).balance.gp, 24);
  const database = await app.db
    .prepare(
      "SELECT sum(gp) total,sum(entries) entries FROM account_totals WHERE account_id IN (?,?)",
    )
    .bind(accountId, receiver.accountId)
    .first();
  assert.deepEqual(database, { total: 30, entries: 5 });
  console.log(
    "PASS competing transfers, restart, receipt replay, exact settlement and conservation",
  );
}

export async function jobs(app) {
  const player = {
    sessionToken: await app.login("player"),
    characterId: "player-character",
  };
  const dm = { sessionToken: await app.login("dm") };
  const { retainer } = await app.call("retainer.create", {
    ...player,
    type: "force",
    role: "Footman, light",
    name: "Travellers",
    amount: 30,
    costCoin: "gp",
    wageFrequency: "monthly",
    hiringDate: "2026-10-01",
    roster: [{ soldierType: "Footman, light", men: 30 }],
    commandId: "hire",
  });
  const command = {
    ...player,
    territoryId: "territory",
    hexNumber: "2",
    mapX: 41,
    mapY: 40,
    commandId: "scout",
    clientMissionId: "remote-order",
    allocations: [
      {
        retainerId: retainer.retainerId,
        soldierType: "Footman, light",
        men: 10,
      },
    ],
  };
  const { mission } = await app.call("scouting.start", command);
  assert(!("completesAt" in mission));
  assert.equal(
    (await app.call("scouting.start", command)).mission.missionId,
    mission.missionId,
  );
  const status = () => app.call("backend.status", dm, true);
  const before = await status();
  assert(before.schema.ready);
  assert.equal(before.activeCharacters, 500);
  const dates = async () =>
    (await app.call("dates.list", { ...dm, filter: "missions" })).items.filter(
      (i) => i.key === "scouting:" + mission.missionId,
    );
  const initial = await dates();
  assert.equal(initial.length, 1);
  const saved = async () =>
    JSON.parse(
      (
        await app.db
          .prepare("SELECT data FROM records WHERE kind='scouting' AND id=?")
          .bind(mission.missionId)
          .first()
      ).data,
    );
  assert.equal((await saved()).status, "active");
  assert.equal(initial[0].at, Date.parse((await saved()).completesAt));
  // Model missed time with an overdue persisted order just behind the cursor.
  // No changes to the host clock or scheduler internals.
  await app.db.batch([
    app.db.prepare(
      "INSERT OR REPLACE INTO settings(key,value) VALUES('jobCursor','player-character')",
    ),
    app.db
      .prepare(
        "UPDATE records SET data=json_set(data,'$.completesAt','2000-01-01T00:00:00.000Z') WHERE kind='scouting' AND id=?",
      )
      .bind(mission.missionId),
  ]);
  await app.restart();
  assert.equal((await status()).diagnostics.jobs.scoutingDue, 1);
  assert.equal((await dates())[0].at, Date.parse("2000-01-01T00:00:00.000Z"));
  await app.tick();
  assert.equal((await dates()).length, 0);
  console.log(
    "PASS 06.9 active scouting return, overdue after restart and removed after confirmed completion",
  );
  const resolved = await saved();
  assert.equal(
    resolved.status,
    "completed",
    "The first tick missed an overdue scout behind 499 characters",
  );
  await app.tick();
  assert.deepEqual(await saved(), resolved);
  const inbox = async () =>
    (await app.call("mail.inbox", { sessionToken: player.sessionToken })).items;
  const reports = (await inbox()).filter(
    (m) => m.subject === "Scouting report ready",
  );
  assert.equal(reports.length, 1);
  const thread = await app.call("mail.thread", {
    sessionToken: player.sessionToken,
    threadId: reports[0].threadId,
  });
  assert.equal(thread.kind, "notice");
  assert.equal(
    thread.messages[0].body,
    "Your scouts have a report. Open the report in Territories to see the outcome.",
  );
  assert(
    (await inbox()).some(
      (m) => m.threadId === thread.threadId && !m.delivery.read,
    ),
  );
  assert.deepEqual(
    await saved(),
    resolved,
    "A report preview must not reveal or change the mission",
  );
  console.log(
    "PASS 05.6 a single private report after downtime, no map reveal or automatic read",
  );
  const followups = async () =>
    (
      await app.call("rulings.list", { ...dm, state: "needs", offset: 0 })
    ).items.filter((r) => r.id.startsWith("scout-"));
  const queue = await followups();
  assert.equal(queue.length, 1);
  assert.equal(queue[0].characterId, player.characterId);
  const close = {
    ...dm,
    record: { ...queue[0], notes: "Private scouting note" },
    closeOnly: true,
    publish: true,
    commandId: "close-scout",
  };
  const receipt = await app.call("rulings.save", close);
  assert.deepEqual(await app.call("rulings.save", close), receipt);
  assert.equal((await followups()).length, 0);
  assert.deepEqual(await saved(), resolved);
  assert.equal(
    (await inbox()).filter((m) => m.subject.startsWith("Scouting report"))
      .length,
    1,
  );
  console.log(
    "PASS 06.8 scouting follow-up after downtime, private closure, retry and unchanged report",
  );
  const after = await status();
  assert.equal(after.diagnostics.jobs.scoutingDue, 0);
  assert.equal(after.scheduler.outcome, "ok");
  assert.deepEqual(after.diagnostics.recovery, {
    foreignKeys: 0,
    openGuards: 0,
    incompleteFiles: 0,
    accountMismatches: 0,
  });
  assert.equal(
    (await app.db.prepare("SELECT count(*) n FROM notification_outbox").first())
      .n,
    1,
  );
  console.log(
    "PASS overdue scouting, saved results, local outbox and DM diagnostics",
  );
}
