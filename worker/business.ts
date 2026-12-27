import { purseValueInCopper } from "../shared/coins";
import {
  monthlyNet,
  businessMoney,
  businessFee,
  type BusinessDestination,
  type Business,
  type BusinessRate,
  type BusinessRecord,
} from "../shared/enterprise";
import { populationBoundary } from "./census";
import { characterCommand } from "./characterCommand";
import { ApiError } from "./errors";
import { staleEvent } from "./eventChat";
import { accountPosting, loadAccount } from "./financialAccounts";
import { guard } from "./parties";
import { territoryFlag, type SessionAccess } from "./permissions";
import { primaryPurse } from "./purse";
import type { Row } from "./ruleContext";

export function checkRate(value: BusinessRate) {
  const money = (n: number) =>
    Number.isSafeInteger(n) && n >= 0 && n <= 2000000000;
  if (
    !value ||
    !money(value.gross) ||
    !money(value.costs) ||
    !Number.isInteger(value.share) ||
    value.share < 0 ||
    value.share > 100 ||
    (value.net !== undefined && !money(value.net))
  )
    throw new ApiError(
      400,
      "Use nonnegative amounts up to 10 million gp and a share from 0 to 100.",
    );
  const { gross, costs, share, net } = value;
  return { gross, costs, share, ...(net === undefined ? {} : { net }) };
}

export function closedMonth(now = new Date()) {
  const [y, m] = populationBoundary(now).through.split("-").map(Number);
  return y * 12 + m - 1;
}
export type Deed = {
  id: number;
  character_id: string;
  account_id: string;
  actor_id: string;
  label: string;
  last_month: number;
  owner: string;
  monthly_cp: number;
  rate_id: number;
  terms_json: string;
  revision: number;
  balance: number;
};
const balance = "coalesce(a.gp*200+a.sp*10+a.cp+a.pp*1000,0)";
export const currentSQL = `SELECT b.*,coalesce(json_extract(c.data,'$.name'),'Former character') owner,
 coalesce(a.revision,0) revision,${balance} balance
 FROM enterprise_current b JOIN characters c ON c.id=b.character_id
 LEFT JOIN account_totals a ON a.account_id=b.account_id`;
export const accrued = (d: Deed, through: number) =>
  Math.max(0, through - d.last_month) * d.monthly_cp;

// Settle the old rate through the last closed campaign month before changing
// it or conveying the business. A concurrent close, edit or transfer must retry.
export async function closeBusiness(
  db: D1Database,
  d: Deed,
  through: number,
  now = new Date(),
) {
  const out = guard(
    db,
    "EXISTS(SELECT 1 FROM enterprise_current WHERE id=? AND rate_id=? AND last_month=?)",
    d.id,
    d.rate_id,
    d.last_month,
  );
  if (through <= d.last_month) return out;
  const income = accrued(d, through);
  out.push(
    db
      .prepare("INSERT INTO enterprise_closes VALUES(?,?,?)")
      .bind(d.id, through, income),
  );
  if (income) {
    const acct = await loadAccount(db, d.account_id);
    out.push(
      accountPosting(
        db,
        acct,
        d.actor_id,
        "enterprise:" + d.id + ":" + through,
        "business-month",
        {
          transactions: [
            {
              id: acct.maxId + 1,
              transactionId: crypto.randomUUID(),
              kind: "income",
              category: "income",
              label: "Business proceeds",
              note: d.label,
              timestamp: now.toISOString(),
              gameAction: true,
              coins: {
                pp: 0,
                gp: Math.floor(income / 200),
                sp: Math.floor((income % 200) / 10),
                cp: income % 10,
              },
            },
          ],
        },
      ),
    );
  }
  return out;
}
export async function settleEnterprises(db: D1Database, now: Date) {
  const month = closedMonth(now);
  const due = await db
    .prepare(
      currentSQL +
        " WHERE b.last_month<? AND b.monthly_cp>0 ORDER BY b.last_month,b.id LIMIT 50",
    )
    .bind(month)
    .all<Deed>();
  let failed = 0;
  for (const d of due.results) {
    try {
      await db.batch(await closeBusiness(db, d, month, now));
    } catch {
      failed++;
    }
  }
  return failed;
}

// The latest deed on an account controls collection. A sale normally opens
// a fresh account so the seller retains their local claim to prior earnings.
const accountSQL = `SELECT d.id,d.account_id,d.label name,d.place,x.code,s.cell_key cell,d.terms,
 b.id IS NULL former,coalesce(b.monthly_cp,0) monthly,coalesce(a.revision,0) revision,${balance} balance,
 EXISTS(SELECT 1 FROM geo_presence p WHERE p.character_id=d.character_id AND p.hex_id=x.id) here
 FROM enterprise_deeds d LEFT JOIN geo_sites s ON s.id=d.site_id JOIN geo_hexes x ON x.id=coalesce(d.hex_id,s.hex_id)
 LEFT JOIN enterprise_current b ON b.id=d.id LEFT JOIN account_totals a ON a.account_id=d.account_id
 WHERE d.character_id=? AND NOT EXISTS(SELECT 1 FROM enterprise_deeds n WHERE n.account_id=d.account_id AND n.id>d.id)`;
const ownedTreasuries = `SELECT t.account_id id,coalesce(json_extract(t.data,'$.name'),t.territory_id) name FROM treasury_access t WHERE t.character_id=? AND t.permission='owner' AND NOT EXISTS(SELECT 1 FROM geo_paused_holdings h WHERE h.territory_id=t.territory_id)`;
function denominations(cp: number) {
  return {
    pp: 0,
    gp: Math.floor(cp / 200),
    sp: Math.floor((cp % 200) / 10),
    cp: cp % 10,
  };
}
export async function customBusiness(
  access: SessionAccess,
  input: Row,
  terms = "Granted by DM",
) {
  const { db, player, target } = access,
    characterId = target.id;
  if (player.role !== "dm")
    throw new ApiError(403, "Only the DM can grant a business.");
  if (
    typeof input.code !== "string" ||
    typeof input.name !== "string" ||
    typeof input.place !== "string"
  )
    throw new ApiError(400, "Check the business details.");
  const code = input.code.trim().toUpperCase(),
    name = input.name.trim(),
    place = input.place.trim(),
    monthly = input.monthly;
  if (
    !name ||
    name.length > 100 ||
    place.length > 100 ||
    /[\x00-\x1f\x7f]/.test(name + place)
  )
    throw new ApiError(
      400,
      "Use a business name and an optional place of up to 100 characters each.",
    );
  const rate = checkRate({
    gross: monthly,
    costs: 0,
    share: 100,
    net: monthly,
  });
  const hex = await db
    .prepare("SELECT id FROM geo_hexes WHERE region_id='damocles' AND code=?")
    .bind(code)
    .first<{ id: string }>();
  if (!hex) throw new ApiError(400, "Choose an existing regional hex.");
  const account = crypto.randomUUID(),
    start = closedMonth() + 1;
  const statements = guard(
    db,
    "EXISTS(SELECT 1 FROM notice_owners o JOIN players p ON p.id=o.player_id WHERE o.character_id=? AND p.role='player')",
    characterId,
  );
  statements.push(
    db
      .prepare(
        "INSERT INTO finance_accounts(id,kind,entity_id,label) VALUES(?,'enterprise',?,?)",
      )
      .bind(account, account, name),
    db
      .prepare(
        "INSERT INTO enterprise_deeds(service_id,account_id,character_id,actor_id,terms,label,place,trade,settlement,start_month,hex_id) VALUES(?,?,?,?,?,?,?,'Custom','',?,?)",
      )
      .bind(
        account,
        account,
        characterId,
        player.id,
        terms,
        name,
        place,
        start,
        hex.id,
      ),
    db
      .prepare(
        "INSERT INTO enterprise_rates(deed_id,actor_id,monthly_cp,terms_json,effective_month) VALUES((SELECT id FROM enterprise_deeds WHERE account_id=?),?,?,?,?)",
      )
      .bind(account, player.id, monthly, JSON.stringify(rate), start),
  );
  return { name, place, code, monthly, start, statements };
}

export async function businessAction(access: SessionAccess, input: Row) {
  const { db, action, player } = access;
  if (action === "business.register") {
    const rows = await db
      .prepare(
        `SELECT d.*,x.code FROM (${currentSQL}) d
       LEFT JOIN geo_sites s ON s.id=d.site_id JOIN geo_hexes x ON x.id=coalesce(d.hex_id,s.hex_id)
       ORDER BY d.place,d.label,d.id`,
      )
      .all<
        Deed & {
          trade: string;
          settlement: string;
          place: string;
          code: string;
        }
      >();
    const records: BusinessRecord[] = rows.results.map((d) => ({
      id: d.id,
      owner: d.owner,
      characterId: d.character_id,
      name: d.label,
      place: d.place ? d.place + " · " + d.code : d.code,
      rate: JSON.parse(d.terms_json),
      trade: d.trade,
      settlement: d.settlement,
      revision: d.rate_id,
      balance: d.balance,
    }));
    const owners = await db
      .prepare(
        "SELECT o.character_id id,o.name || CASE WHEN count(*) OVER(PARTITION BY o.name COLLATE NOCASE)>1 THEN ' · ' || coalesce(nullif(trim(json_extract(p.data,'$.displayName')),''),o.player_id) ELSE '' END name FROM notice_owners o JOIN players p ON p.id=o.player_id WHERE p.role='player' ORDER BY o.name COLLATE NOCASE,o.character_id",
      )
      .all<{ id: string; name: string }>();
    return { ok: true, records, owners: owners.results };
  }
  const characterId = access.target.id;
  if (action === "business.list") {
    const rows = await db
      .prepare(accountSQL + " ORDER BY d.place,d.label,d.id")
      .bind(characterId)
      .all<Business & { account_id: string }>();
    const businesses = rows.results
      .filter((b) => !b.former || b.balance)
      .map(({ account_id, ...b }) => ({
        ...b,
        former: !!b.former,
        here: !!b.here,
        cell: b.cell ?? undefined,
      }));
    const treasuries =
      businesses.length && territoryFlag(player)
        ? (
            await db
              .prepare(ownedTreasuries + " ORDER BY name")
              .bind(characterId)
              .all<BusinessDestination>()
          ).results
        : [];
    return { ok: true, characterId, businesses, treasuries };
  }
  return characterCommand(
    access,
    input,
    async (hash) => {
      if (action === "business.grant") {
        const { monthly, statements } = await customBusiness(access, input);
        return { result: { monthly }, statements };
      }

      if (action === "business.update") {
        const d = await db
          .prepare(
            currentSQL + " WHERE b.id=? AND b.character_id=? AND b.rate_id=?",
          )
          .bind(input.id, characterId, input.revision)
          .first<Deed>();
        if (!d) throw staleEvent();
        const rate = checkRate(input.rate),
          monthly = monthlyNet(rate),
          month = closedMonth();
        const statements = await closeBusiness(db, d, month);
        statements.push(
          db
            .prepare(
              "INSERT INTO enterprise_rates(deed_id,actor_id,monthly_cp,terms_json,effective_month) VALUES(?,?,?,?,?)",
            )
            .bind(d.id, player.id, monthly, JSON.stringify(rate), month + 1),
        );
        return { statements, result: { monthly } };
      }
      if (action !== "business.collect")
        throw new ApiError(400, "Unknown business action.");
      const row = await db
        .prepare(accountSQL + " AND d.id=?")
        .bind(characterId, input.id)
        .first<Row>();
      const send = input.destination !== undefined;
      if (!row || (!send && !row.here))
        throw new ApiError(
          403,
          "Visit the business’s regional hex to collect proceeds.",
        );
      const account = await loadAccount(db, row.account_id);
      const available = purseValueInCopper(account.balance);
      const amount = input.amount;
      if (
        !Number.isSafeInteger(amount) ||
        amount <= 0 ||
        amount > available ||
        (!send && amount !== available) ||
        account.revision !== input.revision
      )
        throw staleEvent();
      const fee = send ? businessFee(amount) : 0;
      const collected = amount - fee;
      if (collected <= 0)
        throw new ApiError(400, "Choose an amount greater than the fee.");
      const ownerCheck =
        accountSQL +
        " AND d.id=?" +
        (send
          ? ""
          : " AND EXISTS(SELECT 1 FROM geo_presence p WHERE p.character_id=d.character_id AND p.hex_id=x.id)");
      const statements = guard(
        db,
        "EXISTS(" + ownerCheck + ")",
        characterId,
        row.id,
      );
      let destination;
      if (!send || input.destination === "purse") {
        destination = await primaryPurse(access);
      } else {
        const allowed = ownedTreasuries + " AND t.account_id=?";
        if (
          !territoryFlag(player) ||
          typeof input.destination !== "string" ||
          !(await db
            .prepare(allowed)
            .bind(characterId, input.destination)
            .first())
        )
          throw new ApiError(403, "Choose one of your active treasuries.");
        statements.push(
          ...guard(
            db,
            "EXISTS(" + allowed + ")",
            characterId,
            input.destination,
          ),
        );
        destination = await loadAccount(db, input.destination);
      }
      const transferId = crypto.randomUUID();
      const coins = send ? denominations(collected) : account.balance;
      const note =
        row.name +
        " · " +
        row.code +
        (send
          ? " · " +
            businessMoney(amount) +
            " sent · " +
            businessMoney(fee) +
            " fee"
          : "");
      // Make change at the business so the receiving account gets only the net coins.
      // Both the fee and the balanced transfer share one atomic command receipt.
      let source = account;
      if (send) {
        const left = denominations(available - amount);
        const balance = {
          pp: 0,
          gp: left.gp + coins.gp,
          sp: left.sp + coins.sp,
          cp: left.cp + coins.cp,
        };
        statements.push(
          accountPosting(
            db,
            account,
            player.id,
            "business-fee:" + input.commandId,
            hash,
            {
              transactions: [
                {
                  id: account.maxId + 1,
                  transactionId: crypto.randomUUID(),
                  kind: "expense",
                  gameAction: true,
                  category: "transfer",
                  timestamp: new Date().toISOString(),
                  label: "Business transfer fee",
                  note,
                  coins: {
                    pp: -account.balance.pp,
                    gp: balance.gp - account.balance.gp,
                    sp: balance.sp - account.balance.sp,
                    cp: balance.cp - account.balance.cp,
                  },
                },
              ],
            },
          ),
        );
        source = {
          ...account,
          balance,
          maxId: account.maxId + 1,
          revision: account.revision + 1,
        };
      }
      return {
        result: { collected, ...(send ? { fee } : {}) },
        statements: [
          ...statements,
          accountPosting(
            db,
            destination,
            player.id,
            "business:" + input.commandId,
            hash,
            {
              transactions: [
                {
                  id: destination.maxId + 1,
                  transactionId: transferId,
                  transferId,
                  kind: "income",
                  gameAction: true,
                  category: "transfer",
                  timestamp: new Date().toISOString(),
                  label: "Business proceeds",
                  note,
                  coins,
                },
              ],
            },
            source,
            {
              id: source.maxId + 1,
              label: send ? "Sent to owner" : "Collected by owner",
              transferId,
            },
          ),
        ],
      };
    },
    "This business changed. Refresh before trying again.",
  );
}
