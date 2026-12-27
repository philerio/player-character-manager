import { adventureThread } from "../shared/adventure";
import { sceneProgress, turnInfo } from "./adventureTurns";
import { pendingRolls } from "./adventureDice";
import type { CampaignReader, CharacterReader } from "./permissions";
import type { Row } from "./ruleContext";
import type { Topic } from "./botLookupSchema";
import { ApiError } from "./errors";
import { readChronicle } from "./chronicle";
import { decisions } from "./decisions";
import { chatContext } from "./chatContext";
import { adventureRoster, orderHead, orderLines } from "./orderDialogue";
import { orderThread } from "../shared/dialogue";
import { diplomacyThread } from "../shared/diplomacy";
import { diplomaticDesk } from "./diplomacy";
import { listChats } from "./dialogue";
import { readWorkspace } from "./mapEditor";
import { mapKit } from "../shared/mapChanges";
import { readDates } from "./upcomingDates";
import { readWorldCalendar } from "./worldCalendar";
import { readScheduledEvents } from "./eventSchedules";
import { readRulings } from "./rulings";
import { rulingLimit } from "../shared/rulings";
import { suggestNpcs } from "./npcDirectory";
import { readMailPage, readConversation } from "./mailApi";
import { characterOverview } from "./characterOverview";
import { checkAvailability } from "./availability";
import { loadCharacterSheet } from "./characterSheets";
import { abilities, fieldNames } from "../shared/characterSheet";
import { effectiveStats } from "../shared/conditions";
import { assessCharacter } from "../shared/characterRules";
import { characterCombat } from "../shared/characterCombat";
import { readGear } from "./gear";
import { readMagic } from "./magic";
import { readConditions } from "./conditions";
import { snapshot } from "./progression";
import { inbox } from "./sheetReviews";
import { obligations } from "./obligations";
import { walletOverview } from "./finance";
import { ledgerPage } from "./ledger";
import { checkLand, lookupRecords, selectFields } from "./botLookupRecords";
import { readLoyalty } from "./loyalty";

const invalid = () => new ApiError(400, "Invalid lookup.");
const pageSize = 12;
const nextPage = (page: number, more: boolean) =>
  more ? { nextPage: page + 1 } : {};
function cursor(result: { items: Row[]; more: boolean }) {
  const last = result.items.at(-1);
  return {
    ...result,
    ...(result.more && last ? { next: { key: last.key, at: last.at } } : {}),
  };
}

async function characters(
  access: CampaignReader,
  search: string,
  page: number,
) {
  const { results } = await access.db
    .prepare(
      `SELECT o.character_id characterId,o.player_id playerId,o.name,
    coalesce(nullif(trim(json_extract(p.data,'$.displayName')),''),p.id) owner
    FROM notice_owners o JOIN players p ON p.id=o.player_id AND p.role='player'
    WHERE instr(lower(o.name||char(10)||owner),lower(?))>0
    ORDER BY owner COLLATE NOCASE,o.name COLLATE NOCASE,o.character_id LIMIT ? OFFSET ?`,
    )
    .bind(search, pageSize + 1, page * pageSize)
    .all<Row>();
  access.requireCurrent(
    `NOT EXISTS(SELECT 1 FROM json_each(?) ids WHERE NOT EXISTS(
    SELECT 1 FROM notice_owners o JOIN players u ON u.id=o.player_id AND u.role='player'
    WHERE o.character_id=json_extract(ids.value,'$[0]') AND o.player_id=json_extract(ids.value,'$[1]')))`,
    JSON.stringify(results.map((c) => [c.characterId, c.playerId])),
  );
  return {
    items: results.slice(0, pageSize),
    ...nextPage(page, results.length > pageSize),
  };
}

export async function readCampaign(
  access: CampaignReader,
  topic: Topic,
  input: Row,
) {
  const { search = "", filter, after, page = 0, recordId } = input;
  switch (topic) {
    case "diplomacy": {
      const book = await diplomaticDesk(access);
      const items = [...book.factions, ...book.terms, ...book.missions]
        .filter(
          (x) =>
            !search ||
            JSON.stringify(x).toLowerCase().includes(search.toLowerCase()),
        )
        .sort((a, b) => b.updated - a.updated);
      return {
        items: items.slice(page * pageSize, (page + 1) * pageSize),
        ...nextPage(page, (page + 1) * pageSize < items.length),
      };
    }
    case "characters":
      return characters(access, search, page);
    case "proprietor":
      return chatContext(access, recordId);
    case "chats": {
      const result = await listChats(access, {
        view: filter ?? "active",
        before: after,
      });
      return {
        items: result.items,
        ...(result.more ? { next: result.items.at(-1)!.id } : {}),
      };
    }
    case "chat": {
      if (
        adventureThread(recordId) ||
        orderThread(recordId) ||
        diplomacyThread(recordId)
      ) {
        const h = await orderHead(access, recordId);
        const { results } = await orderLines(
          access.db,
          recordId,
          h.revision,
          after ?? Number.MAX_SAFE_INTEGER,
          25,
          null,
        );
        if (!results.length) throw invalid();
        const lines = results.slice(0, 24);
        const closed =
          h.status !== "requested" || h.kind === "end" || h.kind === "resolve";
        const scene =
          adventureThread(recordId) && !after
            ? await sceneProgress(access.db, recordId)
            : undefined;
        const reviewRoll =
          scene &&
          (await access.db
            .prepare("SELECT 1 FROM adventure_dice_review WHERE thread=?")
            .bind(recordId)
            .first());
        const overdue =
          scene?.clock &&
          scene.clock.lastPostAt === null &&
          scene.clock.due <= Date.now()
            ? [scene.leaderId]
            : [];
        return {
          thread: h.thread,
          characterId: h.character_id,
          character: h.name,
          place: h.place,
          speaker: h.speaker,
          ...(adventureThread(recordId)
            ? {
                service: "Adventure",
                participants: await adventureRoster(access.db, h.opening),
              }
            : diplomacyThread(recordId)
              ? { service: "Diplomatic audience" }
              : {
                  service: "Custom order",
                  order: {
                    project: h.project,
                    proposal: h.proposal,
                    status: h.status,
                    held: !!h.held,
                    hexId: h.hex_id,
                    cellKey: h.cell_key,
                  },
                }),
          ...(!after
            ? {
                revision: h.revision,
                closed,
                ...(scene
                  ? {
                      scene,
                      overdue,
                      rollRequests: await pendingRolls(access.db, recordId),
                    }
                  : {}),
                awaitingReply:
                  !closed &&
                  !h.held &&
                  (h.actor_id === h.player_id ||
                    !!reviewRoll ||
                    !!overdue?.length ||
                    scene?.clock?.lastPostAt != null),
              }
            : {}),
          ...(results.length > 24 ? { next: lines.at(-1)!.revision } : {}),
          lines: lines
            .reverse()
            .map(
              ({
                revision,
                kind,
                body,
                at,
                zone,
                visitor,
                bot,
                speaking_pc,
                is_action,
                private_pc,
                npc_name,
                dice,
                operation,
                targets,
              }) => ({
                ...turnInfo({ operation, targets }),
                ...(npc_name ? { npcName: npc_name } : {}),
                ...(dice ? { dice: JSON.parse(dice) } : {}),
                ...(is_action ? { declaration: true } : {}),
                ...(private_pc ? { privateWith: private_pc } : {}),
                ...(speaking_pc ? { characterId: speaking_pc } : {}),
                revision,
                kind,
                body,
                at,
                zone,
                sender: visitor ? "player" : bot ? "bot" : "dm",
              }),
            ),
        };
      }
      const context = await chatContext(access, recordId);
      const { results } = await access.db
        .prepare(
          `SELECT d.revision,d.kind,d.body,d.saved_ms at,d.zone,
        CASE WHEN d.actor_id=d.player_id THEN 'player' WHEN b.id IS NOT NULL THEN 'bot' ELSE 'dm' END sender
        FROM geo_dialogue_lines d LEFT JOIN bot_actions b ON b.kind='chat' AND b.subject=d.thread AND b.result=d.revision
        WHERE d.thread=? AND d.revision<? ORDER BY d.revision DESC LIMIT 25`,
        )
        .bind(recordId, after ?? Number.MAX_SAFE_INTEGER)
        .all<Row>();
      if (!results.length) throw invalid();
      const head = results[0],
        lines = results.slice(0, 24);
      return {
        ...context,
        ...(!after
          ? {
              revision: head.revision,
              awaitingReply: ["say", "request"].includes(head.kind),
              closed: ["end", "resolve"].includes(head.kind),
            }
          : {}),
        ...(results.length > 24 ? { next: lines.at(-1)!.revision } : {}),
        lines: lines.reverse(),
      };
    }
    case "maps": {
      const { results } = await access.db
        .prepare(
          `SELECT h.id hexId,h.code,h.region_id region,
        coalesce(e.version,0) version,e.draft IS NOT NULL hasDraft,
        (e.published IS NOT NULL OR EXISTS(SELECT 1 FROM geo_sight_facts WHERE hex_id=h.id AND cell_key IS NOT NULL)) published
        FROM geo_hexes h LEFT JOIN geo_editor_maps e ON h.id=e.hex_id WHERE instr(lower(h.id),lower(?))>0 ORDER BY h.id LIMIT ? OFFSET ?`,
        )
        .bind(search, pageSize + 1, page * pageSize)
        .all<Row>();
      return {
        items: results.slice(0, pageSize),
        ...nextPage(page, results.length > pageSize),
      };
    }
    case "map": {
      const w = await readWorkspace(access, recordId);
      return {
        hexId: w.hexId,
        version: w.version,
        base: w.base,
        stale: w.stale,
        hasDraft: !!w.draft,
        kit: mapKit(w.hexId, w.draft ?? w.published),
      };
    }
    case "npcs":
      return {
        items: (await suggestNpcs(access, search)).map(
          ({ npcId, name, title, category, location }) => ({
            npcId,
            name,
            title,
            category,
            location,
          }),
        ),
      };
    case "mail":
      return readMailPage(access, { folder: filter, before: after });
    case "thread":
      return readConversation(access, { threadId: recordId, beforeId: after });
    case "decisions":
      return cursor(
        await decisions(access, { filter: filter ?? "all", after }),
      );
    case "dates":
      return {
        ...cursor(await readDates(access, { filter: filter ?? "all", after })),
        ...(!after ? { world: await readWorldCalendar(access.db) } : {}),
      };
    case "events": {
      const result = await readScheduledEvents(access, { id: recordId, after });
      const last = result.events.at(-1);
      return {
        ...result,
        ...(result.more && last
          ? { next: { at: last.dueMs, id: last.id } }
          : {}),
      };
    }
    case "rulings": {
      const result = await readRulings(access, {
        state: filter ?? "needs",
        matterId: recordId,
        offset: page * rulingLimit,
      });
      return { ...result, ...nextPage(page, result.more) };
    }
    case "history":
    case "log":
    case "drafts":
    case "dismissed":
    case "notes": {
      if (topic === "notes" && filter !== undefined && filter !== "archived")
        throw invalid();
      return cursor(
        await readChronicle(access, {
          section: topic,
          search,
          after,
          ...(topic === "notes" ? { archived: filter === "archived" } : {}),
          ...(topic === "history" ? { area: filter } : {}),
        }),
      );
    }
    default:
      throw invalid();
  }
}

export async function readCharacter(
  access: CharacterReader,
  topic: Topic,
  input: Row,
) {
  const { page = 0, filter, after, search, recordId } = input;
  const { db, target, player } = access;
  const id = target.id;
  switch (topic) {
    case "character": {
      const { summaries } = await characterOverview(access, [id]);
      const state = await checkAvailability(access);
      if (!summaries[0] || summaries[0].sheetRevision !== state.sheetRevision)
        throw new ApiError(409, "Character changed.");
      return {
        ...summaries[0],
        name: state.name,
        availability: state.availability,
        access: state.access,
      };
    }
    case "sheet": {
      const sheet = await loadCharacterSheet(access);
      const book = await readConditions(access, false);
      if (book.sheetRevision !== sheet.revision)
        throw new ApiError(409, "Character changed.");
      const effects = effectiveStats(sheet.fields, book.entries, book.now);
      const rules = assessCharacter(
        sheet.fields,
        sheet.classes,
        sheet.exceptions,
      );
      const { attack, saves, incomplete } = characterCombat(
        rules,
        effects.fields.constitution,
        effects,
      );
      return {
        ...sheet,
        fields: selectFields(sheet.fields, Object.keys(fieldNames)),
        current: {
          fields: selectFields(effects.fields, [
            ...abilities,
            "exceptionalStrength",
            "currentHp",
            "maximumHp",
            "armorClass",
          ]),
          conditions: effects.active.map((item) => item.name),
          warnings: effects.warnings,
          baseThac0: attack?.baseThac0,
          thac0: attack?.thac0,
          attackSource: attack?.source,
          saves,
          incomplete,
        },
      };
    }
    case "conditions":
      return readConditions(access);
    case "advancement": {
      const { payees, ...book } = await snapshot(
        access,
        true,
        new Date(),
        false,
      );
      return book;
    }
    case "gear":
    case "magic": {
      const book =
        topic === "gear" ? await readGear(access) : await readMagic(access);
      const items = "items" in book ? book.items : book.entries;
      return {
        revision: book.revision,
        ...("purse" in book ? { carried: book.purse } : {}),
        items: items.slice(page * pageSize, (page + 1) * pageSize),
        ...nextPage(page, items.length > (page + 1) * pageSize),
      };
    }
    case "reviews": {
      if (filter !== undefined && filter !== "all") throw invalid();
      const r = await inbox(
        db,
        { characterId: id, history: filter === "all", before: after },
        true,
      );
      return {
        items: r.events,
        pending: r.pending,
        ...(r.more ? { next: r.events.at(-1)?.id } : {}),
      };
    }
    case "bills": {
      if (filter !== undefined && filter !== "closed") throw invalid();
      const [wallet] = (await walletOverview(db, id)).wallets;
      if (!wallet) throw new ApiError(403, "Wallet unavailable.");
      if (wallet.balance === null) return { initialized: false, items: [] };
      const bills = await obligations(
        { db, char: id, owner: target.player_id, player },
        { page, closed: filter === "closed" },
      );
      if (!("items" in bills)) throw invalid();
      return { items: bills.items, ...nextPage(page, bills.more) };
    }
    case "wallet":
    case "ledger": {
      const [wallet] = (await walletOverview(db, id)).wallets;
      if (!wallet) throw new ApiError(403, "Wallet unavailable.");
      if (topic === "wallet") {
        checkLand(
          access,
          wallet.treasuries.map((t) => t.territoryId),
        );
        return wallet;
      }
      const account = recordId
        ? wallet.treasuries.find((t) => t.accountId === recordId)
        : wallet;
      if (!account) throw new ApiError(403, "Treasury unavailable.");
      if (account.balance === null) return { initialized: false, items: [] };
      if (recordId)
        access.requireCurrent(
          `EXISTS(SELECT 1 FROM territories t JOIN finance_accounts f ON f.entity_id=t.id
        WHERE t.active=1 AND t.character_id=? AND f.id=? AND f.kind='territory' AND f.slot='primary')`,
          id,
          recordId,
        );
      const result = await ledgerPage(
        db,
        account.accountId,
        player.id,
        account.total,
        page,
        pageSize,
        !!recordId,
        { query: search },
      );
      return {
        total: result.total,
        items: result.transactions.map((t) => ({
          ...selectFields(t, [
            "label",
            "kind",
            "timestamp",
            "note",
            "reversed",
          ]),
          coins: selectFields(t.coins ?? {}, ["pp", "gp", "sp", "cp"]),
          trace: t.trace,
          runningBalance: t.runningBalance,
        })),
        ...nextPage(page, result.total > (page + 1) * pageSize),
      };
    }
    case "loyalty":
      return readLoyalty(access, recordId);
    case "territories":
    case "hirelings":
    case "journal":
    case "orders":
    case "scouting":
    case "hexes":
      return lookupRecords(access, topic, search ?? "", page, pageSize);
    default:
      throw invalid();
  }
}
