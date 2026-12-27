import { useState, useEffect, useRef } from "react";
import { ChevronRight, Check } from "lucide-react";
import { coinValueInCopper, type CoinBalances } from "../../shared/coins";
import { catalogById } from "../../shared/gear";
import {
  resaleCopper,
  type SaleItem,
  type ResaleList,
  type SaleQuote,
  type SaleReceipt,
} from "../../shared/resale";
import type { ShopVisit } from "../../shared/provisioner";
import { rateLabel } from "../../shared/hospitality";
import { postSheetAction } from "../google-sheets-api";
import { errorMessage } from "../app/errors";
import "./Hospitality.css";
import "./EquipmentService.css";

const coins = (b: CoinBalances) =>
  Object.entries(b)
    .filter(([, n]) => n > 0)
    .map(([c, n]) => n.toLocaleString() + " " + c)
    .join(" · ") || "Empty";
type Props = { visit: ShopVisit; label: string; lock: (v: boolean) => void };
export function EquipmentSale({ visit, label, lock }: Props) {
  const { characterId, hexId, key, serviceId, visit: version } = visit;
  const [menu, set] = useState<ResaleList>(),
    [selected, pick] = useState<SaleItem>(),
    [qty, change] = useState("1"),
    [quote, show] = useState<SaleQuote>(),
    [receipt, paid] = useState<SaleReceipt>();
  const [error, report] = useState(""),
    [busy, wait] = useState(false),
    [rev, reload] = useState(0);
  const command = useRef(""),
    sending = useRef(false);
  useEffect(() => {
    let active = true;
    set(undefined);
    postSheetAction("world.resale", {
      characterId,
      hexId,
      key,
      serviceId,
      visit: version,
    })
      .then((m) => {
        if (active && m.characterId === characterId) set(m);
      })
      .catch((e) => {
        if (active) report(errorMessage(e));
      });
    return () => {
      active = false;
    };
  }, [characterId, hexId, key, serviceId, version, rev]);
  function choose(i?: SaleItem) {
    pick(i);
    change("1");
    show(undefined);
    report("");
    paid(undefined);
  }
  function refresh() {
    choose();
    reload((v) => v + 1);
  }
  const quantity = Number(qty),
    item = selected && catalogById.get(selected.catalogId);
  const valid =
    !!selected &&
    Number.isSafeInteger(quantity) &&
    quantity > 0 &&
    quantity <= selected.quantity;
  const value =
    valid && selected && menu
      ? resaleCopper(selected, quantity, menu.percent)
      : 0;
  async function submit() {
    if (!menu || !selected || !valid || !value || receipt || sending.current)
      return;
    sending.current = true;
    wait(true);
    lock(true);
    report("");
    try {
      const data = {
        ...visit,
        accountId: menu.accountId,
        itemId: selected.id,
        quantity,
      };
      if (!quote) {
        const result = await postSheetAction("world.sellQuote", data);
        if (
          result.characterId !== characterId ||
          result.itemId !== selected.id ||
          result.percent !== menu.percent ||
          result.quantity !== quantity ||
          result.available !== selected.quantity ||
          result.name !== selected.name
        )
          throw Error("The offer changed. Refresh to review it.");
        command.current = crypto.randomUUID();
        show(result);
      } else {
        const result = await postSheetAction("world.sell", {
          ...data,
          quoteId: quote.quoteId,
          commandId: command.current,
        });
        if (
          result.characterId !== characterId ||
          result.quoteId !== quote.quoteId ||
          !result.transactionId
        )
          throw Error("Check your wallet before trying again.");
        paid(result);
        window.dispatchEvent(
          new CustomEvent("pcm-wallet-changed", { detail: characterId }),
        );
        window.dispatchEvent(new Event("pcm-travel-changed"));
      }
    } catch (e) {
      report(errorMessage(e));
    } finally {
      sending.current = false;
      wait(false);
      lock(false);
    }
  }
  return (
    <section
      className="hospitality equipment-service"
      aria-label={"Sell to " + label}
    >
      <h2>{label}</h2>
      {error && (
        <p role="alert">
          {error}{" "}
          <button disabled={busy} onClick={refresh}>
            Refresh offer
          </button>
        </p>
      )}
      {receipt ? (
        <>
          <h3>
            <Check size={20} /> Sale complete
          </h3>
          <p role="status" className="service-receipt">
            Sold {receipt.quantity} × {receipt.name} for{" "}
            {coins(receipt.proceeds)}. Recorded in Wallet · entry{" "}
            {receipt.entry}.
          </p>
          <button onClick={refresh}>Sell another item</button>
        </>
      ) : !menu ? (
        !error && <p role="status">Checking your gear…</p>
      ) : !menu.opened ? (
        <p>Open Wallet once to receive payment.</p>
      ) : !menu.percent ? (
        <p>Automatic sales are closed. Use Talk to discuss a sale.</p>
      ) : !selected || !item ? (
        <>
          <h3>Sell equipment</h3>
          <p>
            {menu.percent}% of catalogue price · Paid into your available purse
          </p>
          {menu.items.length === 0 && (
            <p className="equipment-note">No eligible gear for this shop.</p>
          )}
          {menu.items.map((i) => {
            const n = resaleCopper(i, i.quantity, menu.percent);
            return (
              <button
                key={i.id}
                className="service-row"
                onClick={() => choose(i)}
              >
                <strong>
                  {i.name}
                  {i.quantity > 1 ? " × " + i.quantity : ""}
                </strong>
                <span>
                  {n ? rateLabel(n) : "Under 1 cp"}
                  {i.quantity > 1 && n ? " for all" : ""}
                  <ChevronRight size={16} />
                </span>
              </button>
            );
          })}
          <p className="equipment-note">
            Only ordinary gear this shop stocks is listed. Unequip items, empty
            containers and move stored gear into your pack first. For magical or
            unusual items, use Talk.
          </p>
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <h3>{quote ? "Confirm sale" : selected.name}</h3>
          {quote ? (
            <>
              <p>
                {quantity} × {quote.name} · {quote.percent}% of list price
              </p>
              <dl>
                <div>
                  <dt>Shop pays</dt>
                  <dd>{coins(quote.proceeds)}</dd>
                </div>
                <div>
                  <dt>Purse after sale</dt>
                  <dd>{coins(quote.after)}</dd>
                </div>
                <div>
                  <dt>Left in this stack</dt>
                  <dd>{quote.available - quantity}</dd>
                </div>
                <div>
                  <dt>Load after sale</dt>
                  <dd>
                    {quote.load.weight.toLocaleString()} cn ·{" "}
                    {quote.load.movement}
                  </dd>
                </div>
              </dl>
              {quote.load.overloaded && (
                <p role="alert">Your load will exceed your carrying limit.</p>
              )}
              {quote.load.pending && <p>Some weights are unknown.</p>}
            </>
          ) : (
            <>
              <p>
                {rateLabel(item.amount * coinValueInCopper[item.coin])} list
                price{selected.units > 1 ? " per " + selected.units : " each"} ·{" "}
                {menu.percent}% offer
              </p>
              <label>
                Quantity to sell · {selected.quantity} available
                <input
                  type="number"
                  min="1"
                  max={selected.quantity}
                  required
                  value={qty}
                  disabled={busy}
                  onChange={(e) => change(e.target.value)}
                />
              </label>
              {valid && (
                <p className="equipment-note">
                  {value
                    ? "You receive " + rateLabel(value)
                    : "Below one copper. Increase the quantity or use Talk."}
                </p>
              )}
            </>
          )}
          <button
            type="submit"
            className="service-buy"
            disabled={busy || !valid || value < 1}
          >
            {busy
              ? "Checking…"
              : quote
                ? "Confirm sale · " + coins(quote.proceeds)
                : "Review sale"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (quote) {
                show(undefined);
                report("");
              } else choose();
            }}
          >
            {quote ? "Edit quantity" : "Change item"}
          </button>
        </form>
      )}
    </section>
  );
}
