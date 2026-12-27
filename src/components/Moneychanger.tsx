import { useEffect, useRef, useState } from "react";
import type { ShopVisit } from "../../shared/provisioner";
import type { CoinType } from "../../shared/coins";
import { coinsPerPound } from "../../shared/coins";
import { coinCount } from "../../shared/transport";
import { rateLabel } from "../../shared/hospitality";
import {
  denominations,
  emptyCoins,
  formatCoins,
  previewCoins,
  transferAccounts,
  type CoinOrder,
  type CoinReceipt,
  type Counter,
  type Instruction,
} from "../../shared/moneychanger";
import { postSheetAction } from "../google-sheets-api";
import { errorMessage } from "../app/errors";
import { TransferReview } from "./TransferReview";
import "./Hospitality.css";
import "./Moneychanger.css";

type Mode = Instruction["kind"];
const modes = {
  exchange: "Exchange",
  deposit: "Deposit",
  withdraw: "Withdraw",
  transfer: "Transfer",
} as const;
const blank = { pp: "", gp: "", sp: "", cp: "" };
function resultText(r: CoinReceipt) {
  const coins = formatCoins(r.received);
  if (r.destination)
    return (
      "Transferred " +
      coins +
      " to " +
      r.destination.label +
      ". Fee · " +
      rateLabel(r.fee) +
      "."
    );
  if (r.kind === "deposit")
    return "Deposited " + coins + " at " + r.place + ".";
  return (
    (r.kind === "exchange" ? "Exchanged " : "Withdrew ") +
    formatCoins(r.given) +
    ". Received " +
    coins +
    (r.fee ? " after a " + rateLabel(r.fee) + " fee." : " with no fee.")
  );
}
export function Moneychanger({
  visit,
  label,
  initial,
  lock,
}: {
  visit: ShopVisit;
  label: string;
  initial: Mode;
  lock: (busy: boolean) => void;
}) {
  const { characterId, hexId, key, visit: version, serviceId } = visit;
  const [menu, show] = useState<Counter>(),
    [reload, refresh] = useState(0);
  const [targetId, pick] = useState("");
  const [id, select] = useState(""),
    [kind, choose] = useState<Mode>(initial);
  const [amounts, setAmounts] = useState(blank),
    [receive, to] = useState<CoinType>("gp");
  const [message, tell] = useState(""),
    [problem, fail] = useState(""),
    [busy, wait] = useState(false);
  const pending = useRef<CoinOrder | undefined>(undefined);
  useEffect(() => {
    let live = true;
    postSheetAction("world.moneychanger", {
      characterId,
      hexId,
      key,
      visit: version,
      serviceId,
    }).then(
      (data) => {
        if (live) show(data);
      },
      (e) => {
        if (live) fail(errorMessage(e));
      },
    );
    return () => {
      live = false;
    };
  }, [characterId, hexId, key, version, serviceId, reload]);

  function reset() {
    pending.current = undefined;
    fail("");
    setAmounts(blank);
    tell("");
  }
  function load() {
    show(undefined);
    refresh((x) => x + 1);
  }
  const transferring = kind === "transfer";
  const local = menu ? transferAccounts(menu) : [];
  const sources = menu
    ? transferring
      ? local.filter((a) => !("permission" in a) || a.permission !== "deposit")
      : [menu.purse, ...menu.treasuries]
    : [];
  const account = sources.find((a) => a.id === id) ?? menu?.purse;
  const targets = local.filter(
    (a) =>
      a.id !== account?.id &&
      (!("permission" in a) || a.permission !== "withdraw"),
  );
  const target = targets.find((a) => a.id === targetId) ?? targets[0];
  const deposited =
    account && "deposited" in account ? account.deposited : emptyCoins();
  const exchanging = kind === "exchange",
    withdrawing = kind === "withdraw";
  const coins = emptyCoins();
  for (const c of denominations) coins[c] = Number(amounts[c]);
  const order: Instruction = {
    accountId: account?.id ?? "",
    coins,
    ...(kind === "exchange"
      ? { kind, receive }
      : kind === "transfer"
        ? { kind, destinationId: target?.id ?? "" }
        : { kind }),
  };
  const review = menu ? previewCoins(menu, order) : undefined;
  const quote = typeof review === "object" ? review : undefined;
  const enabled = !!quote && !busy;
  const source = withdrawing ? deposited : account?.balance;
  const changedWeight =
    quote && account && account === menu?.purse
      ? (coinCount(quote.balance) - coinCount(account.balance)) / coinsPerPound
      : quote?.destination && target === menu?.purse && menu
        ? (coinCount(quote.destination.balance) -
            coinCount(menu.purse.balance)) /
          coinsPerPound
        : 0;
  async function submit() {
    if (!menu || !enabled || busy) return;
    wait(true);
    lock(true);
    fail("");
    tell("");
    try {
      pending.current ??= {
        ...visit,
        quoteId: menu.quoteId,
        commandId: crypto.randomUUID(),
        order,
      };
      const { receipt } = await postSheetAction(
        "world.changeCoins",
        pending.current,
      );
      window.dispatchEvent(
        new CustomEvent("pcm-wallet-changed", { detail: characterId }),
      );
      reset();
      tell(resultText(receipt));
      load();
    } catch (e) {
      fail(errorMessage(e));
    } finally {
      wait(false);
      lock(false);
    }
  }
  return (
    <section className="hospitality moneychanger" aria-label={label}>
      {message && (
        <p className="service-receipt" role="status">
          {message}
        </p>
      )}
      {problem && (
        <p role="alert">
          {problem}{" "}
          <button
            disabled={busy}
            onClick={() => {
              reset();
              load();
            }}
          >
            Refresh balances
          </button>
        </p>
      )}
      {!menu && !problem && <p role="status">Checking accounts…</p>}
      {menu && account && source && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <fieldset disabled={busy || !!pending.current}>
            <div className="counter-tabs" role="group" aria-label="Transaction">
              {(["exchange", "deposit", "withdraw", "transfer"] as const).map(
                (m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={m === kind}
                    onClick={() => {
                      reset();
                      select("");
                      pick("");
                      choose(m);
                    }}
                  >
                    {modes[m]}
                  </button>
                ),
              )}
            </div>
            {sources.length > 1 && (
              <label>
                {transferring ? "From" : "Account"}
                <select
                  value={account.id}
                  onChange={(e) => {
                    reset();
                    pick("");
                    select(e.target.value);
                  }}
                >
                  {sources.map((a) => (
                    <option value={a.id} key={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {transferring && targets.length > 0 && (
              <label>
                To
                <select
                  value={target.id}
                  onChange={(e) => {
                    reset();
                    pick(e.target.value);
                  }}
                >
                  {targets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <dl className="counter-balances">
              <div>
                <dt>{account.label}</dt>
                <dd>{formatCoins(account.balance)}</dd>
              </div>
              {!transferring && (
                <div>
                  <dt>On deposit · {menu.place}</dt>
                  <dd>{formatCoins(deposited)}</dd>
                </div>
              )}
            </dl>
            {transferring && !target ? (
              <p>
                Transfers need an active treasury in this regional hex with
                permission to move coins.
              </p>
            ) : (
              <>
                {exchanging && (
                  <label>
                    Receive
                    <select
                      value={receive}
                      onChange={(e) => {
                        const c = e.target.value as CoinType;
                        to(c);
                        setAmounts({ ...amounts, [c]: "" });
                        tell("");
                      }}
                    >
                      <option value="pp">Platinum (pp)</option>
                      <option value="gp">Gold (gp)</option>
                      <option value="sp">Silver (sp)</option>
                      <option value="cp">Copper (cp)</option>
                    </select>
                  </label>
                )}
                <div className="counter-enter">
                  <strong>
                    {exchanging
                      ? "Coins to exchange"
                      : withdrawing
                        ? "Coins to withdraw"
                        : transferring
                          ? "Coins to transfer"
                          : "Coins to deposit"}
                  </strong>
                  <button
                    type="button"
                    disabled={
                      !denominations.some(
                        (c) => source[c] && (!exchanging || receive !== c),
                      )
                    }
                    onClick={() => {
                      const all = { ...blank };
                      for (const c of denominations)
                        if (source[c] && (!exchanging || receive !== c))
                          all[c] = String(source[c]);
                      setAmounts(all);
                      tell("");
                    }}
                  >
                    All
                  </button>
                </div>
                <div className="counter-amounts">
                  {denominations
                    .filter((c) => !exchanging || c !== receive)
                    .map((c) => (
                      <label key={c}>
                        {c.toUpperCase()}
                        <input
                          name={c}
                          inputMode="numeric"
                          autoComplete="off"
                          placeholder="0"
                          value={amounts[c]}
                          onChange={(e) => {
                            const n = e.target.value;
                            if (/^\d{0,16}$/.test(n)) {
                              setAmounts({ ...amounts, [c]: n });
                              tell("");
                            }
                          }}
                        />
                      </label>
                    ))}
                </div>
              </>
            )}
          </fieldset>
          {(!transferring || target) && (
            <>
              <p className="counter-hint">
                {exchanging
                  ? "1 pp = 5 gp · 1 gp = 20 sp · 1 sp = 10 cp. Smaller coins cover any remainder."
                  : kind === "deposit"
                    ? "Deposit free. Withdraw to this same account at any moneychanger in " +
                      menu.place +
                      " for " +
                      menu.percent +
                      "%."
                    : transferring
                      ? menu.percent + "% comes out of the coins sent."
                      : "The fee comes out of the coins withdrawn."}
              </p>
              {transferring ? (
                quote?.destination && (
                  <TransferReview
                    from={account.label}
                    to={quote.destination.label}
                    amount={coins}
                    before={account.balance}
                    after={quote.balance}
                    bank={{
                      ...quote,
                      percent: menu.percent,
                      balance: quote.destination.balance,
                    }}
                  />
                )
              ) : (
                <dl className="counter-preview" aria-live="polite">
                  {kind !== "deposit" && (
                    <div>
                      <dt>Fee · {menu.percent}%</dt>
                      <dd>{quote ? rateLabel(quote.fee) : "—"}</dd>
                    </div>
                  )}
                  {quote && (
                    <>
                      {kind !== "deposit" && (
                        <div>
                          <dt>You receive</dt>
                          <dd>{formatCoins(quote.received)}</dd>
                        </div>
                      )}
                      <div>
                        <dt>{account.label} after</dt>
                        <dd>{formatCoins(quote.balance)}</dd>
                      </div>
                      {!exchanging && (
                        <div>
                          <dt>On deposit after</dt>
                          <dd>{formatCoins(quote.deposited)}</dd>
                        </div>
                      )}
                    </>
                  )}{" "}
                </dl>
              )}
              {!!changedWeight && (
                <dl className="counter-preview">
                  <div>
                    <dt>Weight change</dt>
                    <dd>
                      {changedWeight > 0 ? "+" : ""}
                      {changedWeight.toLocaleString("en-US")} lb
                    </dd>
                  </div>
                </dl>
              )}
              {typeof review === "string" &&
                Object.values(amounts).some(Boolean) && (
                  <p role="status">{review}</p>
                )}
              <button className="service-buy" disabled={!enabled}>
                {busy
                  ? "Recording…"
                  : pending.current
                    ? "Retry same transaction"
                    : withdrawing
                      ? "Confirm withdrawal"
                      : "Confirm " + kind}
              </button>
            </>
          )}
        </form>
      )}
    </section>
  );
}
