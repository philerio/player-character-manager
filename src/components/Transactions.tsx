import {
  startTransition,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  ArrowUpRight,
  ArrowDownLeft,
  ArrowLeftRight,
  ChevronRight,
  ChevronLeft,
  Pencil,
  Trash2,
} from "lucide-react";
import { LedgerTools, LedgerTrace, CategoryField } from "./LedgerTools";
import type { LedgerHistory, TreasuryControls } from "../app/useDatabaseWallet";
import { type Transaction, transactionCoinText } from "../app/wallet";
import { formatLedgerDate } from "../app/core";
import { categories, origins, type LedgerFilter } from "../../shared/ledger";
import {
  type CoinType,
  coinValueInCopper,
  purseValueInCopper,
} from "../../shared/coins";
import { formatCoins, denominations } from "../../shared/moneychanger";
import type { WalletCorrection } from "../../shared/apiTypes";

function source(item: Transaction) {
  if (item.reversed) return "Corrected";
  if (item.reverses != null) return "Correction";
  if (item.transferId) return "Transfer";
  const t = item.trace;
  if (t?.origin === "manual" && !item.gameAction)
    return item.kind === "income" ? "Added funds" : "Recorded expense";
  return t
    ? (categories[t.category] ?? origins[t.origin])
    : item.kind === "income"
      ? "Income"
      : "Expense";
}
export function TransactionRow({
  item,
  open,
  selected = false,
}: {
  item: Transaction;
  open: () => void;
  selected?: boolean;
}) {
  const Arrow = item.transferId
    ? ArrowLeftRight
    : item.kind === "income"
      ? ArrowDownLeft
      : ArrowUpRight;
  return (
    <button
      className="wallet-row"
      aria-current={selected || undefined}
      onClick={open}
    >
      <Arrow size={19} aria-hidden />
      <span className="transaction-name">
        <strong>{item.label}</strong>
        <small>
          {source(item)} · {item.timestamp}
        </small>
      </span>
      <b className={item.kind}>{transactionCoinText(item)}</b>
      <ChevronRight size={17} aria-hidden />
    </button>
  );
}

function Detail({
  item,
  account,
  name,
  correct,
  back,
  locked,
}: {
  item: Transaction;
  account: string;
  name?: string;
  correct?: LedgerHistory["correct"];
  back: () => void;
  locked: boolean;
}) {
  const [mode, show] = useState<"view" | "edit" | "remove">("view");
  const [saving, wait] = useState(false);
  const [error, fail] = useState("");
  const detail = useRef<HTMLElement>(null);
  useEffect(() => {
    if (detail.current?.querySelector<HTMLElement>(".ledger-back")?.offsetWidth)
      detail.current.focus();
  }, []);
  const trace = item.trace;
  const editable =
    !!correct &&
    trace?.origin === "manual" &&
    !item.gameAction &&
    !item.transferId &&
    !item.treasuryId &&
    !item.reversed &&
    item.reverses == null &&
    trace.category !== "adjustment";
  const value = Math.abs(purseValueInCopper(item.coins));
  const unit =
    denominations.find(
      (c) => item.coins[c] && value % coinValueInCopper[c] === 0,
    ) ?? "cp";
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editable || saving || locked || mode === "view") return;
    const f = new FormData(e.currentTarget);
    const action: WalletCorrection =
      mode === "remove"
        ? { kind: "remove", id: item.id }
        : {
            kind: "edit",
            id: item.id,
            label: String(f.get("label")).trim(),
            amount: Number(f.get("amount")),
            coin: f.get("coin") as CoinType,
            category: String(f.get("category") ?? ""),
            note: String(f.get("note") ?? "").trim(),
          };
    wait(true);
    fail("");
    try {
      if (await correct(action)) back();
      else
        fail(
          "Change unconfirmed. Check the latest balance before trying again.",
        );
    } finally {
      wait(false);
    }
  }
  return (
    <section
      className="wallet-detail"
      aria-label="Transaction details"
      tabIndex={-1}
      ref={detail}
    >
      <button
        className="wallet-back ledger-back"
        onClick={back}
        disabled={saving}
      >
        <ChevronLeft size={16} />
        All transactions
      </button>
      <small>
        {source(item)} · {item.timestamp}
      </small>
      <h2>{item.label}</h2>
      <strong className={"entry-value " + item.kind}>
        {transactionCoinText(item)}
      </strong>
      {mode === "view" || !editable ? (
        <>
          <dl>
            {name && (
              <div>
                <dt>Character</dt>
                <dd>{name}</dd>
              </div>
            )}
            <div>
              <dt>Account</dt>
              <dd>{account}</dd>
            </div>
            {item.runningBalance && (
              <div>
                <dt>Balance after entry</dt>
                <dd>{formatCoins(item.runningBalance)}</dd>
              </div>
            )}
            {item.note && (
              <div className="entry-note">
                <dt>Note</dt>
                <dd>{item.note}</dd>
              </div>
            )}
          </dl>
          <LedgerTrace item={item} />
          {editable ? (
            <div className="wallet-pair">
              <button
                className="wallet-solid"
                disabled={locked}
                onClick={() => show("edit")}
              >
                <Pencil size={16} /> Edit
              </button>
              <button disabled={locked} onClick={() => show("remove")}>
                <Trash2 size={16} /> Remove
              </button>
            </div>
          ) : (
            <p className="wallet-readonly">
              {item.reversed
                ? "This entry was corrected. The original stays in the ledger."
                : item.transferId
                  ? "This transfer is recorded in both accounts. Send a new transfer to return coins."
                  : "Read only · Only manual income and expenses can be changed."}
            </p>
          )}
        </>
      ) : (
        <form onSubmit={submit}>
          {mode === "edit" ? (
            <>
              <label>
                Description
                <input
                  name="label"
                  defaultValue={item.label}
                  required
                  maxLength={160}
                />
              </label>
              <div className="wallet-pair">
                <label>
                  Amount
                  <input
                    type="number"
                    inputMode="numeric"
                    step={1}
                    min={1}
                    name="amount"
                    defaultValue={value / coinValueInCopper[unit]}
                    required
                  />
                </label>
                <label>
                  Coin
                  <select name="coin" defaultValue={unit}>
                    {denominations.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
              </div>
              <CategoryField
                fallback={item.kind === "expense" ? "Expense" : "Income"}
                initial={trace.category}
              />
              <label>
                Note
                <input name="note" defaultValue={item.note} maxLength={500} />
              </label>
            </>
          ) : (
            <p>
              Undo this {item.kind} in the available purse? The original and its
              correction will remain in the ledger.
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="wallet-pair">
            <button className="wallet-solid" disabled={saving || locked}>
              {saving
                ? "Saving…"
                : mode === "edit"
                  ? "Save changes"
                  : "Confirm removal"}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                show("view");
                fail("");
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

export function Transactions({
  transactions: first,
  history,
  treasury,
  name,
  initial,
  initialAccount,
  accountLabel,
  close,
  locked = false,
  error,
  review = false,
}: {
  transactions: Transaction[];
  history?: LedgerHistory;
  treasury?: TreasuryControls;
  name?: string;
  initial?: number;
  initialAccount?: string;
  accountLabel?: string;
  close?: () => void;
  locked?: boolean;
  error?: string;
  review?: boolean;
}) {
  const [selection, select] = useState(initial);
  const recent = useRef<HTMLElement | null>(null);
  function backToList() {
    select(undefined);
    requestAnimationFrame(() => recent.current?.focus());
  }
  const [accountId, account] = useState(initialAccount ?? "");
  const accounts = treasury?.payments
    ? treasury.accounts.filter((a) => a.access.permission === "owner")
    : [];
  const fund = accounts.find((a) => a.id === accountId);
  const [page, move] = useState(0),
    [filter, apply] = useState<LedgerFilter>({});
  const [loaded, display] = useState<{
    key: string;
    rows: Transaction[];
    total: number;
    size: number;
  }>();
  const [failure, fail] = useState("");
  const key = JSON.stringify([
    history?.key,
    fund?.id,
    fund?.revision,
    page,
    filter,
  ]);
  const remote =
    !!history && (!!fund || !!page || !!Object.keys(filter).length);
  const latest = useRef({ history, treasury });
  latest.current = { history, treasury };
  useEffect(() => {
    let live = true;
    fail("");
    const { history, treasury } = latest.current;
    if (!history || !remote) return;
    async function load(h: LedgerHistory) {
      if (fund && treasury?.payments) {
        const res = await treasury.payments.ledger(
          fund.id,
          fund.revision,
          page,
          filter,
        );
        return {
          rows: res.transactions.map((t) => ({
            ...t,
            timestamp: formatLedgerDate(t.timestamp) || t.timestamp,
          })),
          total: res.total,
          size: res.pageSize,
        };
      }
      const result =
        h.search && Object.keys(filter).length
          ? await h.search(page, filter)
          : { transactions: await h.load(page), total: h.total };
      return {
        rows: result.transactions,
        total: result.total,
        size: h.pageSize,
      };
    }
    load(history).then(
      (data) => {
        if (live) display({ ...data, key });
      },
      (e) => {
        if (live)
          fail(e instanceof Error ? e.message : "Unable to load transactions.");
      },
    );
    return () => {
      live = false;
    };
  }, [key, remote, filter, page, fund?.id, fund?.revision]);
  const busy = remote && loaded?.key !== key;
  const rows = busy ? [] : remote ? loaded!.rows : first;
  const size = remote && loaded ? loaded.size : (history?.pageSize ?? 50),
    total = remote ? (loaded?.total ?? 0) : (history?.total ?? first.length);
  const [full, showFull] = useState(false);
  useEffect(() => {
    if (full || rows.length <= 4) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() =>
        startTransition(() => showFull(true)),
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [full, rows.length]);
  const current = rows.find((t) => t.id === selection);
  function navigate(next: number, criteria = filter) {
    select(undefined);
    apply(criteria);
    move(next);
    fail("");
  }
  const title = fund
    ? fund.access.name + " treasury"
    : (accountLabel ?? "Available Purse");
  return (
    <section className="wallet-page wallet-ledger">
      {close && (
        <>
          <button className="wallet-back" onClick={close}>
            <ChevronLeft size={16} /> Wallet
          </button>
          <header className="wallet-title">
            <h1>Transactions</h1>
          </header>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <div className={"wallet-split" + (current ? " reviewing" : "")}>
        <section className="wallet-results">
          {!!accounts.length && (
            <select
              aria-label="Account"
              value={fund?.id ?? ""}
              onChange={(e) => {
                account(e.target.value);
                navigate(0);
              }}
            >
              <option value="">Available Purse</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.access.name} treasury
                </option>
              ))}
            </select>
          )}
          {history?.search && (
            <LedgerTools
              busy={busy && !failure}
              apply={(f) => navigate(0, f)}
            />
          )}
          {failure ? (
            <p role="alert">
              {failure}{" "}
              <button onClick={history?.refresh}>Refresh wallet</button>
            </p>
          ) : busy ? (
            <p role="status">Loading transactions…</p>
          ) : (
            <>
              {(total > size || page > 0) && (
                <div className="wallet-pager">
                  <button disabled={!page} onClick={() => navigate(page - 1)}>
                    Newer
                  </button>
                  <small>
                    {page * size + 1}–{page * size + rows.length} of {total}
                  </small>
                  <button
                    disabled={(page + 1) * size >= total}
                    onClick={() => navigate(page + 1)}
                  >
                    Older
                  </button>
                </div>
              )}
              <div
                className="full-ledger-list"
                aria-busy={!full && rows.length > 4}
              >
                {(full ? rows : rows.slice(0, 4)).map((item) => (
                  <TransactionRow
                    key={item.id}
                    item={item}
                    selected={item === current}
                    open={() => {
                      recent.current = document.activeElement as HTMLElement;
                      select(item.id);
                    }}
                  />
                ))}
                {!rows.length && (
                  <p>
                    {Object.keys(filter).length
                      ? "No matching transactions."
                      : "No transactions recorded."}
                  </p>
                )}
              </div>
            </>
          )}
        </section>
        {current ? (
          <Detail
            key={key + ":" + current.id}
            account={title}
            item={current}
            name={name}
            correct={!fund && !review ? history?.correct : undefined}
            back={backToList}
            locked={locked}
          />
        ) : (
          <aside className="wallet-payment-info">
            Select a transaction to see its details.
          </aside>
        )}
      </div>
    </section>
  );
}
