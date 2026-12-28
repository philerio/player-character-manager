import { useState } from "react";
import { rateLabel } from "../../shared/hospitality";
import { deliveryForCredit, deliveryPercent } from "../../shared/moneychanger";
import { coinValueInCopper, purseValueInCopper } from "../../shared/coins";
import { commodities } from "../../shared/commodities";
import { harvestGoods, type HarvestGood } from "../../shared/harvest";
import type { HoldingRecord } from "../../shared/holding";
import {
  transportSpPerThousand,
  type ImportEstimate,
} from "../../shared/freight";
import {
  residentTextile,
  textileShareCp,
  tradeQuote,
  lotCost,
  staple,
  type AgreementView,
  type TradeAction,
  type ShipmentAction,
  type ShipmentView,
} from "../../shared/supply";
import { useForecastCommand } from "./HarvestPanel";
import { TradeAgreements, pastAgreement } from "./TradeAgreements";
import "./SupplyPanel.css";

const num = (n: number) =>
  n.toLocaleString(undefined, { maximumFractionDigits: 3 });
const gp = (cp: number) => num(cp / coinValueInCopper.gp) + " gp";
const unit = (good: ShipmentView["good"]) => (staple(good) ? "units" : "lb");
type Props = { data: HoldingRecord; refresh: () => void };
type Body<T> = T extends TradeAction
  ? Omit<T, "op" | "version" | "harvest">
  : never;
function useTrade(props: Props) {
  const { save, busy, error } = useForecastCommand(props);
  const { data } = props;
  const send = (body: Body<TradeAction>) =>
    save({
      op: "supply",
      version: data.supplyPlan!.version,
      harvest: data.harvest!.next,
      ...body,
    });
  return { send, busy, error };
}
function canEdit(data: HoldingRecord) {
  return data.heldAt == null || !!data.review;
}
function Funding(
  props: Props & {
    item?: AgreementView;
    offer?: { early: boolean; quote: string; cost: number };
  },
) {
  const { data, item: d, offer } = props;
  const { send, busy, error } = useTrade(props);
  const [review, setReview] = useState(false);
  if (data.heldAt != null || data.review) return null;
  const cost =
    offer?.cost ??
    (d?.buying
      ? lotCost(d.planned, d.priceCp) + (d.included ? 0 : d.freightCp)
      : 0);
  const balance = data.treasury ? purseValueInCopper(data.treasury.balance) : 0;
  const net = d
    ? Math.max(
        0,
        lotCost(d.planned, d.priceCp) - (d.included ? d.freightCp : 0),
      )
    : 0;
  const standby = d?.authorized && !d.issueFunding;
  const allow =
    offer ||
    (d?.quote &&
      (!d.authorized || d.issueFunding) &&
      !d.funded &&
      !d.needsSeller);
  const action = offer
    ? "Fund once"
    : d?.buying
      ? "Start deliveries"
      : "Authorize sale";
  return (
    <div className="trade-preview shipment-review">
      {d?.needsSeller && (
        <span>Waiting for the seller to authorize the goods.</span>
      )}
      {d?.issueFunding && <b role="status">{d.issueFunding}</b>}
      {d?.funded && !d.authorized && (
        <span>This shipment is booked. Future shipments are off.</span>
      )}
      {standby && (
        <span>
          {d?.funded
            ? "This harvest is booked. "
            : d?.direct && !d.buying
              ? "Goods authorized. "
              : ""}
          {d?.remaining === 1 ? "Final harvest." : "Renews while terms hold."}
        </span>
      )}
      {allow && review && (
        <>
          <strong>
            {offer ? "One shipment order" : "Standing order"} · {data.name}
          </strong>
          {d && (
            <span>
              {num(d.planned)} {unit(d.good)} of{" "}
              {commodities[d.good].name.toLowerCase()} · {d.partner}
            </span>
          )}
          {cost > 0 ? (
            <>
              <span>Reserve {gp(cost)} now, including freight.</span>
              <b>
                {cost > balance
                  ? gp(cost - balance) + " short in the treasury"
                  : "Treasury " + gp(balance) + " → " + gp(balance - cost)}
              </b>
            </>
          ) : (
            d && (
              <span>
                {d.rent
                  ? gp(net) + " to the treasury on delivery."
                  : residentTextile(d.good)
                    ? gp(textileShareCp(net)) +
                      " to the treasury (10%) and " +
                      gp(net - textileShareCp(net)) +
                      " to residents on delivery."
                    : "Proceeds go to producers."}
              </span>
            )
          )}
          {!offer && (
            <small>
              {d?.remaining === 1
                ? "One harvest."
                : "Repeats each harvest until halted or the term ends. Changes pause renewal for your decision."}
            </small>
          )}
        </>
      )}
      <div className="trade-actions">
        {allow && (
          <button
            type="button"
            className="primary-action"
            disabled={busy || (review && cost > balance)}
            onClick={() => {
              if (!review) return setReview(true);
              void send(
                offer
                  ? {
                      action: "fundOffer",
                      period: offer.early ? "before" : "year",
                      quote: offer.quote,
                    }
                  : { action: "startTrade", id: d!.id, quote: d!.quote! },
              );
            }}
          >
            {review ? (cost ? "Confirm " + gp(cost) : "Confirm sale") : action}
          </button>
        )}
        {review && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setReview(false)}
          >
            Back
          </button>
        )}
        {d?.canContinue && d.funded && !review && d.remaining !== 1 && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void send({ action: "continueTrade", id: d.id })}
          >
            Continue next harvest
          </button>
        )}
        {d?.authorized && !review && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void send({ action: "haltTrade", id: d.id })}
          >
            Halt future shipments
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function CargoLine(props: Props & { s: ShipmentView }) {
  const { s, data } = props;
  const { busy, error, send } = useTrade(props);
  type Ruling = Extract<ShipmentAction, { action: "rule" }>["ruling"];
  const [ruling, choose] = useState<Ruling>("resume");
  const interrupted = s.status === "interrupted";
  const canRule =
    data.review &&
    data.heldAt == null &&
    (interrupted || s.status === "reserved" || s.status === "in transit");
  return (
    <li>
      <strong>
        {s.buying ? "From " : "To "}
        {s.partner}
      </strong>
      <span className="trade-status">{s.status}</span>
      <div>
        {num(s.amount)} {unit(s.good)} of{" "}
        {commodities[s.good].name.toLowerCase()}
        {s.transfer?.grade ? " · " + s.transfer.grade + "%" : ""} · {s.via}
      </div>
      <small>
        {s.start} – {s.end}
      </small>
      <div>
        {num(s.dispatched)} dispatched · {num(s.arrived)} delivered
      </div>
      <div>
        {s.transfer
          ? "Transfer · " + gp(s.freight) + " freight paid by sender"
          : s.buying
            ? gp(s.paid) + " committed"
            : s.textileShareCp != null
              ? gp(s.textileShareCp) +
                " to treasury · " +
                gp(s.proceeds - s.textileShareCp) +
                " to residents"
              : gp(s.proceeds) + (s.rent ? " to treasury" : " to producers")}
      </div>
      {s.reason && <small>{s.reason}</small>}
      {canRule && (
        <div className="trade-form">
          {interrupted && (
            <label>
              Ruling on remaining cargo
              <select
                value={ruling}
                onChange={(e) => choose(e.target.value as Ruling)}
              >
                <option value="resume">Resume delivery</option>
                <option value="return">
                  {s.transfer
                    ? "Return to stores"
                    : "Return goods and refund buyer"}
                </option>
                {!s.transfer && (
                  <>
                    <option value="refund">Lost · refund buyer</option>
                    <option value="paySeller">Lost · pay seller</option>
                  </>
                )}
                <option value="lost">
                  {s.transfer ? "Cargo lost" : "Lost · neither party paid"}
                </option>
              </select>
            </label>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void send({
                action: "rule",
                id: s.id,
                ruling: interrupted ? ruling : "interrupt",
              })
            }
          >
            {interrupted ? "Confirm ruling" : "Interrupt shipment"}
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </li>
  );
}

function Storehouse(props: Props) {
  const { data } = props;
  const { busy, error, send } = useTrade(props);
  const { stores, partners } = data.supplyPlan!;
  const goods = harvestGoods.filter((g) => (stores?.[g] ?? 0) > 0);
  const [good, pick] = useState(goods[0]);
  const [qty, amount] = useState("");
  const [to, choose] = useState("");
  if (!stores || !goods.length) return null;
  const n = Number(qty);
  const p = partners.find((r) => r.hub === to);
  const q = p && tradeQuote(p, good, false, n);
  const route = p?.outbound;
  const limit = Math.min(
    Math.floor(stores[good]),
    to
      ? Math.min(
          q?.limit ?? 0,
          Math.floor((route?.room ?? 0) / (staple(good) ? 1 : 0.5)),
        )
      : Infinity,
  );
  const ok =
    Number.isSafeInteger(n) && n > 0 && n <= limit && (to || staple(good));
  return (
    <details>
      <summary>Lord’s stores</summary>
      <p>
        {goods
          .map(
            (g) => commodities[g].name + " · " + num(stores[g]) + " " + unit(g),
          )
          .join(" / ")}
      </p>
      {data.heldAt == null && !data.review && (
        <div className="trade-form">
          <label>
            Rent goods
            <select
              value={good}
              onChange={(e) => {
                pick(e.target.value as HarvestGood);
                amount("");
                choose("");
              }}
            >
              {goods.map((g) => (
                <option key={g} value={g}>
                  {commodities[g].name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Use
            <select value={to} onChange={(e) => choose(e.target.value)}>
              <option value="">
                {staple(good) ? "Feed residents" : "Choose a buyer"}
              </option>
              {partners
                .filter(
                  (r) => r.outbound && tradeQuote(r, good, false, 1).limit > 0,
                )
                .map((r) => (
                  <option key={r.hub} value={r.hub}>
                    Sell to {r.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Quantity · up to {num(limit)} {unit(good)}
            <input
              type="number"
              min={1}
              max={limit}
              value={qty}
              onChange={(e) => amount(e.target.value)}
            />
          </label>
          {q && route && (
            <span>
              {num(q.priceCp)} cp each · {num(route.days)} travel days · Buyer
              pays freight
            </span>
          )}
          <button
            type="button"
            disabled={busy || !ok}
            onClick={() =>
              void send(
                q && route
                  ? {
                      action: "sellStock",
                      hub: to,
                      good,
                      amount: n,
                      priceCp: q.priceCp,
                      days: route.days,
                      today: data.harvest!.today,
                    }
                  : { action: "useStock", good, amount: n },
              )
            }
          >
            {q
              ? "Send for " + gp(lotCost(n, q.priceCp))
              : "Release food to residents"}
          </button>
          {error && <p role="alert">{error}</p>}
        </div>
      )}
    </details>
  );
}

function TreasuryGap({ missing, name }: { missing: number; name: string }) {
  const send = deliveryForCredit(missing);
  const gold = Math.ceil(send / coinValueInCopper.gp);
  return (
    <span>
      The treasury needs <b>{rateLabel(missing)}</b> more. From{" "}
      <b>Wallet → Transfer to treasury</b>, send <b>{rateLabel(send)}</b>
      {send % coinValueInCopper.gp !== 0 && (
        <>
          {" "}
          or <b>{num(gold)} gp</b>
        </>
      )}{" "}
      to {name}. This includes the {deliveryPercent}% delivery fee.
    </span>
  );
}

// The holding and the trade desk use the same server-quoted lots. An open
// agreement is a promise, so keep its unfunded units separate from the gap.
export function FoodShortfall(props: Props) {
  const { data, refresh } = props;
  const [notice, setNotice] = useState("");
  const { busy, error, send } = useTrade({
    data,
    refresh: () => {
      if (!data.review)
        setNotice("Food ordered. Transport paid from the holding treasury.");
      refresh();
    },
  });
  if (!data.harvest?.supply) return null;
  const held = data.heldAt != null;
  const balance = data.treasury && purseValueInCopper(data.treasury.balance);
  const canOrder = !!(data.capacity && data.supplyPlan && data.freight);
  return (
    <>
      {notice && (
        <p role="status" className="food-receipt">
          {notice}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {!data.freight && data.harvest.supply.shortfall > 0 && (
        <div className="food-quote">
          <strong>{num(data.harvest.supply.shortfall)} food units short</strong>
          No merchant quote is available. Check market access or release food
          from stores.
        </div>
      )}
      {(["before", "year"] as const).map((period) => {
        const plan = data.freight?.[period];
        if (!plan) return null;
        const q = plan.backup;
        const short = q?.missing ?? plan.missing;
        const promised = Math.max(0, (plan.uncovered ?? 0) - short);
        if (!short && !promised) return null;
        const suppliers = [
          ...new Set(
            plan.deliveries.filter((d) => !d.agreement).map((d) => d.hub),
          ),
        ];
        const ready = q && balance != null && balance >= q.costCp;
        return (
          <section
            className="food-quote"
            key={period}
            aria-label={period === "before" ? "Before harvest" : "Harvest year"}
          >
            <small>
              {period === "before" ? "Before harvest" : "Harvest year"} ·{" "}
              {plan.start} – {plan.end}
            </small>
            {short > 0 && (
              <strong>
                {num(short)} food units {q?.accepted ? "to import" : "short"}
              </strong>
            )}
            {promised > 0 && (
              <span>
                {num(promised)} units depend on unfunded agreements. In Food and
                trade, open Manage trade agreements and choose Start deliveries.
              </span>
            )}
            {short > 0 &&
              (!q || !canOrder ? (
                <span>
                  No merchant can cover this gap in time. Check routes or
                  release food from stores.
                </span>
              ) : (
                <>
                  <span>
                    Residents buy the food. Transport costs{" "}
                    {transportSpPerThousand} sp per 1,000 units.
                    {(data.review || held) && (
                      <>
                        {" "}
                        Total · <b>{rateLabel(q.costCp)}</b>
                      </>
                    )}
                  </span>
                  {!!q.reserveUnits && (
                    <span>
                      Includes transport for {num(q.units)} food units plus{" "}
                      {num(q.reserveUnits)} extra (10%) for the hex food
                      reserve. The reserve arrives over 12 monthly installments.
                    </span>
                  )}
                  <span>
                    {short === q.units
                      ? "From "
                      : num(q.units) + " units from "}
                    {suppliers.join(", ")}
                  </span>
                  {plan.missing > 0 && (
                    <b>
                      {num(plan.missing)} units will still be short after
                      delivery.
                    </b>
                  )}
                  {held ? (
                    data.review ? (
                      <>
                        <span>
                          {q.accepted
                            ? "Offer saved. The owner pays after activation."
                            : "Save the offer for the owner to fund after activation. No charge now."}
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void send({
                              action: "backup",
                              period,
                              quote: q.quote,
                              accept: !q.accepted,
                            })
                          }
                        >
                          {q.accepted ? "Withdraw offer" : "Make up shortfall"}
                        </button>
                      </>
                    ) : (
                      <span>
                        The DM must activate this holding before you can order.
                      </span>
                    )
                  ) : data.review ? (
                    <span>
                      {data.character || "The owner"} can pay from the Holding
                      record or Food and trade.
                    </span>
                  ) : (
                    <>
                      {ready && (
                        <span>
                          One purchase · Treasury {gp(balance)} →{" "}
                          {gp(balance - q.costCp)}
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={busy || !ready}
                        onClick={() => {
                          setNotice("");
                          void send({
                            action: "coverShortfall",
                            period,
                            quote: q.quote,
                          });
                        }}
                      >
                        {plan.missing
                          ? "Buy available food"
                          : q.accepted
                            ? "Pay for transport"
                            : "Make up shortfall"}{" "}
                        · {rateLabel(q.costCp)}
                      </button>
                      {balance == null ? (
                        <span>No holding treasury is linked.</span>
                      ) : (
                        !ready && (
                          <TreasuryGap
                            missing={q.costCp - balance}
                            name={data.name}
                          />
                        )
                      )}
                    </>
                  )}
                </>
              ))}
          </section>
        );
      })}
    </>
  );
}

export function BackupOffer(
  props: Props & { plan: ImportEstimate; early: boolean },
) {
  const { data, plan, early } = props;
  const { busy, error, send } = useTrade(props);
  const q = plan.backup;
  if (!q || !data.supplyPlan) return null;
  const deliveries = plan.deliveries.filter((d) => !d.agreement);
  const decide = (accept: boolean) =>
    send({
      action: "backup",
      period: early ? "before" : "year",
      quote: q.quote,
      accept,
    });
  return (
    <div className="trade-help">
      <strong>
        {q.accepted == null
          ? "Merchant offer"
          : q.accepted
            ? "Offer accepted"
            : "Offer declined"}{" "}
        · {num(q.units)} food units
      </strong>
      {!!q.reserveUnits && (
        <span>
          Plus {num(q.reserveUnits)} food units for the hex reserve over 12
          months. Transport included.
        </span>
      )}
      {!!data.harvest?.residents && (
        <span>
          About {num(Math.round((q.units / data.harvest.residents) * 10) / 10)}{" "}
          days of food for {data.name}.
        </span>
      )}
      <span>
        {q.missing
          ? num(q.missing) + " units short without this offer."
          : "For your reserve target."}{" "}
        {q.firstShort && "First shortage · " + q.firstShort}
      </span>
      {deliveries.map((d) => (
        <span key={d.hub + d.good}>
          {d.supplier} · {num(d.amount)}{" "}
          {commodities[d.good].name.toLowerCase()} · {d.first}
          {d.last !== d.first ? " – " + d.last : ""}
        </span>
      ))}
      <span>
        {gp(deliveries.reduce((n, d) => n + d.foodCp, 0))} food +{" "}
        {gp(deliveries.reduce((n, d) => n + d.freightCp, 0))} freight
      </span>
      <b>{gp(q.costCp)} delivered</b>
      {canEdit(data) && (!data.review || data.heldAt != null) && (
        <div className="trade-actions">
          {q.accepted !== true && (
            <button
              type="button"
              disabled={busy}
              className="primary-action"
              onClick={() => void decide(true)}
            >
              Accept offer
            </button>
          )}
          {q.accepted !== false && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void decide(false)}
            >
              {q.accepted ? "Withdraw acceptance" : "Decline offer"}
            </button>
          )}
        </div>
      )}
      {q.accepted && (
        <Funding
          {...props}
          offer={{ early: props.early, quote: q.quote, cost: q.costCp }}
        />
      )}
      <small>Only a confirmed treasury order pays for this offer.</small>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function Agreement(props: Props & { item: AgreementView }) {
  const { item: d, data } = props;
  const { send, busy, error } = useTrade(props);
  const [counter, edit] = useState(false);
  const [ending, end] = useState(false);
  const past = pastAgreement(d);
  const waiting = d.status === "pending";
  const status = waiting
    ? d.respond
      ? "Your decision"
      : d.direct
        ? "Awaiting partner"
        : "Awaiting DM"
    : d.status;
  const respond = (action: "accept" | "decline" | "cancel") =>
    void send({ action, id: d.id });
  const priced = d.status === "active" ? d.planned : d.amount;
  return (
    <li data-agreement={d.id} tabIndex={-1}>
      <strong>
        {d.partner} · {d.hub}
      </strong>
      <span className="trade-status">{status}</span>
      <div>
        {d.buying ? "Buy" : "Sell"} {num(d.amount)} {unit(d.good)} of{" "}
        {commodities[d.good].name.toLowerCase()} at {num(d.priceCp)} cp each
      </div>
      <div>
        {gp(lotCost(priced, d.priceCp))} ·{" "}
        {d.included
          ? "freight included"
          : d.freightCp
            ? gp(d.freightCp) + " freight paid by buyer"
            : "buyer pays freight"}
      </div>
      {!past && (
        <div>
          {d.remaining == null
            ? "Until canceled"
            : d.remaining +
              " harvest" +
              (d.remaining === 1 ? "" : "s") +
              " remaining"}
        </div>
      )}
      {waiting && d.via && (
        <small>
          Estimated by {d.via} ·{" "}
          {gp(lotCost(d.amount, d.priceCp) + (d.included ? 0 : d.freightCp))}{" "}
          delivered
        </small>
      )}
      {d.first && (
        <small>
          {d.via} · {d.first}
          {d.first !== d.last ? " – " + d.last : ""}
        </small>
      )}
      {!past && d.issue && (
        <p role="status">
          {num(d.planned)} of {num(d.amount)} possible. {d.issue}
        </p>
      )}
      {d.rent && <small>From the lord’s rent share</small>}
      {d.status === "active" && <Funding {...props} />}
      {!past &&
        canEdit(data) &&
        (counter ? (
          <Terms {...props} counter={d} close={() => edit(false)} />
        ) : (
          <div className="trade-actions">
            {d.respond ? (
              <>
                <button
                  type="button"
                  className="primary-action"
                  disabled={busy}
                  onClick={() => respond("accept")}
                >
                  Accept
                </button>
                {d.direct && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => edit(true)}
                  >
                    Counteroffer
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => respond("decline")}
                >
                  Decline
                </button>
              </>
            ) : (
              (waiting || d.status === "active") && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => (ending ? respond("cancel") : end(true))}
                  >
                    {ending
                      ? "Confirm cancellation"
                      : waiting
                        ? "Withdraw proposal"
                        : "Cancel agreement"}
                  </button>
                  {ending && (
                    <button type="button" onClick={() => end(false)}>
                      Keep
                    </button>
                  )}
                </>
              )
            )}
          </div>
        ))}
      {error && <p role="alert">{error}</p>}
    </li>
  );
}

export function SupplyPanel(props: Props & { initialAgreement?: string }) {
  const { data } = props;
  const { agreements, policy, shipments = [] } = data.supplyPlan!;
  const current = shipments.filter((s) =>
    ["reserved", "in transit", "interrupted"].includes(s.status),
  );
  const history = shipments.filter((s) => !current.includes(s));
  const [days, setDays] = useState(String(policy.reserveDays));
  const [sell, setSell] = useState(policy.sellSurplus);
  const [offer, show] = useState(false);
  const { send, busy, error } = useTrade(props);
  const changed =
    Number(days) !== policy.reserveDays || sell !== policy.sellSurplus;
  return (
    <div className="supply-panel">
      <TradeAgreements
        heading="h4"
        agreements={agreements}
        initialAgreement={props.initialAgreement}
      >
        {(items) => (
          <ul>
            {items.map((item) => (
              <Agreement key={item.id} {...props} item={item} />
            ))}
          </ul>
        )}
      </TradeAgreements>
      <p>
        The treasury earns 10% when residents sell cotton or wool. Each delivery
        pays after deducting any freight the seller covers. The lord keeps the
        full proceeds from selling their own goods.
      </p>
      <span>
        {policy.reserveDays
          ? policy.reserveDays + " days in reserve"
          : "Cover local needs"}{" "}
        · {policy.sellSurplus ? "Sell surplus" : "Stockpile surplus"}
      </span>
      {data.heldAt != null && (
        <p>
          {data.review
            ? "Set up existing trade immediately while on hold."
            : "On hold for DM setup. You can review the plan here."}
        </p>
      )}
      {!data.supplyPlan?.commodities && <Storehouse {...props} />}
      {current.length > 0 && (
        <>
          <h5>Shipments</h5>
          <ul>
            {current.map((s) => (
              <CargoLine key={s.id} {...props} s={s} />
            ))}
          </ul>
        </>
      )}
      {history.length > 0 && (
        <details>
          <summary>Shipment history ({history.length})</summary>
          <ul>
            {history.map((s) => (
              <CargoLine key={s.id} {...props} s={s} />
            ))}
          </ul>
        </details>
      )}
      {canEdit(data) && (
        <>
          {offer ? (
            <Terms {...props} close={() => show(false)} />
          ) : (
            <div className="trade-actions">
              <button
                type="button"
                className="primary-action"
                onClick={() => show(true)}
              >
                New agreement
              </button>
            </div>
          )}
          <details>
            <summary>Reserves and surplus</summary>
            <form
              className="trade-form"
              onSubmit={(e) => {
                e.preventDefault();
                void send({
                  action: "policy",
                  policy: { reserveDays: Number(days), sellSurplus: sell },
                });
              }}
            >
              <label>
                Days of food to keep after the year
                <input
                  type="number"
                  required
                  min={0}
                  max={365}
                  inputMode="numeric"
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                />
              </label>
              <label>
                After agreements
                <select
                  value={sell ? "sell" : "hold"}
                  onChange={(e) => setSell(e.target.value === "sell")}
                >
                  <option value="sell">Sell surplus</option>
                  <option value="hold">Stockpile surplus</option>
                </select>
              </label>
              <small>
                Cover missing meals first. Additional reserves are priced
                separately.
              </small>
              <button
                type="submit"
                disabled={busy || !changed}
                className="primary-action"
              >
                Save supply plan
              </button>
              {error && <p role="alert">{error}</p>}
            </form>
          </details>
        </>
      )}
    </div>
  );
}
function Terms(props: Props & { counter?: AgreementView; close: () => void }) {
  const { data, counter, close } = props;
  const { send, busy, error } = useTrade(props);
  const plan = data.supplyPlan!;
  const [type, setType] = useState(counter ? "direct" : "county");
  const direct = type === "direct";
  const [buying, buy] = useState(counter?.buying ?? true);
  const [hub, choose] = useState(
    plan.partners.find((p) => p.hub === data.market?.hub)?.hub ??
      plan.partners[0]?.hub ??
      "",
  );
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [good, pick] = useState<HarvestGood>(counter?.good ?? "grain");
  const [quantity, setQuantity] = useState(counter?.amount.toString() ?? "");
  const [custom, setCustom] = useState(false);
  const [rent, setRent] = useState(false);
  const [price, setPrice] = useState(counter?.priceCp.toString() ?? "");
  const [included, include] = useState(counter?.included ?? false);
  const [length, duration] = useState(counter?.harvests?.toString() ?? "");
  const partner = plan.partners.find((p) => p.hub === hub);
  const amount = Number(quantity),
    harvests = length ? Number(length) : null;
  const quote =
    partner && !direct ? tradeQuote(partner, good, buying, amount) : undefined;
  const route = buying
    ? partner?.inbound
    : good === "fruit" && (partner?.outbound?.days ?? Infinity) > 3
      ? partner?.express
      : partner?.outbound;
  const ownPrice = direct || custom;
  const priceCp = ownPrice ? Number(price) : (quote?.priceCp ?? 0);
  const terms = {
    good,
    amount,
    harvests,
    priceCp,
    included: ownPrice && included,
    ...((counter ? counter.rent : !buying && rent && good !== "fruit")
      ? { rent: true }
      : {}),
  };
  const within = !!route && (good !== "fruit" || route.days <= 3 + 1e-9);
  const short = quote && amount > quote.limit;
  const valid =
    amount > 0 &&
    priceCp > 0 &&
    (direct
      ? !!counter || (!!code.trim() && !!name.trim())
      : !!quote && within && !short);
  const instant = data.review && data.heldAt != null;
  const label = counter
    ? "Send counteroffer"
    : instant
      ? "Set up trade"
      : direct
        ? "Send proposal"
        : custom && !data.review
          ? "Request DM approval"
          : "Establish agreement";
  const cost = lotCost(amount, priceCp);
  const freight = route
    ? Math.ceil(route.rate * amount * (staple(good) ? 1 : 0.5) - 1e-8)
    : 0;
  return (
    <form
      className="trade-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        void send(
          counter
            ? { action: "counter", id: counter.id, terms }
            : {
                action: "offer",
                buying,
                custom: ownPrice,
                hub: direct ? code.trim().toUpperCase() : hub,
                ...(direct ? { partner: name.trim() } : {}),
                terms,
              },
        );
      }}
    >
      {!counter && (
        <>
          <label>
            Partner
            <select
              value={type}
              onChange={(e) => {
                setType(e.target.value);
                pick("grain");
              }}
            >
              <option value="county">County market</option>
              <option value="direct">Player holding</option>
            </select>
          </label>
          {direct ? (
            <>
              {!!plan.own.length && (
                <label>
                  My other holdings
                  <select
                    value={JSON.stringify([code, name])}
                    onChange={(e) => {
                      const [c, n] = JSON.parse(e.target.value);
                      setCode(c);
                      setName(n);
                    }}
                  >
                    <option value={JSON.stringify(["", ""])}>
                      Enter a trading partner
                    </option>
                    {plan.own.map((p) => (
                      <option
                        key={p.hub + p.name}
                        value={JSON.stringify([p.hub, p.name])}
                      >
                        {p.name} · {p.hub}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Holding name
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Exact name"
                />
              </label>
              <label>
                Regional hex
                <input
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="M4"
                />
              </label>
            </>
          ) : (
            <label>
              County
              <select
                required
                value={hub}
                onChange={(e) => choose(e.target.value)}
              >
                {plan.partners.map((p) => (
                  <option key={p.hub} value={p.hub}>
                    {p.name} · {p.hub}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Trade direction
            <select
              value={buying ? "buy" : "sell"}
              onChange={(e) => {
                buy(e.target.value === "buy");
                pick(e.target.value === "buy" ? "grain" : "fruit");
              }}
            >
              <option value="buy">Buy for {data.name}</option>
              <option value="sell">Sell from {data.name}</option>
            </select>
          </label>
        </>
      )}
      <label>
        Commodity
        <select
          value={good}
          onChange={(e) => pick(e.target.value as HarvestGood)}
        >
          {harvestGoods
            .filter((id) => direct || !buying || staple(id))
            .map((id) => (
              <option key={id} value={id}>
                {commodities[id].name}
              </option>
            ))}
        </select>
      </label>
      {quote && (
        <span>
          {num(quote.limit)} {unit(good)} {buying ? "on offer" : "in demand"} ·{" "}
          {within ? num(route!.days) + " travel days" : "No suitable route"}
        </span>
      )}
      {!buying && !counter && good !== "fruit" && (
        <label>
          Source
          <select
            value={rent ? "rent" : "farm"}
            onChange={(e) => setRent(e.target.value === "rent")}
          >
            <option value="farm">
              Farm surplus ·{" "}
              {residentTextile(good) ? "10% to treasury" : "producers paid"}
            </option>
            <option value="rent">Next rent share · treasury paid</option>
          </select>
        </label>
      )}
      {!buying && (
        <span>
          Unpromised {terms.rent ? "rent goods" : "surplus"} ·{" "}
          {num(
            terms.rent ? (plan.rentStock?.[good] ?? 0) : plan.available[good],
          )}{" "}
          {unit(good)}
        </span>
      )}
      <label>
        Quantity per harvest ({unit(good)})
        <input
          type="number"
          inputMode="numeric"
          required
          min={1}
          max={100000000}
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
        />
      </label>
      {buying && staple(good) && !!data.harvest?.residents && amount > 0 && (
        <span>
          About {num(Math.round((amount / data.harvest.residents) * 10) / 10)}{" "}
          days of food.
        </span>
      )}
      <label>
        Harvests
        <input
          type="number"
          min={1}
          max={100}
          inputMode="numeric"
          value={length}
          placeholder="Until canceled"
          onChange={(e) => duration(e.target.value)}
        />
      </label>
      {!direct && (
        <label className="trade-toggle">
          <input
            type="checkbox"
            checked={custom}
            onChange={(e) => {
              setCustom(e.target.checked);
              setPrice(String(quote?.priceCp ?? ""));
            }}
          />
          Custom terms{!data.review ? " · DM approval" : ""}
        </label>
      )}
      {ownPrice && (
        <>
          <label>
            Price in cp per {staple(good) ? "food unit" : "lb"}
            <input
              type="number"
              min="0.01"
              max="100000"
              step="0.01"
              inputMode="decimal"
              required
              value={price}
              onChange={(e) => setPrice(e.target.value)}
            />
          </label>
          <label className="trade-toggle">
            <input
              type="checkbox"
              checked={included}
              onChange={(e) => include(e.target.checked)}
            />
            Freight included in price
          </label>
        </>
      )}
      <div className="trade-preview">
        <strong>
          {num(priceCp)} cp each · {gp(cost)} per harvest
        </strong>
        {terms.included ? (
          "Seller covers freight."
        ) : direct ? (
          "Buyer pays route freight separately."
        ) : (
          <span>
            {gp(freight)} freight · {gp(cost + freight)} delivered
          </span>
        )}
        {short && <span>Reduce the quantity to fit the market.</span>}
        {direct && !staple(good) && (
          <span>
            Household goods. Only grain and meat cover a food shortage.
          </span>
        )}
        <small>Starts at {data.harvest!.harvestDate}. Preview only.</small>
      </div>
      <div className="trade-actions">
        <button
          type="submit"
          className="primary-action"
          disabled={busy || !valid}
        >
          {label}
        </button>
        <button type="button" onClick={close}>
          Back
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
