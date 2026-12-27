import { coinValueInCopper, purseValueInCopper } from "../shared/coins";
import { researchTerms, type ResearchOrder } from "../shared/dialogue";
import { civilDayMs, deadlineLabel } from "../shared/worldClock";
import { mapAdventureGuard } from "./availability";
import { chatContext } from "./chatContext";
import { ApiError } from "./errors";
import { holdingEntry } from "./finance";
import { accountPosting } from "./financialAccounts";
import type { SessionAccess } from "./permissions";
import { primaryPurse } from "./purse";
import type { Row } from "./ruleContext";
import { revisitSpeaker } from "./settlement";

// One outstanding offer or paid study per thread. Its chat revision, the
// purse posting and the temporary travel restriction commit in one batch.
// The immutable conversation retains the terms and answer after completion.
export async function researchMessage(
  access: SessionAccess,
  input: Row,
  head: Row,
  hash: string,
) {
  const { db, player, target } = access;
  const { research: change, kind, thread } = input;
  const order: ResearchOrder | undefined = head.research
    ? JSON.parse(head.research)
    : undefined;
  const dm = player.role === "dm";
  const now = Date.now();
  const statements: D1PreparedStatement[] = [];
  const invalid = () =>
    new ApiError(400, "Check the research request and terms.");
  const stale = () =>
    new ApiError(409, "The research offer changed. Review the latest terms.");
  function save(next: ResearchOrder) {
    statements.push(
      db
        .prepare(
          `INSERT INTO records(kind,id,character_id,updated_at,data)
      VALUES('library-research',?,?,?,?) ON CONFLICT(kind,id) DO UPDATE SET
      updated_at=excluded.updated_at,data=excluded.data`,
        )
        .bind(
          thread,
          target.id,
          new Date(now).toISOString(),
          JSON.stringify(next),
        ),
    );
  }
  function clear() {
    statements.push(
      db
        .prepare("DELETE FROM records WHERE kind='library-research' AND id=?")
        .bind(thread),
    );
  }
  const message = (title: string) => {
    const body = title + (input.body.trim() ? "\n" + input.body.trim() : "");
    if (body.length > 2000)
      throw new ApiError(
        400,
        "Shorten the message to leave room for the research terms.",
      );
    return { body, statements };
  };
  if (change === undefined) {
    if (order && (kind === "end" || kind === "resolve")) {
      if (order.due && (now < order.due || kind !== "resolve"))
        throw new ApiError(
          409,
          "The DM must provide the research result when it is due before closing.",
        );
      clear();
    }
    return { body: input.body, statements };
  }
  if (!head.revision || !change || typeof change !== "object") throw invalid();
  if (change.action === "quote") {
    if (
      !dm ||
      kind !== "reply" ||
      (await chatContext(access, thread)).service !== "Library"
    )
      throw new ApiError(
        403,
        "Only the DM can quote research in a library conversation.",
      );
    if (order?.due)
      throw new ApiError(409, "Finish the current research first.");
    const { gp, days } = change;
    if (
      !Number.isSafeInteger(gp) ||
      gp < 0 ||
      !Number.isSafeInteger(gp * coinValueInCopper.gp) ||
      !Number.isSafeInteger(days) ||
      days < 1 ||
      !Number.isFinite(new Date(now + days * civilDayMs).getTime())
    )
      throw invalid();
    const offer = { gp, days, quote: head.revision + 1 };
    save(offer);
    return message("Research offer · " + researchTerms(offer));
  }
  if (!order || order.quote !== change.quote) throw stale();
  if (change.action === "result") {
    if (!dm || kind !== "reply" || !input.body.trim()) throw invalid();
    if (!order.due || order.due > now)
      throw new ApiError(409, "The research is not due yet.");
    clear();
    return message("Research result");
  }
  if (dm || kind !== "say" || !["accept", "decline"].includes(change.action))
    throw invalid();
  if (order.due) throw stale();
  if (change.action === "decline") {
    clear();
    return message("Research offer declined.");
  }
  // A chat remains readable away from the desk. Paying for a new study
  // still requires the original PC, visit and currently accessible library.
  const speaker = await revisitSpeaker(access, head);
  if (speaker.serviceType !== "Library")
    throw new ApiError(403, "This library is unavailable.");
  const guard = crypto.randomUUID();
  statements.push(
    await mapAdventureGuard(access, guard),
    db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(guard),
  );
  const cost = order.gp * coinValueInCopper.gp;
  if (cost) {
    const purse = await primaryPurse(access);
    if (!purse.revision || purseValueInCopper(purse.balance) < cost)
      throw new ApiError(
        409,
        "Not enough money in the available purse for this research.",
      );
    const tx = holdingEntry(
      purse,
      "Library research",
      head.speaker + " · " + head.place,
      -cost,
    );
    statements.push(
      accountPosting(
        db,
        purse,
        player.id,
        "research:" + input.commandId,
        hash,
        { origin: "manual", transactions: [tx] },
      ),
    );
  }
  const due = now + order.days * civilDayMs;
  save({ ...order, started: head.revision + 1, due });
  return message(
    "Research started · " +
      researchTerms(order) +
      " · Stay at the library until " +
      deadlineLabel(undefined, due) +
      ".",
  );
}
