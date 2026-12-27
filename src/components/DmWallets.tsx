import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type {
  LedgerFilter,
  WalletOverview,
  TreasuryOverview,
} from "../../shared/ledger";
import { denominations } from "../../shared/obligations";
import type { CoinBalances, CoinType } from "../../shared/coins";
import { formatLedgerDate } from "../app/core";
import type { Transaction } from "../app/wallet";
import type { WalletBook } from "../app/useDatabaseWallet";
import { getSessionToken, postSheetAction } from "../google-sheets-api";
import { FullLedgerModal } from "./WalletViews";

import { FinancialRequests } from "./FinancialRequests";
import "./DmWallets.css";

type Page = Pick<
  WalletOverview,
  "accountId" | "characterId" | "version" | "total"
> & {
  balance: CoinBalances;
  page: number;
  pageSize: number;
  transactions: Transaction[];
};
function coins(balance: CoinBalances) {
  return denominations
    .map((c) => balance[c].toLocaleString() + " " + c)
    .join(" · ");
}
function target(w: WalletOverview) {
  return {
    characterId: w.characterId,
    accountId: w.accountId,
    version: w.version,
  };
}
function message(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Could not verify the wallet.";
}
export function DmWallets({
  onChange,
  characterId,
  compact = false,
}: {
  characterId?: string;
  compact?: boolean;
  onChange?: (result: WalletBook) => void;
}) {
  const title = useId();
  const session = getSessionToken();
  const [bills, showBills] = useState("");
  const [openOnly, filterOpen] = useState(false);
  const [page, go] = useState(0);
  const pageSize = 12;
  const generation = useRef(0);
  const [retry, setRetry] = useState(0);
  const [wallets, setWallets] = useState<WalletOverview[]>([]);
  const [review, setReview] = useState<{
    wallet: WalletOverview;
    first: Page;
    treasury?: TreasuryOverview;
  }>();
  const [editing, setEditing] = useState("");
  const [query, setQuery] = useState("");
  const filtered = wallets.filter(
    (w) =>
      (!openOnly || w.openObligations > 0) &&
      [
        w.name,
        w.playerName,
        w.characterId,
        ...w.treasuries.map((t) => t.name),
      ].some((text) => text.toLowerCase().includes(query.trim().toLowerCase())),
  );
  const start =
    Math.min(page, Math.max(0, Math.ceil(filtered.length / pageSize) - 1)) *
    pageSize;
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const current = (n: number) =>
    generation.current === n && getSessionToken() === session;
  const refresh = () => setRetry((n) => n + 1);
  useEffect(() => {
    const n = ++generation.current;
    setReview(undefined);
    setEditing("");
    showBills("");
    setWallets([]);
    setBusy(true);
    setError("");
    setSuccess("");
    void postSheetAction("finance.wallets", { characterId })
      .then(
        (result) => {
          if (current(n)) setWallets(result.wallets);
        },
        (e) => {
          if (current(n)) setError(message(e));
        },
      )
      .finally(() => {
        if (current(n)) setBusy(false);
      });
    return () => {
      generation.current++;
    };
  }, [session, retry, characterId]);

  useEffect(() => {
    const changed = (e: Event) => {
      const row = (e as CustomEvent<WalletOverview>).detail;
      if (row && session === getSessionToken()) {
        setWallets((list) =>
          list.map((w) => (w.accountId === row.accountId ? row : w)),
        );
        setEditing((id) =>
          id === row.accountId || row.treasuries.some((t) => t.accountId === id)
            ? ""
            : id,
        );
        setReview((old) =>
          old?.wallet.accountId === row.accountId ? undefined : old,
        );
      }
    };
    window.addEventListener("pcm-finance-changed", changed);
    return () => window.removeEventListener("pcm-finance-changed", changed);
  }, [session]);

  async function history(
    w: WalletOverview,
    page: number,
    filter?: LedgerFilter,
    treasury?: TreasuryOverview,
  ): Promise<Page> {
    const n = generation.current;
    if (!current(n)) throw Error("Session changed.");
    if (treasury) {
      const ledger = await postSheetAction("finance.treasuryHistory", {
        characterId: w.characterId,
        treasuryAccountId: treasury.accountId,
        revision: treasury.revision,
        page,
        filter,
      });
      if (!current(n)) throw Error("Session changed.");
      return {
        ...ledger,
        accountId: treasury.accountId,
        version: ledger.revision,
        balance: treasury.balance,
        transactions: ledger.transactions.map((t) => ({
          ...t,
          timestamp: formatLedgerDate(t.timestamp) || t.timestamp,
        })),
      };
    }
    // An unopened legacy purse may contain funds. Initialize once for inspection
    // without running scheduled payments, even for the DM's own character.
    const result =
      w.balance === null
        ? await postSheetAction("finance.open", {
            characterId: w.characterId,
            accountId: w.accountId,
            collect: false,
          })
        : await postSheetAction("finance.history", {
            ...target(w),
            page,
            filter,
          });
    if (
      !current(n) ||
      result.accountId !== w.accountId ||
      result.version !== w.version ||
      result.page !== page
    )
      throw Error("Wallet changed. Refresh wallets.");
    return {
      ...result,
      transactions: result.transactions.map((t) => ({
        ...t,
        timestamp: formatLedgerDate(t.timestamp) || t.timestamp,
      })),
    };
  }
  function update(w: WalletOverview, result: Page) {
    const updated = {
      ...w,
      balance: result.balance,
      version: result.version,
      total: result.total,
    };
    if (updated.version !== w.version || !w.balance)
      window.dispatchEvent(
        new CustomEvent("pcm-finance-changed", { detail: updated }),
      );
    else
      setWallets((rows) =>
        rows.map((row) => (row.accountId === w.accountId ? updated : row)),
      );
    return updated;
  }
  async function inspect(w: WalletOverview, treasury?: TreasuryOverview) {
    const n = generation.current;
    if (busy || !current(n)) return;
    setBusy(true);
    setError("");
    setSuccess("");
    setEditing("");
    try {
      const first = await history(w, 0, undefined, treasury);
      if (current(n))
        setReview({ wallet: treasury ? w : update(w, first), first, treasury });
    } catch (e) {
      if (current(n)) setError(message(e));
    } finally {
      if (current(n)) setBusy(false);
    }
  }
  async function adjust(
    e: FormEvent<HTMLFormElement>,
    w: WalletOverview,
    treasury?: TreasuryOverview,
  ) {
    e.preventDefault();
    const n = generation.current;
    const balance = treasury?.balance ?? w.balance;
    if (!current(n) || busy || !balance) return;
    const data = new FormData(e.currentTarget);
    const amount = Number(data.get("amount"));
    const coin = data.get("coin") as CoinType;
    const direction = data.get("direction");
    const debit = direction === "debit";
    const reason = String(data.get("reason") || "").trim();
    setError("");
    setSuccess("");
    if (!reason) return setError("Enter a reason for the player.");
    if (!Number.isSafeInteger(amount) || amount < 1)
      return setError("Enter a whole number of coins.");
    if (debit && amount > balance[coin])
      return setError(
        "This wallet lacks enough " + coin + ". Adjustments use exact coins.",
      );
    const change =
      (debit ? "Remove " : "Add ") +
      amount +
      " " +
      coin +
      (debit ? " from " : " to ") +
      (treasury ? treasury.name + " treasury · " : "") +
      w.name +
      " (" +
      w.playerName +
      ")";
    if (
      !window.confirm(
        change +
          "?\n" +
          reason +
          "\nNew " +
          coin +
          " balance: " +
          (balance[coin] + (debit ? -amount : amount)),
      )
    )
      return;
    setBusy(true);
    try {
      if (treasury) {
        const saved = await postSheetAction("finance.adjustTreasury", {
          characterId: w.characterId,
          ownerId: w.playerId,
          treasuryAccountId: treasury.accountId,
          territoryId: treasury.territoryId,
          treasuryName: treasury.name,
          revision: treasury.revision,
          amount,
          coin,
          reason,
          direction: debit ? "debit" : "credit",
        });
        if (!current(n)) return;
        const {
          wallets: [fresh],
        } = await postSheetAction("finance.wallets", {
          characterId: w.characterId,
        });
        if (!current(n)) return;
        if (
          !fresh ||
          fresh.playerId !== w.playerId ||
          !fresh.treasuries.some(
            (t) =>
              t.accountId === treasury.accountId &&
              t.revision >= saved.revision,
          )
        )
          throw Error("Check the treasury ledger for this adjustment.");
        window.dispatchEvent(
          new CustomEvent("pcm-finance-changed", { detail: fresh }),
        );
        setSuccess("Adjustment recorded for " + treasury.name + " treasury.");
        return;
      }
      const result = await postSheetAction("finance.post", {
        ...target(w),
        ownerId: w.playerId,
        kind: "adjust",
        direction: debit ? "debit" : "credit",
        amount,
        coin,
        reason,
      });
      if (!current(n)) return;
      if (result.accountId !== w.accountId || result.version <= w.version)
        throw Error("Could not confirm this adjustment.");
      update(w, result);
      setEditing("");
      setSuccess("Adjustment recorded for " + w.name + ".");
      onChange?.(result);
    } catch (e) {
      if (current(n)) {
        setEditing("");
        setError(
          message(e) + " Refresh wallets and check the ledger before retrying.",
        );
      }
    } finally {
      if (current(n)) setBusy(false);
    }
  }
  return (
    <section
      className={
        "ornamental-card dm-wallets" + (compact ? " dm-wallets-compact" : "")
      }
      aria-labelledby={title}
    >
      <header>
        <h2 id={title}>
          {characterId ? "Purse and treasuries" : "Character wallets"}
        </h2>
        <button
          type="button"
          className="secondary-action"
          disabled={busy}
          onClick={refresh}
        >
          Refresh wallets
        </button>
      </header>
      {!characterId && wallets.length > 0 && (
        <input
          type="search"
          aria-label="Find character or player"
          placeholder="Find a player, character or treasury"
          value={query}
          disabled={busy}
          onChange={(e) => {
            setQuery(e.target.value);
            go(0);
            setEditing("");
          }}
        />
      )}
      {!characterId && wallets.length > 0 && (
        <label className="dm-unsettled">
          <input
            type="checkbox"
            checked={openOnly}
            disabled={busy}
            onChange={(e) => {
              filterOpen(e.target.checked);
              go(0);
              setEditing("");
            }}
          />
          Only characters with open requests or obligations
        </label>
      )}
      {busy && <p role="status">Checking wallets…</p>}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {success && (
        <p role="status" className="form-success">
          {success}
        </p>
      )}
      {!busy && !error && !wallets.length && <p>No active characters.</p>}
      {wallets.length > 0 && !filtered.length && <p>No matching characters.</p>}
      {filtered.slice(start, start + pageSize).map((w) => (
        <section
          key={w.accountId}
          className="dm-financial-record"
          aria-label={w.name + " finances"}
        >
          {(
            [undefined, ...w.treasuries] as (TreasuryOverview | undefined)[]
          ).map((treasury) => {
            const id = treasury?.accountId ?? w.accountId;
            const balance = treasury?.balance ?? w.balance;
            const total = treasury?.total ?? w.total;
            return (
              <div
                key={id}
                className={
                  "dm-wallet-row" + (treasury ? " dm-treasury-row" : "")
                }
              >
                <div>
                  <strong>
                    {treasury ? treasury.name + " treasury" : w.name}
                  </strong>
                  <small>
                    {treasury
                      ? w.name + " · " + treasury.territoryId
                      : w.playerName + " · " + w.characterId}
                  </small>
                </div>
                <div>
                  {balance ? coins(balance) : "Unopened wallet"}
                  <small>
                    {balance
                      ? total + (total === 1 ? " entry" : " entries")
                      : "Open to load existing records"}
                  </small>
                </div>
                <div className="dm-wallet-actions">
                  <button
                    className="secondary-action"
                    disabled={busy}
                    type="button"
                    onClick={() => void inspect(w, treasury)}
                  >
                    {balance ? "View ledger" : "Open wallet"}
                  </button>
                  {balance && (
                    <button
                      className="secondary-action"
                      type="button"
                      disabled={busy}
                      aria-expanded={editing === id}
                      onClick={() => {
                        setEditing(editing === id ? "" : id);
                        setError("");
                        setSuccess("");
                      }}
                    >
                      {editing === id ? "Cancel" : "Adjust"}
                    </button>
                  )}
                </div>
                {editing === id && (
                  <form onSubmit={(e) => void adjust(e, w, treasury)}>
                    <label>
                      Action
                      <select name="direction" disabled={busy}>
                        <option value="credit">Add coins</option>
                        <option value="debit">Remove coins</option>
                      </select>
                    </label>
                    <label>
                      Amount
                      <input
                        name="amount"
                        type="number"
                        min="1"
                        step="1"
                        required
                        disabled={busy}
                      />
                    </label>
                    <label>
                      Coin
                      <select name="coin" defaultValue="gp" disabled={busy}>
                        {denominations.map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Reason visible to player
                      <input
                        name="reason"
                        maxLength={500}
                        required
                        disabled={busy}
                      />
                    </label>
                    <button className="primary-action" disabled={busy}>
                      Review adjustment
                    </button>
                  </form>
                )}
              </div>
            );
          })}
          {w.balance && (
            <button
              type="button"
              className="secondary-action dm-bills-toggle"
              aria-expanded={bills === w.accountId}
              disabled={busy}
              onClick={() =>
                showBills(bills === w.accountId ? "" : w.accountId)
              }
            >
              {bills === w.accountId
                ? "Close requests"
                : "Requests and obligations · " + w.openObligations + " open"}
            </button>
          )}
          {bills === w.accountId && (
            <FinancialRequests characterId={w.characterId} name={w.name} />
          )}
        </section>
      ))}
      {filtered.length > pageSize && (
        <div className="dm-wallet-actions">
          <button
            className="secondary-action"
            type="button"
            disabled={busy || start === 0}
            onClick={() => {
              go(start / pageSize - 1);
              setEditing("");
            }}
          >
            Previous
          </button>
          <span>
            {start + 1}–{Math.min(filtered.length, start + pageSize)} of{" "}
            {filtered.length}
          </span>
          <button
            className="secondary-action"
            type="button"
            disabled={busy || start + pageSize >= filtered.length}
            onClick={() => {
              go(start / pageSize + 1);
              setEditing("");
            }}
          >
            Next
          </button>
        </div>
      )}
      {review && (
        <FullLedgerModal
          review={{
            character: review.wallet.name,
            account: review.treasury
              ? review.treasury.name + " treasury"
              : "Available Purse",
            name: review.treasury
              ? review.treasury.name + " treasury · " + review.wallet.name
              : review.wallet.name,
            summary:
              review.wallet.playerName + " · " + coins(review.first.balance),
          }}
          transactions={review.first.transactions}
          history={{
            key: review.first.accountId,
            total: review.first.total,
            pageSize: review.first.pageSize,
            load: async (page) =>
              page
                ? (
                    await history(
                      review.wallet,
                      page,
                      undefined,
                      review.treasury,
                    )
                  ).transactions
                : review.first.transactions,
            search: (page, filter) =>
              history(review.wallet, page, filter, review.treasury),
            refresh,
            canReverseTransfer: () => false,
          }}
          onClose={() => setReview(undefined)}
        />
      )}
    </section>
  );
}
