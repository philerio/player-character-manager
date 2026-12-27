import { useState, useRef } from "react";
import { coinValueInCopper, type CoinType } from "../../shared/coins";
import { postSheetAction } from "../google-sheets-api";
import { errorMessage } from "../app/errors";
import {
  rateLabel,
  type Care,
  type CareCommand,
  type Need,
} from "../../shared/hospitality";
import "./Hospitality.css";
const clock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
type Action = Omit<CareCommand, "characterId" | "commandId">;
export function TravelCare({
  id,
  care,
  meals = true,
}: {
  id: string;
  care: Care;
  meals?: boolean;
}) {
  const { bedrest, needs, good, until } = care;
  const [busy, wait] = useState(false),
    [message, report] = useState("");
  const sending = useRef(false);
  async function act(data: Action) {
    if (sending.current) return;
    sending.current = true;
    wait(true);
    report("");
    try {
      await postSheetAction("world.travelCare", {
        ...data,
        characterId: id,
        commandId: crypto.randomUUID(),
      });
      report(
        data.operation === "give"
          ? "Supplies sent."
          : data.operation === "ask"
            ? "Help requested."
            : data.operation === "end"
              ? "Bedrest ended."
              : "Meal preference saved.",
      );
      window.dispatchEvent(
        new CustomEvent("pcm-wallet-changed", { detail: id }),
      );
    } catch (e) {
      report(errorMessage(e));
    } finally {
      window.dispatchEvent(new Event("pcm-travel-changed"));
      sending.current = false;
      wait(false);
    }
  }
  if (!meals && !bedrest && !until && !needs.length && !message) return null;
  return (
    <section className="travel-care">
      {bedrest && (
        <div>
          <strong>
            Complete bedrest · {bedrest.completed} of {bedrest.days} days
          </strong>
          <p>Next full day · {clock.format(bedrest.next)} ET</p>
          <button
            disabled={busy}
            onClick={() => void act({ operation: "end", id: bedrest.id })}
          >
            End rest early
          </button>
        </div>
      )}
      {until && (
        <p>Rest after missed supper · until {clock.format(until)} ET</p>
      )}
      {needs.map((n) => (
        <Request key={n.id} n={n} act={act} busy={busy} />
      ))}
      {message && <p role="status">{message}</p>}
      {meals && (
        <label className="travel-meal">
          Roadside meals
          <select
            value={good ? "good" : "poor"}
            disabled={busy}
            onChange={(e) =>
              void act({
                operation: e.target.value === "good" ? "good" : "poor",
              })
            }
          >
            <option value="poor">Poor</option>
            <option value="good">Good when affordable</option>
          </select>
        </label>
      )}
    </section>
  );
}
function Request({
  n,
  act,
  busy,
}: {
  n: Need;
  act: (a: Action) => Promise<void>;
  busy: boolean;
}) {
  const [gift, choose] = useState<CoinType | "standard" | "iron" | "grain">(
      n.price ? "cp" : n.animal ? "grain" : "standard",
    ),
    [q, set] = useState(String(n.price ?? 1));
  const coins = gift !== "standard" && gift !== "iron" && gift !== "grain",
    unit = coins ? coinValueInCopper[gift] : 1,
    minimum = coins ? Math.ceil((n.price ?? 1) / unit) : 1;
  return (
    <div className="meal-request">
      <strong>
        {n.animal
          ? (n.own ? "Your mount" : n.traveler + "’s mount") +
            " needs feed · " +
            n.animal
          : n.own
            ? "You need supper"
            : n.traveler + " needs supper"}{" "}
        · {n.place}
      </strong>
      <p>
        {n.price
          ? "Inn · " + rateLabel(n.price)
          : n.animal
            ? "Camp · one day of grain"
            : "Camp · one ration"}{" "}
        · Help by {clock.format(n.deadline)} ET
      </p>
      {n.own ? (
        n.asked ? (
          <p>Waiting for the party</p>
        ) : (
          <button
            disabled={busy}
            onClick={() => void act({ operation: "ask", id: n.id })}
          >
            Ask party for help
          </button>
        )
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void act({
              operation: "give",
              id: n.id,
              gift: coins ? "coins" : gift,
              quantity: Number(q) * unit,
            });
          }}
        >
          <select
            aria-label="Gift"
            value={gift}
            onChange={(e) => {
              const next = e.target.value as typeof gift;
              choose(next);
              set(
                String(
                  next === "standard" || next === "iron" || next === "grain"
                    ? 1
                    : Math.ceil((n.price ?? 1) / coinValueInCopper[next]),
                ),
              );
            }}
          >
            {n.price !== null &&
              ["cp", "sp", "gp", "pp"].map((code) => (
                <option key={code} value={code}>
                  Money in {code}
                </option>
              ))}
            {n.animal ? (
              <option value="grain">Horse grain days</option>
            ) : (
              <>
                <option value="standard">Standard ration days</option>
                <option value="iron">Iron ration days</option>
              </>
            )}
          </select>
          <input
            required
            aria-label="Amount to give"
            type="number"
            min={minimum}
            max={Math.floor(1000000 / unit)}
            value={q}
            onChange={(e) => set(e.target.value)}
          />
          <small>
            Cover {n.animal ? "missed feedings" : "open meals"} from this leg
            first. Any extra goes to {n.traveler}.
          </small>
          <button disabled={busy}>
            Give{" "}
            {coins
              ? rateLabel(Number(q) * unit)
              : q + (q === "1" ? " day of food" : " days of food")}
          </button>
        </form>
      )}
    </div>
  );
}
