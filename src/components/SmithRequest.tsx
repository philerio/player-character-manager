import { useEffect, useState } from "react";
import type { ShopVisit } from "../../shared/provisioner";
import { repairItems, type Smith } from "../../shared/resale";
import type { GearItem } from "../../shared/gear";
import { postSheetAction } from "../google-sheets-api";
import { errorMessage } from "../app/errors";
import "./Hospitality.css";
import "./EquipmentService.css";

export function SmithRequest({
  visit,
  trade,
  repair,
}: {
  visit: ShopVisit;
  trade: Smith;
  repair: boolean;
}) {
  const { characterId, ...at } = visit;
  const [items, list] = useState<GearItem[]>(),
    [id, pick] = useState(""),
    [detail, describe] = useState(""),
    [materials, offer] = useState(""),
    [error, report] = useState(""),
    [rev, refresh] = useState(0);
  useEffect(() => {
    if (!repair) return;
    let active = true;
    report("");
    list(undefined);
    postSheetAction("gear.read", { characterId })
      .then((book) => {
        if (active && book.characterId === characterId) {
          const gear = repairItems(book.items, trade);
          list(gear);
          pick(gear.length === 1 ? gear[0].id : "");
        }
      })
      .catch((e) => {
        if (active) report(errorMessage(e));
      });
    return () => {
      active = false;
    };
  }, [characterId, repair, rev, trade]);
  const task =
    trade === "Armorer"
      ? "armor"
      : trade === "Weaponsmith"
        ? "a weapon"
        : "custom work";
  const selected = items?.find((i) => i.id === id);
  const prompt = repair
    ? "Could you repair my " +
      selected?.name +
      "? " +
      detail.trim() +
      "\nWhat would it cost and when could I collect it?"
    : "I’d like to commission " +
      task +
      ". " +
      detail.trim() +
      (materials.trim()
        ? "\nMaterials I can offer — " + materials.trim()
        : "") +
      "\nWhat materials, price and time would this require?";
  const ready = !!detail.trim() && (!repair || !!selected);
  return (
    <section className="hospitality equipment-service">
      <h3>{repair ? "Request a repair" : "Commission " + task}</h3>
      {error ? (
        <p role="alert">
          {error} <button onClick={() => refresh((x) => x + 1)}>Retry</button>
        </p>
      ) : repair && !items ? (
        <p role="status">Checking your equipment…</p>
      ) : repair && !items?.length ? (
        <p>
          No matching{" "}
          {trade === "Weaponsmith"
            ? "weapons"
            : trade === "Armorer"
              ? "armor"
              : "basic weapons or armor"}{" "}
          in your gear.
        </p>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!ready) return;
            window.dispatchEvent(
              new CustomEvent("pcm-open-chat", {
                detail: { characterId, at, prompt },
              }),
            );
          }}
        >
          {repair && (
            <label>
              Item to repair
              <select
                required
                value={id}
                onChange={(e) => pick(e.target.value)}
              >
                <option value="">Choose equipment</option>
                {items?.map((i, index) => (
                  <option key={i.id} value={i.id}>
                    {index + 1}. {i.name}
                    {i.location === "equipped" ? " · equipped" : ""}
                    {i.quantity > 1 ? " × " + i.quantity : ""}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            {repair ? "Describe the damage" : "What would you like made?"}
            <textarea
              required
              rows={3}
              maxLength={1000}
              value={detail}
              onChange={(e) => describe(e.target.value)}
              placeholder={
                repair
                  ? "What needs fixing?"
                  : "Include the design, quantity and any special requirements."
              }
            />
          </label>
          {!repair && (
            <>
              <label>
                Materials offered (optional)
                <input
                  maxLength={380}
                  value={materials}
                  placeholder="For example, mithral from my holding"
                  onChange={(e) => offer(e.target.value)}
                />
              </label>
              <p className="equipment-note">
                After agreeing on materials, use Artisan commission in your
                holding’s stores and select this conversation to commit stock.
              </p>
            </>
          )}
          <p>
            Agree on terms in chat. Record payment and gear changes manually.
          </p>
          <button className="service-buy" type="submit" disabled={!ready}>
            Review in chat
          </button>
        </form>
      )}
    </section>
  );
}
