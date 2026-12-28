import { postSheetAction } from "../google-sheets-api";
import type { PurseMatch } from "../../shared/accounts";
import { CategoryField } from "./LedgerTools";
import { useState, useEffect, useId, type FormEvent } from "react";
import { ChevronLeft } from "lucide-react";
import { TransferReview } from "./TransferReview";
import type { TransferRequest } from "../../shared/accounts";
import type { CoinBalances } from "../../shared/coins";
import {
  deliveryPercent,
  emptyCoins,
  formatCoins,
  treasuryDelivery,
} from "../../shared/moneychanger";
import { rateLabel } from "../../shared/hospitality";
import type { TreasuryControls } from "../app/useDatabaseWallet";
import type { Payments } from "../app/useDatabaseWallet";

import { units, WalletCoin } from "./WalletCoin";
function amounts(coins: CoinBalances) {
  return (
    units
      .filter((c) => coins[c])
      .map((c) => coins[c].toLocaleString() + " " + c)
      .join(", ") || "0 coins"
  );
}
type Props = {
  payments: Payments;
  treasuries?: TreasuryControls["accounts"];
  purseName: string;

  busy: boolean;
  error: string;
  close: () => void;
};
export function TransferPanel({
  payments,
  treasuries,
  purseName,
  busy,
  error,
  close,
}: Props) {
  const source = payments.purse,
    sourceId = source.id;
  const [recipient, setTarget] = useState<PurseMatch>();
  const [treasuryId, setTreasuryId] = useState(
    treasuries?.length === 1 ? treasuries[0].id : "",
  );
  const treasury = treasuries?.find((a) => a.id === treasuryId);
  const target = treasury
    ? { id: treasury.id, name: treasury.access.name + " treasury" }
    : recipient;
  const [entered, setEntered] = useState(emptyCoins);
  const [checking, check] = useState(false);
  const [review, setReview] = useState<TransferRequest>();
  const [problem, setProblem] = useState("");
  const [receipt, setReceipt] = useState("");

  async function prepare(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!target || busy || checking || review) return;
    setProblem("");

    const data = new FormData(e.currentTarget);
    const coins = { pp: 0, gp: 0, sp: 0, cp: 0 };
    for (const coin of units) {
      coins[coin] = Number(data.get(coin));
      if (
        !Number.isSafeInteger(coins[coin]) ||
        coins[coin] < 0 ||
        coins[coin] > source.balance[coin]
      ) {
        setProblem(
          "Check the available " +
            coin +
            " in the sending account. Transfers use exact coins.",
        );
        return;
      }
    }
    if (!units.some((c) => coins[c] > 0)) {
      setProblem("Enter at least one coin.");
      return;
    }
    check(true);
    try {
      const destination = target;
      if (destination.id === sourceId)
        throw Error("Choose a different recipient.");
      const delivery = treasury && treasuryDelivery(coins);
      if (treasury && !delivery)
        throw Error("Send enough to deliver at least 1 cp after the fee.");
      setReview({
        ...(treasury &&
          delivery && {
            delivery: {
              feeCp: delivery.fee,
              destinationRevision: treasury.revision,
            },
          }),
        sourceId,
        sourceRevision: source.revision,
        destinationId: destination.id,
        destinationName: destination.name,
        category: String(data.get("category") || ""),
        coins,
        note: String(data.get("note") || "").trim(),
      });
    } catch (e) {
      setProblem(
        e instanceof Error ? e.message : "Unable to verify recipient.",
      );
    } finally {
      check(false);
    }
  }
  async function send() {
    if (!review || busy || stale) return;

    const id = await payments.send(review);
    if (id) setReceipt(id);
    else {
      setReview(undefined);
      setProblem("Transfer unconfirmed. Check the ledger before trying again.");
    }
  }

  const stale =
    review &&
    (source.revision !== review.sourceRevision ||
      (review.delivery &&
        (review.delivery.destinationRevision !== treasury?.revision ||
          review.destinationName !== target?.name)));
  const delivery = treasuries && treasuryDelivery(review?.coins ?? entered);
  const credited = treasury && { ...treasury.balance };
  if (delivery && credited)
    for (const c of units) credited[c] += delivery.received[c];
  const after = { ...source.balance };
  if (review) for (const c of units) after[c] -= review.coins[c];
  return (
    <section className="wallet-page transfer-panel" aria-label="Transfer coins">
      <button className="wallet-back" disabled={busy} onClick={close}>
        <ChevronLeft size={17} /> Wallet
      </button>
      <header className="wallet-title">
        <h1>{treasuries ? "Transfer to treasury" : "Transfer to other PC"}</h1>
      </header>
      {receipt && review ? (
        <div className="wallet-detail">
          <h2>Transfer complete</h2>
          <p role="status">
            {delivery ? (
              <>
                Delivered {formatCoins(delivery.received)} to{" "}
                {review.destinationName}. Your purse paid{" "}
                {formatCoins(review.coins)}, including a{" "}
                {rateLabel(delivery.fee)} delivery fee.{" "}
              </>
            ) : (
              <>
                Sent {amounts(review.coins)} to {review.destinationName}.{" "}
              </>
            )}
            Reference {receipt.slice(0, 8)}.
          </p>
          <p aria-label="Current balance">
            Available Purse · {amounts(source.balance)}
          </p>
          <button className="wallet-solid" onClick={close}>
            Done
          </button>
        </div>
      ) : (
        <div
          className={"wallet-split pc-payment" + (review ? " reviewing" : "")}
        >
          <form onSubmit={prepare}>
            <fieldset disabled={checking || busy || !!review}>
              {treasuries ? (
                <label>
                  Destination treasury
                  <select
                    required
                    value={treasuryId}
                    onChange={(e) => {
                      setTreasuryId(e.target.value);
                      setProblem("");
                    }}
                  >
                    <option value="">Choose a treasury</option>
                    {treasuries.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.access.name}
                        {a.access.permission !== "owner" ? " (shared)" : ""}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <PurseSearch
                  characterId={source.entityId}
                  selected={target}
                  select={(match) => {
                    setTarget(match);
                    setProblem("");
                  }}
                />
              )}
              <div>
                <strong>Coins to send</strong>
                <div className="wallet-coins">
                  {units.map((c) => (
                    <label key={c}>
                      <span className="wallet-denomination">
                        <WalletCoin unit={c} size={26} />
                        {c.toUpperCase()}
                      </span>
                      <input
                        name={c}
                        onChange={
                          treasuries
                            ? (e) => {
                                setEntered({
                                  ...entered,
                                  [c]: Number(e.target.value),
                                });
                                setProblem("");
                              }
                            : undefined
                        }
                        min="0"
                        max={source.balance[c]}
                        type="number"
                        step="1"
                        inputMode="numeric"
                        placeholder="0"
                      />
                    </label>
                  ))}
                </div>
              </div>
              <small>Available · {amounts(source.balance)}</small>
              {treasuries && (
                <div className="delivery-preview" aria-live="polite">
                  <span>
                    Delivery fee ({deliveryPercent}%)
                    {delivery && " · " + rateLabel(delivery.fee)}
                  </span>
                  {delivery ? (
                    <strong>
                      {treasury?.access.name || "Treasury"} receives{" "}
                      {formatCoins(delivery.received)}
                    </strong>
                  ) : (
                    <small>
                      {units.some((c) => entered[c] > 0)
                        ? "Send enough to deliver at least 1 cp."
                        : "The fee comes out of the coins you send."}
                    </small>
                  )}
                </div>
              )}
              <label>
                Shared note (optional)
                <input name="note" maxLength={500} />
              </label>
              <details>
                <summary>Category</summary>
                <CategoryField fallback="Transfer" />
              </details>
              {!review && (
                <button
                  className="wallet-solid"
                  disabled={!target || (!!treasuries && !delivery)}
                >
                  {checking ? "Checking…" : "Review transfer"}
                </button>
              )}
            </fieldset>
          </form>
          {review ? (
            <TransferReview
              from={purseName + "’s purse"}
              to={
                target?.hint
                  ? review.destinationName + " · " + target.hint
                  : review.destinationName
              }
              before={source.balance}
              after={after}
              amount={review.coins}
              bank={
                delivery && credited
                  ? { ...delivery, balance: credited }
                  : undefined
              }
              note={review.note}
            >
              {stale && (
                <p role="alert">
                  The account changed. Review the transfer again.
                </p>
              )}
              <button
                className="wallet-solid"
                disabled={busy || stale}
                onClick={send}
              >
                {busy ? "Sending…" : "Confirm transfer"}
              </button>
              <button
                className="wallet-link-text"
                disabled={busy}
                onClick={() => setReview(undefined)}
              >
                Edit
              </button>
            </TransferReview>
          ) : (
            <aside className="wallet-payment-info">
              <h2>{purseName}’s purse</h2>
              {treasuries ? (
                <>
                  <p>
                    Send coins from your Available Purse to a treasury from
                    anywhere. The {deliveryPercent}% fee rounds up to the
                    nearest copper.
                  </p>
                  {treasury && (
                    <p>
                      {treasury.access.name} now ·{" "}
                      {formatCoins(treasury.balance)}
                    </p>
                  )}
                </>
              ) : (
                <p>
                  Send exact coins to another character anywhere, free of
                  charge.
                </p>
              )}
            </aside>
          )}
          {(problem || error) && <p role="alert">{problem || error}</p>}
        </div>
      )}
    </section>
  );
}

function PurseSearch({
  characterId,
  selected,
  select,
}: {
  characterId: string;
  selected?: PurseMatch;
  select: (match?: PurseMatch) => void;
}) {
  const [input, type] = useState("");
  const [offset, page] = useState(0);
  const [result, show] = useState<{ matches: PurseMatch[]; more: boolean }>();
  const [failed, fail] = useState(false);
  const [active, highlight] = useState(-1);
  const [retry, refresh] = useState(0);
  const id = useId();
  const query = input.trim();
  const visible = !!query && !selected;
  useEffect(() => {
    show(undefined);
    fail(false);
    highlight(-1);
    if (!visible) return;
    let current = true;
    const timer = setTimeout(() => {
      void postSheetAction("finance.recipients", {
        characterId,
        query,
        offset,
      }).then(
        (p) => {
          if (current) show(p);
        },
        () => {
          if (current) fail(true);
        },
      );
    }, 180);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, visible, offset, characterId, retry]);
  function choose(m: PurseMatch) {
    select(m);
    type(m.name);
    page(0);
    highlight(-1);
  }
  const matches = result?.matches ?? [];
  return (
    <div className="purse-search">
      <label htmlFor={id}>Recipient</label>
      <input
        id={id}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={visible && !!matches.length}
        aria-controls={visible && matches.length ? id + "-list" : undefined}
        aria-activedescendant={
          visible && matches[active] ? id + "-" + active : undefined
        }
        name="recipient"
        autoComplete="off"
        required
        placeholder="Type a character name"
        maxLength={120}
        value={input}
        onFocus={(e) => {
          if (selected) e.target.select();
        }}
        onChange={(e) => {
          type(e.target.value);
          select();
          page(0);
        }}
        onKeyDown={(e) => {
          if (!visible || e.nativeEvent.isComposing) return;
          if (e.key === "Enter") {
            e.preventDefault();
            const m =
              matches[active] ??
              (matches.length === 1 ? matches[0] : undefined);
            if (m) choose(m);
          } else if (e.key === "Escape") {
            e.preventDefault();
            type("");
            page(0);
          } else if (
            matches.length &&
            (e.key === "ArrowDown" || e.key === "ArrowUp")
          ) {
            e.preventDefault();
            highlight(
              e.key === "ArrowDown"
                ? (active + 1) % matches.length
                : active < 1
                  ? matches.length - 1
                  : active - 1,
            );
          }
        }}
      />
      {selected && (
        <small role="status">
          {selected.name}’s purse{selected.hint ? " · " + selected.hint : ""}
        </small>
      )}
      {visible &&
        (failed ? (
          <div role="alert">
            Couldn’t find characters.{" "}
            <button type="button" onClick={() => refresh((n) => n + 1)}>
              Retry
            </button>
          </div>
        ) : !result ? (
          <small role="status">Searching…</small>
        ) : (
          <>
            {matches.length ? (
              <div
                className="purse-matches"
                id={id + "-list"}
                role="listbox"
                aria-label="Character purses"
              >
                {matches.map((m, i) => (
                  <button
                    type="button"
                    key={m.id}
                    id={id + "-" + i}
                    role="option"
                    aria-selected={active === i}
                    onClick={() => choose(m)}
                  >
                    {m.name}
                    <small>{m.hint ?? "Available Purse"}</small>
                  </button>
                ))}
              </div>
            ) : (
              <small role="status">No matching characters.</small>
            )}
            {offset > 0 && (
              <button
                type="button"
                className="wallet-link-text"
                onClick={() => page(offset - 8)}
              >
                Previous
              </button>
            )}
            {result.more && (
              <button
                type="button"
                className="wallet-link-text"
                onClick={() => page(offset + 8)}
              >
                More characters
              </button>
            )}
          </>
        ))}{" "}
    </div>
  );
}
