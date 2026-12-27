import { useEffect, useRef, useState } from "react";
import {
  cures,
  healingDice,
  templeSpells,
  type Cure,
  type TempleOrder,
  type TempleMenu,
  type TempleReceipt,
} from "../../shared/temple";
import type { ShopVisit } from "../../shared/provisioner";
import {
  clericRates,
  clericPrompt,
  type ClericService,
} from "../../shared/clericRates";
import { coinValueInCopper, type CoinType } from "../../shared/coins";
import { rateLabel } from "../../shared/hospitality";
import { postSheetAction } from "../google-sheets-api";
import { errorMessage } from "../app/errors";
import "./Hospitality.css";
import "./Temple.css";

export function Temple({
  visit,
  label,
  page,
  lock,
}: {
  visit: ShopVisit;
  label: string;
  page: "donation" | "healing" | "cleric";
  lock: (busy: boolean) => void;
}) {
  const donate = page === "donation";
  const [selected, select] = useState("");
  const { characterId, visit: version, key, hexId, serviceId } = visit;
  const [menu, setMenu] = useState<TempleMenu>(),
    [attempt, reload] = useState(0),
    [choice, choose] = useState<Cure>(),
    [amount, enter] = useState(""),
    [coin, denom] = useState<CoinType>("gp"),
    [problem, fail] = useState(""),
    [busy, wait] = useState(false),
    [receipt, record] = useState<TempleReceipt>();
  const pending = useRef<TempleOrder | undefined>(undefined);
  useEffect(() => {
    let live = true;
    postSheetAction("world.temple", {
      characterId,
      visit: version,
      key,
      hexId,
      serviceId,
    }).then(
      (data) => {
        if (live) setMenu(data);
      },
      (error) => {
        if (live) fail(errorMessage(error));
      },
    );
    return () => {
      live = false;
    };
  }, [characterId, version, key, hexId, serviceId, attempt]);
  const spell = cures.find((c) => c.id === choice);
  const cost = donate
    ? Number(amount) * coinValueInCopper[coin]
    : (spell?.gp ?? 0) * coinValueInCopper.gp;
  const valid =
    Number.isSafeInteger(cost) &&
    cost > 0 &&
    (!donate || Number.isSafeInteger(Number(amount)));
  const injured =
    menu &&
    menu.hp !== null &&
    menu.max !== null &&
    menu.hp > 0 &&
    menu.hp < menu.max;
  function refresh() {
    pending.current = undefined;
    fail("");
    setMenu(undefined);
    choose(undefined);
    enter("");
    reload((x) => x + 1);
  }
  async function pay() {
    if (
      !menu ||
      busy ||
      !valid ||
      cost > menu.balance ||
      (!donate && (!choice || !injured))
    )
      return;
    lock(true);
    wait(true);
    fail("");
    try {
      pending.current ??= {
        ...visit,
        commandId: crypto.randomUUID(),
        quoteId: menu.quoteId,
        ...(donate
          ? { choice: "donate", donation: cost }
          : { choice: choice! }),
      };
      const result = await postSheetAction(
        "world.templeOrder",
        pending.current,
      );
      record(result.receipt);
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
  const services = clericRates(menu?.maxSpellLevel ?? 4);
  const chosen = services.find((s) => s.name === selected) ?? services[0];
  const heal = services.find((s) => s.name === "Heal");
  function request(service?: ClericService) {
    const { characterId, ...at } = visit;
    window.dispatchEvent(
      new CustomEvent("pcm-open-chat", {
        detail: {
          characterId,
          at,
          prompt: service
            ? clericPrompt(service)
            : "I’d like to ask about special healing. ",
        },
      }),
    );
  }
  const healed = receipt?.healing;
  return (
    <section className="hospitality temple">
      <h2>{label}</h2>
      {receipt && (
        <p role="status" className="service-receipt">
          {healed ? (
            <>
              {cures.find((c) => c.id === receipt.choice)?.name} · Rolled{" "}
              {healed.roll}. Restored {healed.after - healed.before} HP (
              {healed.before} → {healed.after}/{healed.max}). Paid{" "}
              {rateLabel(receipt.cost)}.
            </>
          ) : (
            <>
              Donated {rateLabel(receipt.cost)} to {label}. Recorded in Wallet.
            </>
          )}
        </p>
      )}
      <h3>
        {donate
          ? "Make a donation"
          : page === "cleric"
            ? "Hire a cleric"
            : "Seek healing"}
      </h3>
      {problem && (
        <p role="alert">
          {problem}{" "}
          <button disabled={busy} onClick={refresh}>
            Refresh temple
          </button>
        </p>
      )}
      {!menu ? (
        !problem && <p role="status">Checking your visit…</p>
      ) : page === "cleric" ? (
        <div className="cleric-hire">
          <p>
            Choose a spell to see the temple’s rate. The DM confirms the fee and
            result in chat. Settle payment manually.
          </p>
          <div className="temple-amount">
            <label>
              Cleric spell
              <select
                value={chosen.name}
                onChange={(e) => select(e.target.value)}
              >
                {Array.from(new Set(services.map((s) => s.level))).map(
                  (level) => (
                    <optgroup key={level} label={"Level " + level}>
                      {services
                        .filter((s) => s.level === level)
                        .map((s) => (
                          <option key={s.name}>{s.name}</option>
                        ))}
                    </optgroup>
                  ),
                )}
              </select>
            </label>
          </div>
          <div className="temple-balance">
            <span>
              Level {chosen.level} · {chosen.name}
            </span>
            <strong>{chosen.rate}</strong>
          </div>
          <button
            type="button"
            className="shop-buy"
            onClick={() => request(chosen)}
          >
            Request {chosen.name}
          </button>
          <p>
            For wound cures, choose Seek healing.
            {menu.maxSpellLevel === 4 && " Visit a city for levels 5–7."}
          </p>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void pay();
          }}
        >
          <div className="temple-balance">
            <span>
              Available Purse{" "}
              <strong>
                {menu.balance ? rateLabel(menu.balance) : "Empty"}
              </strong>
            </span>
            {!donate && menu.hp !== null && menu.max !== null && (
              <strong>
                {menu.hp} / {menu.max} HP
              </strong>
            )}
          </div>
          {donate ? (
            <>
              <div className="temple-amount">
                <label>
                  Amount
                  <input
                    type="number"
                    inputMode="numeric"
                    min="1"
                    step="1"
                    required
                    placeholder="0"
                    disabled={busy || !!pending.current}
                    value={amount}
                    onChange={(e) => enter(e.target.value)}
                  />
                </label>
                <label>
                  Coin
                  <select
                    value={coin}
                    onChange={(e) => denom(e.target.value as CoinType)}
                    disabled={busy || !!pending.current}
                  >
                    <option value="pp">Platinum</option>
                    <option value="gp">Gold</option>
                    <option value="sp">Silver</option>
                    <option value="cp">Copper</option>
                  </select>
                </label>
              </div>
              <p>
                The DM can see your character’s name, the temple, the date and
                the amount.
              </p>
            </>
          ) : (
            <>
              {!injured && (
                <p>
                  {menu.hp === null || menu.max === null
                    ? "Enter current and maximum HP on your sheet first."
                    : menu.hp <= 0
                      ? "Ask the temple for help with a character at zero HP or below."
                      : "You’re already at full HP."}
                </p>
              )}
              {menu.spells.length ? (
                <>
                  <fieldset
                    disabled={busy || !!pending.current || !injured}
                    className="temple-spells"
                  >
                    <legend>Choose a spell</legend>
                    {templeSpells(menu.spells).map((c) => (
                      <label key={c.id}>
                        <input
                          type="radio"
                          name="spell"
                          value={c.id}
                          checked={choice === c.id}
                          onChange={() => choose(c.id)}
                        />
                        <span>
                          {c.name}
                          <small>{healingDice(c)} HP</small>
                        </span>
                        <strong>{c.gp} gp</strong>
                      </label>
                    ))}
                  </fieldset>
                  <p>
                    The fee covers one casting. Healing stops at maximum HP.
                    Conditions are handled separately.
                  </p>
                </>
              ) : (
                <p>Ask the clergy about healing in chat.</p>
              )}
            </>
          )}
          {valid &&
            (cost > menu.balance ? (
              <p role="alert">
                You need {rateLabel(cost - menu.balance)} more in your purse.
              </p>
            ) : (
              <p>
                After payment{" "}
                <strong>
                  {menu.balance === cost
                    ? "Empty"
                    : rateLabel(menu.balance - cost)}
                </strong>
              </p>
            ))}
          {(donate || (injured && menu.spells.length > 0)) && (
            <button
              className="service-buy"
              disabled={busy || !valid || cost > menu.balance}
            >
              {busy
                ? "Recording…"
                : pending.current
                  ? "Retry payment"
                  : donate
                    ? valid
                      ? "Donate " + rateLabel(cost)
                      : "Donate"
                    : spell
                      ? "Cast for " + rateLabel(cost)
                      : "Cast spell"}
            </button>
          )}
        </form>
      )}
      {page === "healing" && menu && (
        <div className="temple-requests">
          {heal && (
            <>
              <p>
                <strong>Heal</strong> · {heal.rate}. The DM rules on healing and
                conditions in chat. Settle payment manually.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => request(heal)}
              >
                Request Heal
              </button>{" "}
            </>
          )}
          <button type="button" disabled={busy} onClick={() => request()}>
            Ask about other healing
          </button>
        </div>
      )}
    </section>
  );
}
