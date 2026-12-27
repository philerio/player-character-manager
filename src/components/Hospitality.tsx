import { useState, useEffect, useRef } from "react";
import {
  choices,
  isRoom,
  offerings,
  rateLabel,
  serviceNames,
  serviceTerms,
  type Menu,
  type ServiceChoice,
  type RateBook,
  type Stay,
} from "../../shared/hospitality";
import type { ShopVisit } from "../../shared/provisioner";
import { postSheetAction } from "../google-sheets-api";
import { errorMessage } from "../app/errors";
import "./Hospitality.css";

const requests = {
  "Gather rumors": "What news or rumors have you heard lately?",
  Carouse: "I’d like to spend the evening carousing. ",
  "Seek employment": "Do you know of anyone looking to hire adventurers?",
  "DM request": "I’d like to request a ruling about ",
};
function dates(order: Stay) {
  return order.start + (order.start === order.end ? "" : " – " + order.end);
}
const unit = (k: ServiceChoice) =>
  isRoom(k)
    ? "night"
    : k === "board"
      ? "day"
      : ["slop", "poor", "meal", "feast"].includes(k)
        ? "meal"
        : "pint";
export function InnMenu({
  visit,
  label,
  lock,
}: {
  visit: ShopVisit;
  label: string;
  lock: (v: boolean) => void;
}) {
  const [menu, set] = useState<Menu>(),
    [choice, pick] = useState<ServiceChoice>(),
    [count, change] = useState("1"),
    [problem, fail] = useState(""),
    [busy, wait] = useState(false),
    [attempt, retry] = useState(0),
    [receipt, record] = useState<Stay>();
  const request = useRef<string | undefined>(undefined);
  const [bedrest, rest] = useState(false);
  const { characterId, visit: version, key, hexId, serviceId } = visit;
  useEffect(() => {
    let active = true;
    void postSheetAction("world.menu", {
      characterId,
      visit: version,
      key,
      hexId,
      serviceId,
    }).then(
      (data) => {
        if (active) set(data);
      },
      (e) => {
        if (active) fail(errorMessage(e));
      },
    );
    return () => {
      active = false;
    };
  }, [characterId, version, key, hexId, serviceId, attempt]);
  const quantity = Number(count);
  const valid = Number.isInteger(quantity) && quantity >= 1 && quantity <= 30;
  const order =
    menu && choice && valid ? serviceTerms(menu, choice, quantity) : undefined;
  function refresh() {
    set(undefined);
    pick(undefined);
    request.current = undefined;
    fail("");
    retry((x) => x + 1);
  }
  async function buy() {
    if (!menu || !choice || !order || busy || order.cost > menu.balance) return;
    lock(true);
    wait(true);
    fail("");
    try {
      request.current ??= crypto.randomUUID();
      const result = await postSheetAction("world.serviceOrder", {
        ...visit,
        commandId: request.current,
        choice,
        quantity,
        quoteId: menu.quoteId,
        bedrest,
      });
      record(result.order);
      if (bedrest) window.dispatchEvent(new Event("pcm-travel-changed"));
      window.dispatchEvent(
        new CustomEvent("pcm-wallet-changed", { detail: characterId }),
      );
      refresh();
    } catch (e) {
      fail(errorMessage(e));
    } finally {
      lock(false);
      wait(false);
    }
  }
  return (
    <section className="hospitality">
      <h2>{label}</h2>
      {receipt && (
        <p className="service-receipt" role="status">
          {serviceNames[receipt.choice]} × {receipt.quantity} · {dates(receipt)}{" "}
          · {rateLabel(receipt.cost)} paid
        </p>
      )}
      {problem && (
        <p role="alert">
          {problem}{" "}
          <button disabled={busy} onClick={refresh}>
            Reload menu
          </button>
        </p>
      )}
      {!menu && !problem && <p role="status">Checking your visit…</p>}
      {menu && (
        <>
          <p>
            Available Purse · {menu.balance ? rateLabel(menu.balance) : "Empty"}
          </p>
          {choice ? (
            <div className="service-review">
              <h3>{serviceNames[choice]}</h3>
              {isRoom(choice) && menu.starts.room === menu.day && (
                <>
                  <label className="rest-choice">
                    <input
                      type="checkbox"
                      checked={bedrest}
                      disabled={busy}
                      onChange={(e) => {
                        rest(e.target.checked);
                        request.current = undefined;
                      }}
                    />{" "}
                    Spend full days in complete bedrest
                  </label>
                  <small>
                    Recover HP after each full day. Rest prevents travel,
                    encounters and spellcasting. End early from World. Unused
                    nights are not refunded.
                  </small>
                </>
              )}
              <label>
                Number of {unit(choice)}s{" "}
                <input
                  type="number"
                  min="1"
                  max="30"
                  value={count}
                  disabled={busy}
                  onChange={(e) => {
                    change(e.target.value);
                    request.current = undefined;
                  }}
                />
              </label>
              {order ? (
                <p>
                  {dates(order)} · {rateLabel(menu.prices[choice])} per{" "}
                  {unit(choice)}
                  <br />
                  <strong>Total · {rateLabel(order.cost)}</strong>
                  {order.cost > menu.balance && " · Insufficient funds"}
                </p>
              ) : (
                <p>Choose 1 to 30.</p>
              )}
              <button
                className="service-buy"
                disabled={busy || !order || order.cost > menu.balance}
                onClick={() => void buy()}
              >
                {busy ? "Recording…" : "Confirm purchase"}
              </button>
              <button
                disabled={busy}
                onClick={() => {
                  pick(undefined);
                  request.current = undefined;
                }}
              >
                Change selection
              </button>
            </div>
          ) : (
            <>
              <h3>{menu.type === "Inn" ? "Room & board" : "Food & drink"}</h3>
              {offerings(menu.type, menu.city).map((k) => (
                <button
                  key={k}
                  className="service-row"
                  onClick={() => {
                    pick(k);
                    rest(false);
                    change("1");
                    record(undefined);
                    request.current = undefined;
                  }}
                >
                  <strong>{serviceNames[k]}</strong>{" "}
                  <span>
                    {rateLabel(menu.prices[k])} / {unit(k)}
                  </span>
                </button>
              ))}
              {menu.type === "Tavern" ? (
                <>
                  <h3>Ask at the tavern</h3>
                  <div className="tavern-requests">
                    {Object.entries(requests).map(([name, prompt]) => (
                      <button
                        key={name}
                        onClick={() =>
                          window.dispatchEvent(
                            new CustomEvent("pcm-open-chat", {
                              detail: {
                                characterId,
                                at: { visit: version, key, hexId, serviceId },
                                prompt,
                              },
                            }),
                          )
                        }
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                  <small>Review your request in chat before sending it.</small>
                </>
              ) : (
                <p>
                  Additional nights or days start after any you’ve already
                  booked here.
                </p>
              )}
            </>
          )}
          {menu.history.length > 0 && (
            <>
              <h3>Recent purchases here</h3>
              {menu.history.map((o, i) => (
                <div key={i} className="service-history">
                  {serviceNames[o.choice]} × {o.quantity} · {rateLabel(o.cost)}
                  <br />
                  <small>{dates(o)}</small>
                </div>
              ))}
            </>
          )}
        </>
      )}
    </section>
  );
}
export function HospitalitySettings() {
  const [rates, set] = useState<RateBook>(),
    [message, notify] = useState(""),
    [busy, wait] = useState(false);
  async function read() {
    wait(true);
    notify("");
    try {
      set(await postSheetAction("world.hospitalityRates", {}));
    } catch (e) {
      notify(errorMessage(e));
    } finally {
      wait(false);
    }
  }
  async function save() {
    if (!rates || busy) return;
    wait(true);
    notify("");
    try {
      set(
        await postSheetAction("world.hospitalitySave", {
          expectedVersion: rates.version,
          prices: rates.prices,
        }),
      );
      notify("Prices saved. Trips already underway keep their original price.");
    } catch (e) {
      notify(errorMessage(e));
    } finally {
      wait(false);
    }
  }
  return (
    <details
      className="hospitality-settings"
      onToggle={(e) => {
        if (e.currentTarget.open && !rates && !busy) void read();
      }}
    >
      <summary>Inn, tavern and stable prices</summary>
      <p>
        Campaign prices in copper. 10 cp = 1 sp · 200 cp = 1 gp. A roadside stay
        costs a common room plus the selected meal. The daily stable rate covers
        lodging and feed for one animal. Bookings and trips keep their original
        rate.
      </p>
      {rates && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div>
            {choices.map((k) => (
              <label key={k}>
                {serviceNames[k]}
                <input
                  type="number"
                  required
                  min="0"
                  max="1000000"
                  disabled={busy}
                  value={Number.isNaN(rates.prices[k]) ? "" : rates.prices[k]}
                  onChange={(e) =>
                    set({
                      ...rates,
                      prices: { ...rates.prices, [k]: e.target.valueAsNumber },
                    })
                  }
                />
              </label>
            ))}
          </div>
          <button disabled={busy}>Save prices</button>
        </form>
      )}
      {message && (
        <p role="status">
          {message}{" "}
          <button disabled={busy} onClick={() => void read()}>
            Reload
          </button>
        </p>
      )}
    </details>
  );
}
