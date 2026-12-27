import { useEffect, useState, useRef } from "react";
import { canEquip, catalogGear } from "../../shared/gear";
import { Check, Search, ShoppingBasket, Minus, Plus } from "lucide-react";
import type {
  ShopVisit,
  Shop,
  Quote,
  Purchase,
} from "../../shared/provisioner";
import {
  coinValueInCopper,
  purseValueInCopper,
  type CoinBalances,
} from "../../shared/coins";
import { postSheetAction } from "../google-sheets-api";
import { AppError, errorMessage } from "../app/errors";
import "./Provisioner.css";

const money = (b: CoinBalances) =>
  Object.entries(b)
    .filter(([, n]) => n)
    .map(([c, n]) => n.toLocaleString() + " " + c)
    .join(" · ") || "Empty";
const weight = (n: number) => n.toLocaleString() + " cn";
type Props = {
  visit: ShopVisit;
  label: string;
  back: () => void;
  lock: (v: boolean) => void;
};
export function Provisioner({ visit, label, back, lock }: Props) {
  const [shop, set] = useState<Shop>();
  const [basket, update] = useState<Record<string, string>>({});
  const [equip, wear] = useState<string[]>([]);
  const lines = Object.entries(basket).map(([itemId, count]) => ({
    itemId,
    quantity: Number(count),
  }));
  const [{ itemId = "", quantity = 0 } = {}, ...additional] = lines;
  const [category, filter] = useState("");
  const [query, search] = useState("");

  const [quote, price] = useState<Quote>();
  const [failure, warn] = useState("");
  const [problem, issue] = useState("");
  const [receipt, paid] = useState<Purchase>();
  const [busy, saving] = useState(false);
  const [attempt, reload] = useState(0);
  const running = useRef(false);
  const { characterId, serviceId, hexId, key, visit: version } = visit;
  const item = shop?.stock.find((e) => e.id === itemId);
  const valid =
    lines.length > 0 &&
    lines.every(
      (l) =>
        Number.isSafeInteger(l.quantity) &&
        l.quantity > 0 &&
        l.quantity <= 99999,
    );
  const total = lines.reduce((sum, l) => {
    const e = shop?.stock.find((e) => e.id === l.itemId);
    return sum + (e ? e.amount * coinValueInCopper[e.coin] * l.quantity : 0);
  }, 0);
  const insufficient =
    !!shop && valid && purseValueInCopper(shop.balance) < total;
  function cost(n: number) {
    const gold = Math.floor(n / 200);
    const silver = Math.floor((n % 200) / 10);
    return money({ pp: 0, gp: gold, sp: silver, cp: n % 10 });
  }
  useEffect(() => {
    let live = true;
    postSheetAction("world.shop", {
      characterId,
      hexId,
      serviceId,
      key,
      visit: version,
    })
      .then((s) => {
        if (s.characterId !== characterId || !Array.isArray(s.stock))
          throw Error("Check the current character and shop.");
        if (live) set(s);
      })
      .catch((e) => {
        if (live) warn(errorMessage(e));
      });
    return () => {
      live = false;
    };
  }, [characterId, hexId, serviceId, key, version, attempt]);
  useEffect(() => {
    if (!shop?.opened || !itemId || !valid || insufficient || receipt) return;
    let live = true;
    const timer = window.setTimeout(
      () =>
        void postSheetAction("world.quote", {
          characterId,
          hexId,
          serviceId,
          key,
          visit: version,
          accountId: shop.accountId,
          itemId,
          quantity,
          additional,
          equip,
        })
          .then((q) => {
            if (!live) return;
            if (
              q.characterId !== characterId ||
              q.itemId !== itemId ||
              q.quantity !== quantity ||
              !q.quoteId
            )
              throw Error("Check this purchase again.");
            price(q);
          })
          .catch((e) => {
            if (live) warn(errorMessage(e));
          }),
      160,
    );
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [
    shop,
    basket,
    equip,
    itemId,
    quantity,
    characterId,
    hexId,
    serviceId,
    key,
    version,
    valid,
    insufficient,
    receipt,
  ]);
  function reset() {
    set(undefined);
    price(undefined);
    issue("");
    warn("");
    paid(undefined);
    update({});
    wear([]);
    reload((i) => i + 1);
  }
  function change(id: string, value?: string) {
    if (running.current) return;
    price(undefined);
    warn("");
    issue("");
    if (value !== "1") wear((prev) => prev.filter((k) => k !== id));
    const next = { ...basket };
    if (value === undefined) delete next[id];
    else next[id] = value;
    update(next);
  }
  async function buy() {
    if (
      !shop ||
      !quote ||
      !item ||
      receipt ||
      running.current ||
      quote.itemId !== itemId ||
      quote.quantity !== quantity
    )
      return;
    running.current = true;
    saving(true);
    lock(true);
    issue("");
    try {
      const result = await postSheetAction("world.purchase", {
        ...visit,
        accountId: shop.accountId,
        itemId,
        quantity,
        additional,
        equip,
        quoteId: quote.quoteId,
      });
      if (
        result.characterId !== characterId ||
        result.quoteId !== quote.quoteId ||
        !result.transactionId
      )
        throw Error("Check the ledger before buying again.");
      paid(result);
      window.dispatchEvent(
        new CustomEvent("pcm-wallet-changed", { detail: characterId }),
      );
    } catch (e) {
      if (
        e instanceof AppError &&
        ["conflict", "permission", "rejected"].includes(e.code)
      ) {
        price(undefined);
        warn(
          "Couldn’t confirm this offer. Refresh the shop to check your purse and inventory.",
        );
      } else
        issue(errorMessage(e, "Check your ledger or retry this purchase."));
    } finally {
      running.current = false;
      saving(false);
      lock(false);
    }
  }
  const goods =
    shop?.stock.filter(
      (e) =>
        (!category || e.category === category) &&
        e.name.toLowerCase().includes(query.toLowerCase().trim()),
    ) ?? [];
  const problemText = problem || failure;
  const retry = problemText && (
    <div role="alert">
      {problemText}{" "}
      <button disabled={busy} onClick={reset}>
        Refresh shop
      </button>
    </div>
  );
  const terms = quote && (
    <dl className="shop-terms">
      {quote.before.armorClass !== quote.after.armorClass && (
        <div>
          <dt>Armor class</dt>
          <dd>
            {quote.before.armorClass ?? "—"} → {quote.after.armorClass ?? "—"}
          </dd>
        </div>
      )}
      <div>
        <dt>Purse after payment</dt>
        <dd>{money(quote.remaining)}</dd>
      </div>
      <div>
        <dt>{quote.after.pending ? "Known load" : "Carried load"}</dt>
        <dd>
          {weight(quote.before.weight)} → {weight(quote.after.weight)}
        </dd>
      </div>
      <div>
        <dt>Movement</dt>
        <dd>
          {quote.before.movement} → {quote.after.movement}
        </dd>
      </div>
    </dl>
  );
  return (
    <section className="shop" aria-label={label}>
      <div className="shop-heading">
        <h3>
          <ShoppingBasket size={23} />
          {label}
        </h3>
        {shop && (
          <span>
            {shop.name} · Purse{" "}
            <strong>
              {money(
                receipt && quote
                  ? quote.remaining
                  : (quote?.balance ?? shop.balance),
              )}
            </strong>
          </span>
        )}
      </div>
      {!shop ? (
        retry || <p role="status">Checking stock and purse…</p>
      ) : receipt && quote ? (
        <section className="shop-success">
          <h3 role="status">
            <Check />
            Purchase complete
          </h3>
          <p>{quote.delivery}</p>
          <p>
            Paid {cost(total)} · Ledger{" "}
            {lines.length === 1
              ? "entry #" + receipt.entry
              : "entries #" +
                receipt.entry +
                "–" +
                (receipt.entry + lines.length - 1)}
          </p>
          {terms}
          {quote.after.overloaded && (
            <p>Overloaded. Store coins or move gear before traveling.</p>
          )}
          {quote.after.pending && (
            <p>Check missing weights or Strength on the character sheet.</p>
          )}
          <button className="shop-buy" onClick={reset}>
            Keep shopping
          </button>{" "}
          <button onClick={back}>Leave {label}</button>
        </section>
      ) : !shop.stock.length ? (
        <p>This shop is out of stock.</p>
      ) : (
        <>
          <div className="shop-layout">
            <section className="shop-list">
              <div className="shop-filters">
                <label>
                  <Search size={17} />
                  <input
                    aria-label="Search goods"
                    type="search"
                    placeholder="Find goods"
                    value={query}
                    disabled={busy}
                    onChange={(e) => {
                      search(e.target.value);
                    }}
                  />
                </label>
                <select
                  aria-label="Goods category"
                  value={category}
                  disabled={busy}
                  onChange={(e) => {
                    filter(e.target.value);
                  }}
                >
                  <option value="">All goods</option>
                  {Array.from(new Set(shop.stock.map((e) => e.category))).map(
                    (c) => (
                      <option key={c}>{c}</option>
                    ),
                  )}
                </select>
              </div>
              <div className="shop-goods">
                {goods.map((e) => (
                  <button
                    key={e.id}
                    aria-pressed={e.id in basket}
                    onClick={() =>
                      change(e.id, e.id in basket ? undefined : "1")
                    }
                    disabled={busy}
                  >
                    <span>
                      {e.id in basket && <Check size={15} />} {e.name}
                    </span>
                    <b>
                      {e.amount} {e.coin}
                    </b>
                  </button>
                ))}
                {!goods.length && <p>No matching goods.</p>}
              </div>
            </section>
            <section className="shop-order">
              {!shop.opened && (
                <p role="alert">Open Wallet once before buying supplies.</p>
              )}
              {!item ? (
                <>
                  <h3>Your basket</h3>
                  <p>Select goods to add them.</p>
                </>
              ) : (
                <>
                  <h3>Your basket · {lines.length}</h3>
                  {lines.map(({ itemId: id, quantity: n }, i) => {
                    const e = shop.stock.find((s) => s.id === id)!;
                    return (
                      <div key={id} className="basket-line">
                        <div>
                          <strong>{e.name}</strong>
                          <button
                            type="button"
                            aria-label={"Remove " + e.name}
                            onClick={() => change(id)}
                            disabled={busy}
                          >
                            Remove
                          </button>
                        </div>
                        {id !== "wagon" &&
                          n === 1 &&
                          canEquip(catalogGear(e).kind) && (
                            <label className="shop-equip">
                              <input
                                type="checkbox"
                                aria-label={
                                  "Equip " + e.name + " after purchase"
                                }
                                checked={equip.includes(id)}
                                disabled={busy}
                                onChange={(ev) => {
                                  price(undefined);
                                  warn("");
                                  issue("");
                                  wear(
                                    ev.target.checked
                                      ? [...equip, id]
                                      : equip.filter((k) => k !== id),
                                  );
                                }}
                              />
                              Equip after purchase
                            </label>
                          )}
                        <div className="shop-units">
                          <span>
                            {e.amount} {e.coin} each
                          </span>
                          {id !== "wagon" &&
                            catalogGear(e).kind !== "Mount" && (
                              <div>
                                <button
                                  aria-label={"Decrease quantity of " + e.name}
                                  disabled={busy || n <= 1}
                                  onClick={() => change(id, String(n - 1))}
                                >
                                  <Minus size={16} />
                                </button>
                                <input
                                  type="number"
                                  inputMode="numeric"
                                  aria-label={
                                    i
                                      ? "Purchase quantity for " + e.name
                                      : "Purchase quantity"
                                  }
                                  min="1"
                                  max="99999"
                                  value={basket[id]}
                                  disabled={busy}
                                  onChange={(ev) => change(id, ev.target.value)}
                                />
                                <button
                                  aria-label={"Increase quantity of " + e.name}
                                  disabled={busy || n >= 99999}
                                  onClick={() => change(id, String(n + 1))}
                                >
                                  <Plus size={16} />
                                </button>
                              </div>
                            )}
                        </div>
                      </div>
                    );
                  })}
                  {!valid ? (
                    <p role="alert">
                      Choose whole quantities from 1 to 99,999.
                    </p>
                  ) : insufficient ? (
                    <p role="alert">Your purse doesn’t cover {cost(total)}.</p>
                  ) : quote ? (
                    <>
                      {terms}
                      {quote.after.overloaded && (
                        <p role="alert">
                          Overloaded after purchase. You can still buy, but
                          you’ll need to lighten your load before traveling.
                        </p>
                      )}
                      {quote.after.pending && (
                        <p className="shop-caution">
                          Movement pending. Check item weights or Strength on
                          the sheet.
                        </p>
                      )}
                    </>
                  ) : (
                    shop.opened &&
                    !failure && <p role="status">Checking price and load…</p>
                  )}
                  {retry}
                  <button
                    className="shop-buy"
                    disabled={busy || !quote || insufficient || !valid}
                    onClick={buy}
                  >
                    {busy
                      ? "Saving…"
                      : quote
                        ? (problem
                            ? "Retry purchase"
                            : quote.after.overloaded
                              ? "Buy anyway"
                              : "Confirm purchase") +
                          " · " +
                          cost(total)
                        : "Confirm purchase"}
                  </button>
                </>
              )}
            </section>
          </div>
        </>
      )}
    </section>
  );
}
