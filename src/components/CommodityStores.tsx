import { useState } from "react";
import { Warehouse } from "lucide-react";
import { saleLabel } from "../../shared/holdingAccounts";
import { coinValueInCopper } from "../../shared/coins";
import { silver } from "../app/territoryIncome";
import { commodities, isMineral } from "../../shared/commodities";
import { type HoldingRecord } from "../../shared/holding";
import {
  lotCost,
  staple,
  tradeQuote,
  type ShipmentAction,
} from "../../shared/supply";
import {
  lotName,
  lotRef,
  lotStep,
  lotUnit,
  lotWeight,
  material,
  projectAmount,
  purposes,
  roundStock,
  saleQuantity,
  validAmount,
  freightFor,
  type Purpose,
  type Allocation,
  type StoreAction,
  type StoredLine,
} from "../../shared/stores";
import { useForecastCommand } from "./HarvestPanel";
import "./CommodityStores.css";

type Send = (action: StoreAction | ShipmentAction) => void;
const fmt = (n: number) => n.toLocaleString();
function Resolve({ entry: a, send }: { entry: Allocation; send: Send }) {
  const [qty, set] = useState(String(a.amount)),
    [note, write] = useState("");
  const n = Number(qty);
  const valid = !!qty && validAmount(a.good, n) && n <= a.amount;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && note.trim())
          send({ action: "resolveStock", id: a.id, used: n, note });
      }}
    >
      <label>
        Used ({lotUnit(a.good)})
        <input
          type="number"
          min={0}
          max={a.amount}
          step={lotStep(a.good)}
          value={qty}
          required
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <label>
        Ruling for the lord
        <input
          maxLength={400}
          required
          value={note}
          onChange={(e) => write(e.target.value)}
        />
      </label>
      <button className="secondary-action" disabled={!valid || !note.trim()}>
        Confirm
        {valid
          ? " · Release " +
            fmt(roundStock(a.amount - n)) +
            " " +
            lotUnit(a.good)
          : ""}
      </button>
    </form>
  );
}
function StockEditor({
  line: l,
  data,
  send,
  save,
}: {
  line: StoredLine;
  data: HoldingRecord;
  send: Send;
  save: ReturnType<typeof useForecastCommand>["save"];
}) {
  const plan = data.supplyPlan!,
    stock = plan.commodities!;
  const [act, choose] = useState(isMineral(l.good) ? "policy" : "sell"),
    [policy, keep] = useState(
      l.reserve === "all" ? "all" : l.reserve ? "keep" : "sell",
    );
  const [qty, set] = useState(""),
    [name, recipient] = useState(""),
    [note, write] = useState(""),
    [hub, where] = useState(""),
    [thread, chat] = useState("");
  const [purpose, kind] = useState<Purpose>("construction"),
    [who, select] = useState<"npc" | "character" | "institution">("character");
  const lot = lotRef(l),
    good = l.good,
    ore = isMineral(good),
    unit = lotUnit(good);
  const n = Number(qty);
  const project = ore && act === "allocate";
  const amount = project ? (projectAmount(l, n) ?? 0) : n;
  const valid =
    amount > 0 && validAmount(good, amount) && amount <= l.available;
  const reserve = policy === "sell" ? 0 : policy === "all" ? "all" : n;
  const partner = plan.partners.find((p) => p.hub === hub);
  const q = partner && !isMineral(good) && tradeQuote(partner, good, false, n);
  const route = stock.routes.find((r) => r.hub === hub.trim().toUpperCase());
  const freight = route ? freightFor(route, good, amount) : 0;
  const limit = Math.min(
    Math.floor(l.available),
    q ? q.limit : 0,
    Math.floor((partner?.outbound?.room ?? 0) / lotWeight(good)),
  );
  const each = valid && act === "sell" && q ? lotCost(n, q.priceCp) : 0;
  const submit = () => {
    if (act === "policy") {
      if (policy === "keep" && (!validAmount(good, n) || !n)) return;
      if (ore && l.mine && !l.mine.startsWith("store/"))
        void save({
          op: "oreReserve",
          id: l.mine,
          mineral: good,
          grade: l.grade!,
          lb: reserve,
        });
      else send({ action: "stockPolicy", lot, keep: reserve });
    } else if (valid) {
      if (act === "gift")
        send({ action: "giveStock", recipient: who, lot, name, note, amount });
      if (act === "move" && route)
        send({
          action: "moveStock",
          lot,
          amount,
          name,
          hub: route.hub,
          freight,
          days: route.days,
          today: data.harvest!.today,
        });
      if (act === "allocate")
        send({
          action: "allocateStock",
          lot,
          amount,
          purpose,
          note,
          ...(purpose === "artisan" ? { thread } : {}),
          ...(project ? { projectLb: n } : {}),
        });
      if (act === "feed" && !isMineral(good))
        send({ action: "useStock", good, amount });
      if (act === "sell" && !isMineral(good) && q && partner?.outbound)
        send({
          action: "sellStock",
          good,
          amount,
          hub,
          priceCp: q.priceCp,
          days: partner.outbound.days,
          today: data.harvest!.today,
        });
    }
  };
  const disabled =
    act === "policy"
      ? reserve === l.reserve ||
        (policy === "keep" && (!n || !validAmount(good, n)))
      : !valid ||
        (act === "allocate" &&
          (!note.trim() || (purpose === "artisan" && !thread))) ||
        (act === "gift" && !name.trim()) ||
        (act === "move" &&
          (!name.trim() ||
            !route ||
            route.room + 1e-8 < amount * lotWeight(good))) ||
        (act === "sell" && (!each || n > limit));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!disabled) submit();
      }}
    >
      <label>
        Action
        <select
          value={act}
          onChange={(e) => {
            choose(e.target.value);
            set("");
            where("");
            recipient("");
            write("");
          }}
        >
          {ore && <option value="policy">Sell or reserve ore</option>}
          {!ore && <option value="sell">Sell to a county</option>}
          {staple(good) && <option value="feed">Feed residents</option>}
          <option value="move">Transfer to a holding</option>
          <option value="gift">Send a gift</option>
          <option value="allocate">Allocate to a project</option>
        </select>
      </label>
      {act === "policy" && (
        <label>
          Sale policy
          <select value={policy} onChange={(e) => keep(e.target.value)}>
            <option value="sell">Sell all available</option>
            <option value="keep">Maintain a reserve</option>
            <option value="all">Stockpile everything</option>
          </select>
        </label>
      )}
      {act === "allocate" && (
        <label>
          Purpose
          <select
            value={purpose}
            onChange={(e) => kind(e.target.value as Purpose)}
          >
            {Object.entries(purposes).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      )}
      {act === "allocate" && purpose === "artisan" && (
        <label>
          Proprietor conversation
          <select value={thread} onChange={(e) => chat(e.target.value)}>
            <option value="">Choose an active chat</option>
            {stock.chats.map((c) => (
              <option key={c.thread} value={c.thread}>
                {c.label}
              </option>
            ))}
          </select>
          {!stock.chats.length && (
            <small>
              Start a conversation with the proprietor in World first.
            </small>
          )}
        </label>
      )}
      {act === "gift" && (
        <label>
          Recipient
          <select
            value={who}
            onChange={(e) => select(e.target.value as typeof who)}
          >
            <option value="character">Player character</option>
            <option value="npc">NPC</option>
            <option value="institution">Institution</option>
          </select>
        </label>
      )}
      {(act === "gift" || act === "move") && (
        <label>
          {act === "move"
            ? "Holding name"
            : who === "character"
              ? "Exact character name"
              : "Recipient name"}
          <input
            required
            maxLength={120}
            value={name}
            onChange={(e) => recipient(e.target.value)}
          />
        </label>
      )}
      {act === "move" && (
        <>
          {plan.own.map((p) => (
            <button
              type="button"
              className="secondary-action"
              key={p.name + p.hub}
              onClick={() => {
                recipient(p.name);
                where(p.hub);
              }}
            >
              {p.name} · {p.hub}
            </button>
          ))}
          <label>
            Regional hex
            <input
              required
              value={hub}
              maxLength={12}
              onChange={(e) => where(e.target.value)}
            />
          </label>
        </>
      )}
      {act === "sell" && (
        <label>
          Buyer
          <select required value={hub} onChange={(e) => where(e.target.value)}>
            <option value="">Choose a market</option>
            {plan.partners
              .filter(
                (p) =>
                  p.outbound &&
                  !isMineral(good) &&
                  tradeQuote(p, good, false, 1).limit > 0,
              )
              .map((p) => (
                <option key={p.hub} value={p.hub}>
                  {p.name}
                </option>
              ))}
          </select>
        </label>
      )}
      {(act !== "policy" || policy === "keep") && (
        <label>
          {act === "policy"
            ? "Keep (" + unit + ")"
            : project
              ? "Required at 100% (lb)"
              : "Quantity (" + unit + ")"}
          <input
            type="number"
            required
            inputMode="decimal"
            min={project ? 0.001 : lotStep(good)}
            step={project ? 0.001 : lotStep(good)}
            value={qty}
            onChange={(e) => set(e.target.value)}
          />
        </label>
      )}
      {(act === "gift" || act === "allocate") && (
        <label className="store-wide">
          {act === "gift" ? "Message (optional)" : "Request for the DM"}
          <input
            value={note}
            required={act === "allocate"}
            maxLength={400}
            onChange={(e) => write(e.target.value)}
          />
        </label>
      )}
      <div aria-live="polite" className="store-wide">
        {act === "policy" &&
          "At month end, merchants offer only the surplus to profitable buyers. Reserves remain available for your orders."}
        {act === "gift" &&
          (who === "character"
            ? "The character can collect or arrange delivery under World → Mounts & wagons."
            : "The gift leaves your stores immediately.")}
        {act === "allocate" && (
          <>
            Goods stay here until the DM rules.{" "}
            {project && amount > 0 && material(l, amount) + " required."}
          </>
        )}
        {act === "move" &&
          hub &&
          (route
            ? route.via +
              " · " +
              fmt(route.days) +
              " travel days · " +
              fmt(freight) +
              " cp from treasury · Up to " +
              fmt(Math.floor(route.room / lotWeight(good))) +
              " " +
              unit +
              " today."
            : "No open route.")}
        {act === "sell" && q && (
          <>
            Up to {fmt(limit)} {unit} · {fmt(q.priceCp)} cp each · Buyer pays
            freight.
          </>
        )}
        {act !== "policy" && amount > l.available && " Insufficient stock."}
      </div>
      <button disabled={disabled} className="secondary-action">
        {act === "policy"
          ? "Save sale policy"
          : act === "gift"
            ? "Send gift now"
            : act === "move"
              ? "Dispatch transfer"
              : act === "allocate"
                ? "Commit goods for review"
                : act === "feed"
                  ? "Release food to residents"
                  : "Sell for " + fmt(each) + " cp"}
      </button>
    </form>
  );
}
function ManorGood({
  line: l,
  data,
  send,
  editable,
}: {
  line: StoredLine;
  data: HoldingRecord;
  send: Send;
  editable: boolean;
}) {
  const name = lotName(l);
  const unit = lotUnit(l.good);
  const legacy =
    l.stockpilePercent == null &&
    typeof l.reserve === "number" &&
    l.reserve > 0;
  const saved =
    l.stockpilePercent ?? (l.reserve === "all" ? 100 : legacy ? undefined : 0);
  const [field, change] = useState(saved == null ? "" : String(saved));
  const percent = Number(field);
  const valid =
    field !== "" && Number.isInteger(percent) && percent >= 0 && percent <= 100;
  const sell = saleQuantity(
    l.available,
    l.reserve,
    valid ? percent : undefined,
  );
  const proceeds =
    data.monthlyAccounts?.next.sales?.find(
      (s) => s.label === saleLabel(name, true),
    )?.cp ?? 0;
  return (
    <>
      <div className="manor-stock">
        <div>
          <strong>{name}</strong>
          <small>{commodities[l.good].source}</small>
        </div>
        <div>
          In store
          <strong>
            {fmt(roundStock(l.available + l.committed))} {unit}
          </strong>
        </div>
        <div>
          Sales this month
          <strong>{silver(proceeds / coinValueInCopper.sp)}</strong>
        </div>
        <div className="manor-split">
          {editable ? (
            <label>
              Stockpile{" "}
              <input
                aria-label={name + " stockpile percentage"}
                type="number"
                min="0"
                max="100"
                step="1"
                inputMode="numeric"
                value={field}
                onChange={(e) => change(e.target.value)}
              />
              %
            </label>
          ) : (
            saved != null && <span>Stockpile {saved}%</span>
          )}
          <span aria-live="polite">
            {valid
              ? "Sell " + (100 - percent) + "%"
              : legacy && !field
                ? "Fixed reserve"
                : "Enter 0–100%"}
          </span>
          {editable && (
            <button
              type="button"
              className="secondary-action"
              disabled={!valid || saved === percent}
              aria-label={"Save " + name + " split"}
              onClick={() =>
                send({
                  action: "stockPolicy",
                  lot: lotRef(l),
                  keep: { percent },
                })
              }
            >
              Save
            </button>
          )}
        </div>
      </div>
      {legacy && (
        <small>
          Keeping {fmt(Number(l.reserve))} {unit} until a percentage is saved.
        </small>
      )}
      {l.committed > 0 && (
        <small>
          {fmt(l.committed)} {unit} set aside for orders are excluded from this
          split.
        </small>
      )}
      {l.available > 0 && (valid || legacy) && (
        <small>
          At current stock, keep {fmt(roundStock(l.available - sell))} {unit}{" "}
          and offer {fmt(sell)} {unit} for sale.
        </small>
      )}
    </>
  );
}

export function CommodityStores({
  data,
  refresh,
  locked,
}: {
  data: HoldingRecord;
  refresh: () => void;
  locked?: boolean;
}) {
  const { save, busy, error } = useForecastCommand({ data, refresh });
  const plan = data.supplyPlan,
    stock = plan?.commodities;
  if (!plan || !stock) return null;
  const send: Send = (body) =>
    void save({
      op: "supply",
      version: plan.version,
      harvest: data.harvest!.next,
      ...body,
    });
  const editable = !locked && data.heldAt == null;
  const pending = stock.entries.filter((a) => a.used == null),
    past = stock.entries.filter((a) => a.used != null);
  const describe = (a: Allocation) => (
    <>
      <strong>
        {a.purpose === "gift"
          ? "Gift"
          : a.purpose === "transfer"
            ? "Transfer"
            : purposes[a.purpose]}{" "}
        · {material(a, a.amount)}
      </strong>
      <small>
        {a.day} · {a.location}
      </small>
      <p>{a.note}</p>
    </>
  );
  return (
    <section
      aria-label="Commodity stores"
      className="territory-development-card territory-income-card upkeep commodity-stores"
    >
      <div className="territory-card-heading">
        <span className="territory-section-icon">
          <Warehouse size={19} />
        </span>
        <div>
          <h3>{data.name} · Manor stores</h3>
          <p>
            The manor receives rent at harvest and transfers from other
            holdings. These settings apply only to the manor’s goods. The
            manor’s 10% share of local textile sales appears separately in
            Monthly accounts.
          </p>
        </div>
      </div>
      <fieldset disabled={busy || !editable}>
        {pending.length > 0 && (
          <h4>
            {data.review ? "Needs a ruling" : "Awaiting the DM"} ·{" "}
            {pending.length}
          </h4>
        )}
        {pending.map((a) => (
          <article key={a.id}>
            {describe(a)}
            {data.review && editable && <Resolve entry={a} send={send} />}
          </article>
        ))}
        {error && <p role="alert">{error}</p>}
        <p>
          {data.heldAt != null ? "On hold. " : ""}Choose how much to keep each
          month. Merchants offer the rest for sale at month end. Unsold goods
          stay here. Net sales go into the treasury and Monthly accounts on
          delivery.
        </p>
        {stock.lines.map((l) => {
          const id = [l.good, l.grade, l.mine].join("/");
          const ore = isMineral(l.good);
          const canChange = editable && !data.review;
          return (
            <div key={id} className="manor-line">
              {ore ? (
                <div>
                  <strong>{lotName(l)}</strong> · {l.location} · In store{" "}
                  {fmt(roundStock(l.available + l.committed))} lb
                  <small>
                    {l.reserve === "all"
                      ? "Stockpile everything"
                      : l.reserve
                        ? "Keep " + fmt(l.reserve) + " lb"
                        : "Sell all available"}
                  </small>
                </div>
              ) : (
                <ManorGood
                  line={l}
                  data={data}
                  send={send}
                  editable={canChange}
                />
              )}
              {canChange && (
                <details>
                  <summary>
                    {ore
                      ? "Manage " + lotName(l) + " · " + l.location
                      : "Other actions"}
                  </summary>
                  <StockEditor line={l} data={data} send={send} save={save} />
                </details>
              )}
            </div>
          );
        })}
      </fieldset>
      {!!past.length && (
        <details>
          <summary>Allocation history ({past.length})</summary>
          {past.map((a) => (
            <article key={a.id}>
              {describe(a)}
              {a.ruling && (
                <p>
                  {a.closed} · Used {fmt(a.used!)} · Released{" "}
                  {fmt(roundStock(a.amount - a.used!))} {lotUnit(a.good)} ·{" "}
                  {a.ruling}
                </p>
              )}
            </article>
          ))}
        </details>
      )}
    </section>
  );
}
