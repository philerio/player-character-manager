import { CharacterOptions } from "./CharacterOptions";
import type { ObligationDecision } from "../../shared/apiTypes";
import { useState, useEffect, type FormEvent } from "react";
import {
  denominations,
  utcToday,
  type Obligation,
  type ObligationHistory,
  type ObligationEvent,
} from "../../shared/obligations";
import { permitsTransfer } from "../../shared/accounts";
import type { CoinBalances } from "../../shared/coins";
import type {
  Requests,
  Payments,
  TreasuryControls,
} from "../app/useDatabaseWallet";
import type { DelegateOption } from "./Treasury";
import { formatLedgerDate } from "../app/core";

export type ObligationProps = {
  payments: Payments;
  requests: Requests;
  accounts: TreasuryControls["accounts"];
  recipients: DelegateOption[];
  busy: boolean;
  error: string;
};
const activity: Record<ObligationEvent["kind"], string> = {
  request: "Requested",
  approve: "Approved",
  reject: "Declined",
  cancel: "Cancelled",
  release: "Balance forgiven",
  schedule: "Scheduled",
  unschedule: "Schedule cancelled",
  pay: "Paid",
  scheduled: "Scheduled payment made",
};
const money = (coins: CoinBalances) =>
  denominations
    .filter((c) => coins[c])
    .map((c) => coins[c].toLocaleString() + " " + c)
    .join(", ") || "0 coins";
function CoinFields({ limit }: { limit?: CoinBalances }) {
  return (
    <fieldset className="transfer-coins">
      {denominations.map((c) => (
        <label key={c}>
          {c.toUpperCase()}
          <input
            type="number"
            min={0}
            max={limit?.[c]}
            defaultValue={limit?.[c]}
            name={c}
            step={1}
            placeholder="0"
          />
        </label>
      ))}
    </fieldset>
  );
}
function values(data: FormData) {
  const coins = { pp: 0, gp: 0, sp: 0, cp: 0 };
  for (const c of denominations) coins[c] = Number(data.get(c));
  return coins;
}
export function NewRequest({
  payments,
  requests,
  recipients,
  busy,
  done,
}: ObligationProps & { done: () => void }) {
  const [target, choose] = useState("");
  const [checking, check] = useState(false);
  const [error, fail] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (checking || busy) return;
    const data = new FormData(e.currentTarget),
      coins = values(data);
    const description = String(data.get("description")).trim(),
      dueDate = String(data.get("dueDate")) || null;
    if (!description || !denominations.some((c) => coins[c])) {
      fail("Enter a reason and at least one coin.");
      return;
    }
    check(true);
    fail("");
    try {
      const recipient = await payments.resolve(
        target === "code"
          ? { code: String(data.get("code")).trim().toLowerCase() }
          : { recipientCharacterId: target.slice(3) },
      );
      if (recipient.id === payments.purse.id)
        throw Error("Choose a different payer.");
      if (
        window.confirm(
          "Request " +
            money(coins) +
            " from " +
            recipient.name +
            " for " +
            description +
            "?" +
            (dueDate ? " Due " + dueDate + "." : "") +
            " They can approve or decline.",
        )
      ) {
        if (
          await requests.act({
            kind: "request",
            debtorId: recipient.id,
            debtorName: recipient.name,
            coins,
            description,
            dueDate,
          })
        )
          done();
      }
    } catch (e) {
      fail(e instanceof Error ? e.message : "Unable to verify the payer.");
    } finally {
      check(false);
    }
  }
  return (
    <form onSubmit={submit} aria-label="New payment request">
      <fieldset disabled={busy || checking}>
        <label>
          Request from
          <select
            value={target}
            onChange={(e) => choose(e.target.value)}
            required
          >
            <option value="">Choose payer</option>
            <option value="code">Enter wallet code</option>
            <CharacterOptions characters={recipients} prefix="pc:" />
          </select>
        </label>
        {target === "code" && (
          <label>
            Payer wallet code
            <input name="code" required autoComplete="off" />
          </label>
        )}
        <label>
          Reason
          <input name="description" maxLength={240} required />
        </label>
        <label>
          Due date (optional)
          <input type="date" name="dueDate" />
        </label>
        <CoinFields />
      </fieldset>
      <small>
        Use exact coins. The due date is a reminder and never authorizes
        payment.
      </small>
      {error && <p role="alert">{error}</p>}
      <button className="primary-button" disabled={busy || checking}>
        Request payment
      </button>
    </form>
  );
}
export function History({
  requests,
  id,
}: {
  requests: Pick<Requests, "history">;
  id: string;
}) {
  const [data, set] = useState<ObligationHistory>();
  const [busy, wait] = useState(false),
    [error, fail] = useState("");
  async function load(page: number) {
    wait(true);
    fail("");
    try {
      set(await requests.history(id, page));
    } catch {
      fail("Could not load payment history.");
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <button
        className="secondary-action"
        disabled={busy}
        onClick={() => (data ? set(undefined) : void load(0))}
      >
        {data ? "Hide history" : "History"}
      </button>
      {error && <p role="alert">{error}</p>}
      {data && (
        <div>
          <ol>
            {data.events.map((e) => (
              <li key={e.revision}>
                {activity[e.kind]} {e.paid && money(e.paid)}
                {e.scheduledFor && " for " + e.scheduledFor}
                {e.transferId && " / " + e.transferId.slice(0, 8)}{" "}
                <small>{formatLedgerDate(e.createdAt)}</small>
              </li>
            ))}
          </ol>
          {!!data.page && (
            <button disabled={busy} onClick={() => void load(data.page - 1)}>
              Newer
            </button>
          )}
          {data.more && (
            <button disabled={busy} onClick={() => void load(data.page + 1)}>
              Older
            </button>
          )}
        </div>
      )}
    </>
  );
}
export function ObligationItem({
  inlineConfirm,
  item: o,
  canSchedule,
  requests,
  payments,
  accounts,
  busy,
}: Pick<ObligationProps, "accounts" | "busy"> & {
  item: Obligation;
  canSchedule: boolean;
  requests: Pick<Requests, "act" | "history">;
  payments: Pick<Payments, "purse">;
  inlineConfirm?: boolean;
}) {
  const [pending, confirmDecision] = useState<{
    decision: ObligationDecision;
    question: string;
  }>();
  const [form, open] = useState<"pay" | "schedule" | null>(null);
  const [error, fail] = useState("");
  const [sourceId, choose] = useState(payments.purse.id);
  const sources = [
    { ...payments.purse, name: "Personal purse" },
    ...accounts
      .filter((a) =>
        o.ruling
          ? a.access.permission === "owner"
          : permitsTransfer(a.access.permission, "withdraw"),
      )
      .map((a) => ({ ...a, name: a.access.name + " treasury" })),
  ];
  const source = sources.find((a) => a.id === sourceId);
  const active = o.status === "open" || o.status === "pending";
  const overdue = active && o.dueDate && o.dueDate < utcToday();
  const amount = money(o.remaining);
  const context =
    amount +
    " " +
    (o.owed ? "to " : "from ") +
    o.party +
    " for " +
    o.description;
  async function act(decision: ObligationDecision, question: string) {
    if (busy) return;
    if (inlineConfirm) {
      confirmDecision({ decision, question });
      return;
    }
    if (window.confirm(question))
      await requests.act({
        ...decision,
        obligationId: o.id,
        revision: o.revision,
      });
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    if (form === "schedule") {
      const date = String(data.get("date"));
      void act(
        { kind: "schedule", date },
        "Authorize one payment of " +
          context +
          " from your personal purse on or after " +
          date +
          " UTC? It runs when you open or refresh this wallet and have the exact coins.",
      );
    } else if (source) {
      const coins = o.ruling ? o.remaining : values(data);
      if (
        !denominations.some((c) => coins[c]) ||
        denominations.some((c) => coins[c] > source.balance[c])
      ) {
        fail(
          o.ruling
            ? "Insufficient coins in this account. Choose a funded purse or treasury."
            : "Enter a positive payment using available coins.",
        );
        return;
      }
      fail("");
      void act(
        {
          kind: "pay",
          sourceId,
          sourceRevision: source.revision,
          coins,
          party: o.party,
        },
        "Pay " +
          money(coins) +
          " from " +
          source.name +
          (o.removed ? " out of play" : " to " + o.party) +
          " for " +
          o.description +
          (o.training
            ? "? Training payments are nonrefundable."
            : "? Returning funds requires a new transfer."),
      );
    }
  }
  return (
    <article>
      <div className="request-line">
        <strong>{o.description}</strong>
        <span>
          {o.status === "pending"
            ? "Awaiting approval"
            : o.status === "open"
              ? o.owed
                ? "You owe"
                : "Owed to you"
              : activity[
                  o.status === "rejected"
                    ? "reject"
                    : o.status === "released"
                      ? "release"
                      : o.status === "cancelled"
                        ? "cancel"
                        : "pay"
                ]}
        </span>
      </div>
      <p>
        {o.removed
          ? "Payments leave play"
          : (o.owed ? "From " : "To ") + o.party}{" "}
        &middot; Requested {money(o.requested)}
        {o.status === "open" && <strong> &middot; Outstanding {amount}</strong>}
        {o.status === "released" && " · Forgiven " + amount}
      </p>
      <small>
        {formatLedgerDate(o.createdAt)}
        {o.dueDate && (
          <span className={overdue ? "form-error" : ""}>
            {" "}
            &middot; {overdue ? "Overdue since " : "Due "}
            {o.dueDate}
          </span>
        )}
        {o.scheduledFor && " · Scheduled " + o.scheduledFor + " UTC"}
      </small>
      {pending ? (
        <div
          className="notice-confirm"
          role="group"
          aria-label="Confirm decision"
        >
          <p>{pending.question}</p>
          <div className="request-actions">
            <button
              disabled={busy}
              type="button"
              onClick={() => confirmDecision(undefined)}
            >
              Back
            </button>
            <button
              disabled={busy}
              type="button"
              className="primary-button"
              onClick={() =>
                void requests.act({
                  ...pending.decision,
                  obligationId: o.id,
                  revision: o.revision,
                })
              }
            >
              {pending.decision.kind === "pay"
                ? "Confirm payment"
                : "Confirm decision"}
            </button>
          </div>
        </div>
      ) : (
        <div className="request-actions">
          {o.status === "pending" &&
            (o.owed ? (
              <>
                <button
                  disabled={busy}
                  onClick={() =>
                    void act(
                      { kind: "approve" },
                      "Accept the debt of " + context + "? No coins will move.",
                    )
                  }
                >
                  Approve
                </button>
                <button
                  disabled={busy}
                  onClick={() =>
                    void act(
                      { kind: "reject" },
                      "Decline the request from " +
                        o.party +
                        " for " +
                        amount +
                        "?",
                    )
                  }
                >
                  Decline
                </button>
              </>
            ) : (
              <button
                disabled={busy}
                onClick={() =>
                  void act(
                    { kind: "cancel" },
                    "Cancel the request for " + context + "?",
                  )
                }
              >
                Cancel request
              </button>
            ))}
          {o.status === "open" &&
            (!o.owed && o.ruling ? (
              <small>Ruling · Awaiting payment</small>
            ) : !o.owed && o.training ? (
              <small>
                Only the DM can cancel this bill from the student's training
                record.
              </small>
            ) : !o.owed ? (
              <button
                disabled={busy}
                onClick={() =>
                  void act(
                    { kind: "release" },
                    "Forgive the remaining " +
                      context +
                      "? This permanently closes the debt without payment.",
                  )
                }
              >
                Forgive balance
              </button>
            ) : o.scheduledFor ? (
              <button
                disabled={busy}
                onClick={() =>
                  void act(
                    { kind: "unschedule" },
                    "Cancel the scheduled payment? The debt stays open.",
                  )
                }
              >
                Cancel schedule
              </button>
            ) : (
              <>
                <button
                  disabled={busy}
                  onClick={() => open(form === "pay" ? null : "pay")}
                >
                  {form === "pay" ? "Close payment" : "Pay"}
                </button>
                {canSchedule && !o.ruling && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      open(form === "schedule" ? null : "schedule")
                    }
                  >
                    {form === "schedule" ? "Close schedule" : "Schedule"}
                  </button>
                )}
              </>
            ))}
          <History id={o.id} requests={requests} />
        </div>
      )}
      {!pending && form && (
        <form key={form} onSubmit={submit}>
          {form === "schedule" ? (
            <>
              <label>
                Payment date (UTC)
                <input
                  type="date"
                  name="date"
                  min={new Date(Date.now() + 86400000)
                    .toISOString()
                    .slice(0, 10)}
                  required
                />
              </label>
              <small>
                Pay the full balance from your purse on the first wallet refresh
                on or after this date with sufficient coins. Cancel the schedule
                to pay manually.
              </small>
            </>
          ) : (
            <>
              <label>
                Pay from
                <select
                  value={sourceId}
                  onChange={(e) => choose(e.target.value)}
                >
                  {sources.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <small>
                Available{" "}
                {source ? money(source.balance) : "Account unavailable"}.{" "}
                {o.ruling
                  ? "Full payment of " + amount + " required."
                  : "Reduce the amounts for a partial payment."}
              </small>
              {!o.ruling && <CoinFields limit={o.remaining} />}
              {error && <p role="alert">{error}</p>}
            </>
          )}
          <button
            disabled={busy || (form === "pay" && !source)}
            className="primary-button"
          >
            {form === "pay" ? "Review payment" : "Authorize schedule"}
          </button>
        </form>
      )}
    </article>
  );
}
