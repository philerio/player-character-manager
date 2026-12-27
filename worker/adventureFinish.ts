import {
  adventureThread,
  awardCoins,
  endingDate,
  type AdventureConclusion,
  type AdventureTotals,
} from "../shared/adventure";
import { startOfWorldDay } from "../shared/worldClock";
import { readWorldCalendar } from "./worldCalendar";
import { characterCommand } from "./characterCommand";
import { orderHead, orderWrites } from "./orderDialogue";
import { ApiError } from "./errors";
import { prepareEffect } from "./rulingEffects";
import { canonicalJSON } from "../shared/records.mjs";
import { requireDm, digest, type SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";

const stale =
  "This adventure or its participants changed. Check the latest message before confirming the ending.";
const amount = (n: unknown) =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= 999999999;
const text = (s: unknown) =>
  typeof s === "string" && s.length <= 1200 && !s.includes("\0");
export async function finishAdventure(access: SessionAccess, input: Row) {
  const { player, db, target } = access;
  requireDm(player);
  const { thread, expectedRevision } = input;
  const totals: AdventureTotals = input.totals;
  if (
    !adventureThread(thread) ||
    !totals ||
    !amount(totals.xp) ||
    !text(totals.ending) ||
    !text(totals.treasure) ||
    !totals.coins ||
    !awardCoins.every((c) => amount(totals.coins[c])) ||
    Object.keys(totals.coins).length !== 4
  )
    throw new ApiError(400, "Check the ending, party XP, coins and treasure.");
  async function prepare(commit: boolean) {
    const head = await orderHead(access, thread, target.id);
    if (head.revision !== expectedRevision || head.kind === "end")
      throw new ApiError(409, stale);
    const { calendar } = await readWorldCalendar(db);
    const opened = await db
      .prepare("SELECT saved_ms FROM adventure_scenes WHERE id=?")
      .bind(head.opening)
      .first<{ saved_ms: number }>();
    const when = opened && endingDate(calendar, opened.saved_ms, totals.date);
    if (!when)
      throw new ApiError(
        400,
        "Choose the day the adventure opened or a later date.",
      );
    const roster = await db
      .prepare(
        `SELECT c.character_id id,c.player_id owner,coalesce(c.character_name,n.name) name
    FROM adventure_cast c LEFT JOIN notice_owners n USING(character_id,player_id)
    WHERE c.opening=? ORDER BY c.character_id`,
      )
      .bind(head.opening)
      .all<{ id: string; owner: string; name: string }>();
    const count = roster.results.length;
    if (!count || roster.results.some((row) => !row.name))
      throw new ApiError(409, stale);
    const share = Math.floor(totals.xp / count);
    const awards = [];
    for (const pc of roster.results) {
      const effect = share
        ? await prepareEffect(
            access,
            {
              characterId: pc.id,
              playerId: pc.owner,
              effect: { xp: share, hp: 0, slot: 1 },
            },
            commit ? "Adventure · " + head.speaker : undefined,
          )
        : undefined;
      awards.push({ characterId: pc.id, name: pc.name, effect });
    }
    const shares = awards.map(({ characterId, name, effect }) => ({
      characterId,
      name,
      xp: effect?.gained ?? 0,
    }));
    const summary: AdventureConclusion = {
      shares,
      date: totals.date,
      days: when.days,
      label: when.label,
      xp: totals.xp,
      coins: totals.coins,
      treasure: totals.treasure.trim(),
      ending: totals.ending.trim(),
    };
    const review = await digest(
      canonicalJSON({
        thread,
        expectedRevision,
        summary,
        revisions: awards.map((a) => a.effect?.preview ?? null),
      }),
    );
    return {
      review,
      summary,
      awards,
      head,
      release: startOfWorldDay(calendar, when.index),
    };
  }
  if (access.action === "adventure.preview") {
    const { review, summary } = await prepare(false);
    return { ok: true, review, summary };
  }
  return characterCommand(
    access,
    input,
    async () => {
      const { head, review, summary, awards, release } = await prepare(true);
      if (input.review !== review)
        throw new ApiError(
          409,
          "The awards or sheets changed. Review the ending again.",
        );
      const revision = head.revision + 1;
      const statements = orderWrites(
        db,
        head,
        player.id,
        "end",
        summary.ending,
      );
      statements.push(
        db
          .prepare(
            `INSERT INTO adventure_endings(opening,line,data,release_ms)
      VALUES(?,(SELECT id FROM adventure_lines WHERE thread=? AND revision=? AND kind='end'),?,?)`,
          )
          .bind(
            head.opening,
            thread,
            revision,
            JSON.stringify(summary),
            release,
          ),
      );
      for (const { characterId, effect } of awards)
        if (effect?.xpCommand) {
          statements.push(
            ...effect.statements,
            db
              .prepare(
                "INSERT INTO adventure_shares(opening,character_id,command_id) VALUES(?,?,?)",
              )
              .bind(head.opening, characterId, effect.xpCommand),
          );
        }
      return { statements, result: { thread, revision } };
    },
    stale,
  );
}

export async function followUp(access: SessionAccess, input: Row) {
  const { thread, body, expectedRevision, hexId } = input;
  const { db, player, target, action } = access;
  if (!adventureThread(thread))
    throw new ApiError(400, "Choose a concluded adventure.");
  return characterCommand(
    access,
    input,
    async (hash) => {
      const head = await orderHead(access, thread, target.id);
      if (
        head.kind !== "end" ||
        !(await db
          .prepare("SELECT 1 FROM adventure_endings WHERE opening=?")
          .bind(head.opening)
          .first())
      )
        throw new ApiError(409, "The DM must post the ending first.");
      if (action === "adventure.discuss") {
        if (!text(body) || !body.trim())
          throw new ApiError(400, "Write a message of up to 1,200 characters.");
        if (expectedRevision !== head.revision)
          throw new ApiError(
            409,
            "A new message arrived. Read it before sending.",
          );
        const dm = player.role === "dm";
        const next = dm ? head.revision + 1 : head.source_revision + 1;
        const statement = db
          .prepare(
            `INSERT INTO adventure_lines(thread,revision,opening,player_id,actor_id,kind,body,speaking_pc,zone)
       VALUES(?,?,?,?,?,?,?,?,coalesce((SELECT value FROM settings WHERE key='campaignTimeZone'),'UTC'))`,
          )
          .bind(
            thread,
            next,
            head.opening,
            head.player_id,
            player.id,
            dm ? "reply" : "say",
            body.trim(),
            dm ? null : target.id,
          );
        return {
          statements: [statement],
          result: { thread, revision: head.revision + 1 },
        };
      }
      if (player.role !== "player" || target.player_id !== player.id)
        throw new ApiError(403, "Choose a return for your own PC.");
      const pc = await db
        .prepare(
          `SELECT r.version FROM adventure_current_returns r
     WHERE r.opening=? AND r.character_id=? AND NOT EXISTS(SELECT 1 FROM adventure_choices x WHERE x.opening=r.opening AND x.character_id=r.character_id)`,
        )
        .bind(head.opening, target.id)
        .first<{ version: number }>();
      if (!pc)
        throw new ApiError(
          409,
          "This return has already been decided or a later visit superseded it.",
        );
      const place =
        typeof hexId === "string"
          ? await db
              .prepare(
                `SELECT h.code,l.site_id site,l.caption FROM geo_hexes h
     LEFT JOIN geo_printed_labels l ON l.hex_id=h.id WHERE h.id=? AND h.region_id='damocles'`,
              )
              .bind(hexId)
              .first<{
                code: string;
                site: string | null;
                caption: string | null;
              }>()
          : null;
      if (hexId !== null && !place)
        throw new ApiError(400, "Choose a place in Damocles.");
      const id = crypto.randomUUID(),
        visit = place ? pc.version + 1 : null;
      const statements = [
        db
          .prepare(
            "INSERT INTO adventure_choices(opening,character_id,actor_id,command_id,visit,hex_id,site_id) VALUES(?,?,?,?,?,?,?)",
          )
          .bind(
            head.opening,
            target.id,
            player.id,
            id,
            visit,
            hexId,
            place?.site ?? null,
          ),
      ];
      if (place)
        statements.push(
          db
            .prepare(
              `INSERT INTO geo_movements(character_id,version,actor_id,command_id,request_hash,operation,hex_id,site_id)
     VALUES(?,?,?,?,?,'place',?,?)`,
            )
            .bind(target.id, visit, player.id, id, hash, hexId, place.site),
        );
      return {
        statements,
        result: {
          thread,
          destination: place
            ? [place.caption, place.code].filter(Boolean).join(" · ")
            : "Stayed in place",
        },
      };
    },
    "The chat or character changed. Check the adventure before retrying.",
  );
}
