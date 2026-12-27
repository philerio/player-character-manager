import { validTopics } from "../../shared/mailAlerts";
import { validateResponse } from "./validation";
import { AppError } from "./errors";
import {
  denominations,
  obligationStatuses,
  validDay,
} from "../../shared/obligations";
type Row = Record<string, any>;
function check(ok: unknown): asserts ok {
  if (!ok)
    throw new AppError(
      "validation",
      "The mailbox returned an invalid response. Refresh the inbox before continuing.",
    );
}
function shape(value: Row, fields: string) {
  const allowed = fields.split(" ");
  check(
    value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Object.keys(value).every((key) => allowed.includes(key)),
  );
}
function positive(value: unknown, min = 1) {
  check(
    typeof value === "number" && Number.isSafeInteger(value) && value >= min,
  );
}
function text(value: unknown) {
  check(typeof value === "string" && value.trim());
}
function card(row: Row) {
  text(row.npcId);
  text(row.name);
  if (row.title !== undefined) text(row.title);
  if (row.portraitRef !== undefined) text(row.portraitRef);
}
function header(row: Row) {
  text(row.threadId);
  text(row.subject);
  check(["letter", "notice", "announcement"].includes(row.kind));
  const who = row.identity;
  check(who && ["character", "account", "dm", "npc"].includes(who.voice));
  if (row.npcName !== undefined) {
    check(who.voice === "npc");
    text(row.npcName);
  }
  if (who.voice === "character") {
    shape(who, "voice characterId");
    text(who.characterId);
  } else if (who.voice === "npc") {
    shape(who, "voice npcId");
    text(who.npcId);
  } else shape(who, "voice");
}
function message(row: Row, mine: boolean, kind: string) {
  if (row.destination !== undefined) {
    check(mine && kind !== "notice");
    if (kind === "letter") {
      shape(row.destination, "name");
      text(row.destination.name);
    } else {
      shape(row.destination, "count");
      positive(row.destination.count);
    }
  }
  positive(row.messageId);
  positive(row.sentMs, 0);
  const s = row.schedule;
  if (s !== undefined) {
    check(mine && kind !== "notice");
    shape(s, "state version dueMs changedMs deliveredCount earliestMs");
    if (s.earliestMs !== undefined) positive(s.earliestMs, row.sentMs);
    check(["released", "scheduled", "canceled"].includes(s.state));
    positive(s.version);
    positive(s.changedMs, row.sentMs);
    positive(s.dueMs, row.sentMs);
    check(s.dueMs <= 253402300799999 && s.changedMs <= 253402300799999);
    if (s.state === "released") {
      positive(s.deliveredCount, 0);
      check(
        s.dueMs <= s.changedMs &&
          s.deliveredCount <= (kind === "letter" ? 1 : row.destination?.count),
      );
    } else check(s.deliveredCount === undefined);
    if (s.state === "scheduled") check(s.dueMs >= s.changedMs);
  }
  shape(row.sender, "name title portraitRef");
  text(row.sender.name);
  if (row.sender.title !== undefined) text(row.sender.title);
  if (row.sender.portraitRef !== undefined) text(row.sender.portraitRef);
  if (mine) check(row.delivery === undefined);
  else {
    const d = row.delivery;
    shape(d, "deliveredMs version archived read");
    positive(d.deliveredMs, row.sentMs);
    positive(d.version);
    check(typeof d.read === "boolean" && typeof d.archived === "boolean");
  }
}
function notice(s: Row) {
  check(s && typeof s === "object");
  if (s.kind === "info") {
    shape(s, "kind label");
    if (s.label !== undefined) text(s.label);
    return;
  }
  text(s.characterId);
  if (s.kind === "review") {
    shape(s, "kind characterId through");
    positive(s.through);
    return;
  }
  if (s.kind === "xp") return shape(s, "kind characterId");
  if (s.kind === "training") {
    shape(s, "kind characterId courseId state day bill");
    text(s.courseId);
    check(
      [
        "pending",
        "active",
        "withdrawn",
        "completed",
        "canceled",
        "declined",
      ].includes(s.state),
    );
    check(s.state === "active" ? validDay(s.day) : s.day === undefined);
    if (!s.bill) return check(s.bill === undefined);
    check(s.bill.training === true && s.bill.owed === true);
  } else {
    check(s.kind === "bill");
    shape(s, "kind characterId bill");
  }
  const b = s.bill;
  shape(
    b,
    "id description party status revision owed requested remaining training ruling removed createdAt dueDate scheduledFor",
  );
  for (const key of ["id", "description", "party", "createdAt"]) text(b[key]);
  positive(b.revision, 0);
  check(typeof b.owed === "boolean" && obligationStatuses.includes(b.status));
  for (const key of ["training", "ruling", "removed"])
    check(b[key] === undefined || b[key] === true);
  for (const key of ["dueDate", "scheduledFor"])
    check(b[key] === null || validDay(b[key]));
  for (const amount of [b.requested, b.remaining]) {
    shape(amount, "pp gp sp cp");
    for (const coin of denominations) positive(amount[coin], 0);
  }
  for (const coin of denominations)
    check(b.remaining[coin] <= b.requested[coin]);
}
// Keep detailed validation out of the initial application bundle. Never put
// private correspondence, recipient names or lookup confirmations in errors.
export function validateMail(action: string, data: Row, request: Row) {
  check(data.ok === true);
  switch (action) {
    case "mail.counts":
      return validateResponse(action, data, undefined, request);
    case "mail.suggest":
      shape(data, "ok matches");
      check(Array.isArray(data.matches) && data.matches.length <= 5);
      for (const n of data.matches) {
        shape(n, "npcId name title portraitRef location category");
        card(n);
        if (n.category !== undefined) text(n.category);
        if (n.location !== undefined) text(n.location);
      }
      return;
    case "mail.postage":
      shape(data, "ok options");
      check(Array.isArray(data.options) && data.options.length <= 3);
      for (const option of data.options) {
        shape(option, "method price arrival fallback");
        check(["foot", "mounted", "magic"].includes(option.method));
        positive(option.price, 0);
        if (option.arrival !== null) positive(option.arrival);
        if (option.fallback !== undefined) check(option.fallback === true);
      }
      return;
    case "mail.rates":
    case "mail.address":
      shape(data, "ok version");
      positive(data.version);
      check(data.version === request.expectedVersion + 1);
      return;
    case "mail.directory":
    case "mail.sync":
      shape(data, "ok npcs sync rates");
      if (data.rates) {
        shape(data.rates, "version foot mounted magic");
        positive(data.rates.version);
        positive(data.rates.foot, 0);
        positive(data.rates.mounted, 0);
        positive(data.rates.magic, 0);
      }
      shape(data.sync, "source syncedMs issue");
      check(["fictional", "google"].includes(data.sync.source));
      if (data.sync.syncedMs !== undefined) positive(data.sync.syncedMs);
      if (data.sync.issue !== undefined) text(data.sync.issue);
      check(Array.isArray(data.npcs));
      for (const n of data.npcs) {
        shape(
          n,
          "npcId name title portraitRef category location missing grants address service",
        );
        if (n.service !== undefined) text(n.service);
        if (n.address) {
          shape(n.address, "version code");
          positive(n.address.version);
          check(typeof n.address.code === "string");
        }
        card(n);
        if (n.category !== undefined) text(n.category);
        if (n.location !== undefined) text(n.location);
        check(typeof n.missing === "boolean" && Array.isArray(n.grants));
        for (const g of n.grants) {
          shape(g, "characterId playerId mode expectedVersion");
          text(g.characterId);
          text(g.playerId);
          positive(g.expectedVersion);
          check(["known", "contact", "hidden"].includes(g.mode));
        }
      }
      return;
    case "mail.contacts":
      shape(data, "ok characterId contacts");
      check(
        data.characterId === request.characterId &&
          Array.isArray(data.contacts),
      );
      for (const n of data.contacts) {
        shape(n, "npcId name title portraitRef mode");
        card(n);
        check(n.mode === "contact" || n.mode === "known");
      }
      return;
    case "mail.contact":
      shape(data, "ok version");
      check(data.version === request.expectedVersion + 1);
      return;
    case "mail.npc":
      shape(data, "ok npcId commandId");
      text(data.npcId);
      check(data.commandId === request.commandId);
      return;
    case "mail.notice":
      shape(data, "ok messageId threadId status");
      check(
        data.messageId === request.messageId &&
          data.threadId === request.threadId,
      );
      notice(data.status);
      return;
    case "mail.lookup":
      shape(data, "ok contact");
      shape(data.contact, "name confirmation");
      check(data.contact.name === request.name);
      text(data.contact.confirmation);
      return;
    case "mail.preferences":
    case "mail.preferences.save":
      shape(data, "ok version cursor topics banners");
      positive(data.version, 0);
      positive(data.cursor, 0);
      check(typeof data.banners === "boolean" && validTopics(data.topics));
      if (action === "mail.preferences.save") {
        check(
          data.version === request.expectedVersion + 1 &&
            data.banners === request.banners &&
            validTopics(request.topics) &&
            data.topics.length === request.topics.length &&
            data.topics.every((t) => request.topics.includes(t)),
        );
      }
      return;
    case "mail.inbox": {
      shape(data, "ok folder items next");
      check(
        data.folder === (request.folder ?? "inbox") &&
          Array.isArray(data.items) &&
          data.items.length <= 20,
      );
      let last = request.before;
      for (const row of data.items) {
        shape(
          row,
          "messageId threadId subject kind identity sender sentMs delivery destination pendingDecision npcName schedule",
        );
        header(row);
        if (row.pendingDecision !== undefined)
          check(row.kind === "letter" && row.pendingDecision === true);
        message(
          row,
          data.folder === "sent" ||
            data.folder === "scheduled" ||
            (data.folder === "decisions" &&
              ["npc", "dm"].includes(row.identity.voice)),
          row.kind,
        );
        check(
          (data.folder === "scheduled") ===
            (row.schedule?.state === "scheduled"),
        );
        if (request.forCharacter)
          check(row.identity.characterId === request.forCharacter);
        if (data.folder === "decisions") check(row.pendingDecision);
        else if (data.folder === "replies")
          check(
            row.kind === "letter" &&
              ["dm", "npc"].includes(row.identity.voice) &&
              !row.pendingDecision,
          );
        else if (row.delivery)
          check(row.delivery.archived === (data.folder === "archived"));
        const scheduled = data.folder === "scheduled";
        const time = scheduled
          ? row.schedule.dueMs
          : (row.delivery?.deliveredMs ?? row.sentMs);
        if (last) {
          const delta = time - last.time || row.messageId - last.messageId;
          check(scheduled ? delta > 0 : delta < 0);
        }
        last = { time, messageId: row.messageId };
      }
      if (data.next !== undefined) {
        shape(data.next, "time messageId");
        check(
          data.items.length === 20 &&
            data.next.time === last.time &&
            data.next.messageId === last.messageId,
        );
      }
      return;
    }
    case "mail.thread": {
      shape(
        data,
        "ok threadId subject kind identity messages next decision npcName needsReply npcMail",
      );
      if (data.npcMail !== undefined)
        check(data.npcMail === true && data.kind === "letter");
      if (data.needsReply !== undefined) {
        positive(data.needsReply);
        check(
          data.kind === "letter" &&
            ["dm", "npc"].includes(data.identity?.voice),
        );
      }
      if (data.decision !== undefined) {
        const d = data.decision;
        shape(d, "messageId choices outcome ruling");
        if (d.ruling !== undefined)
          check(
            (d.ruling === "needs" || d.ruling === "resolved") &&
              typeof d.outcome === "number" &&
              (data.identity?.voice === "dm" || data.identity?.voice === "npc"),
          );
        positive(d.messageId);
        check(
          data.kind === "letter" &&
            Array.isArray(d.choices) &&
            d.choices.length >= 2 &&
            d.choices.length <= 6,
        );
        d.choices.forEach(text);
        if (d.outcome !== undefined && d.outcome !== "withdrawn") {
          positive(d.outcome, 0);
          check(d.outcome < d.choices.length);
        }
      }
      header(data);
      check(
        data.threadId === request.threadId &&
          Array.isArray(data.messages) &&
          data.messages.length > 0 &&
          data.messages.length <= 20,
      );
      let last = request.beforeId ?? Infinity;
      for (const row of data.messages) {
        shape(
          row,
          "messageId sentMs sender mine body replyTo delivery destination schedule bot botAnswered",
        );
        check(typeof row.mine === "boolean" && row.messageId < last);
        if (row.bot !== undefined || row.botAnswered !== undefined) {
          check(
            data.kind === "letter" &&
              ["dm", "npc"].includes(data.identity.voice),
          );
          if (row.bot !== undefined)
            check(row.bot === true && row.mine && !!row.replyTo);
          if (row.botAnswered !== undefined)
            check(row.botAnswered === true && !row.mine);
        }
        message(row, row.mine, data.kind);
        text(row.body);
        if (row.replyTo !== undefined) {
          positive(row.replyTo);
          check(row.replyTo < row.messageId);
        }
        last = row.messageId;
      }
      if (data.next !== undefined)
        check(data.messages.length === 20 && data.next === last);
      return;
    }
    case "mail.dismiss":
      shape(data, "ok threadId messageId");
      check(
        data.threadId === request.threadId &&
          data.messageId === request.messageId,
      );
      return;
    case "mail.schedule":
    case "mail.change":
      shape(data, "ok messageId version");
      positive(data.messageId);
      positive(data.version);
      check(
        data.messageId === request.messageId &&
          data.version === request.expectedVersion + 1,
      );
      return;
    case "mail.decide":
    case "mail.send":
    case "mail.announce":
    case "mail.reply":
      shape(data, "ok messageId threadId commandId arrival");
      if (data.arrival !== undefined) positive(data.arrival);
      text(data.threadId);
      text(data.commandId);
      positive(data.messageId);
      check(data.commandId === request.commandId);
      return;
    default:
      check(false);
  }
}
