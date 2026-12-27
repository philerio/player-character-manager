import { useState, useEffect, useRef } from "react";
import { rateLabel, plusDays } from "../../shared/hospitality";
import type { StableMenu as Menu } from "../../shared/stables";
import type { ShopVisit } from "../../shared/provisioner";
import { postSheetAction } from "../google-sheets-api";
import { errorMessage } from "../app/errors";

export function StableMenu({
  visit,
  label,
  lock,
}: {
  visit: ShopVisit;
  label: string;
  lock: (value: boolean) => void;
}) {
  const { characterId, hexId, visit: version, key, serviceId } = visit;
  const [menu, set] = useState<Menu>(),
    [mount, select] = useState(""),
    [days, setDays] = useState("1"),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [receipt, show] = useState(""),
    [rev, refresh] = useState(0);
  const sending = useRef(false);
  const retry = useRef<{ payload: string; commandId: string } | null>(null);
  useEffect(() => {
    let active = true;
    set(undefined);
    fail("");
    postSheetAction("world.stable", {
      characterId,
      hexId,
      visit: version,
      key,
      serviceId,
    })
      .then((m) => {
        if (active) {
          set(m);
          select(m.mounts[0]?.id ?? "");
        }
      })
      .catch((e) => {
        if (active) fail(errorMessage(e));
      });
    return () => {
      active = false;
    };
  }, [characterId, hexId, version, key, serviceId, rev]);
  const horse = menu?.mounts.find((a) => a.id === mount);
  const n = Number(days),
    valid = Number.isInteger(n) && n >= 1 && n <= 365;
  const price = valid && menu ? n * menu.daily : 0;
  async function confirm() {
    if (!menu || !horse || !valid || price > menu.balance || sending.current)
      return;
    sending.current = true;
    lock(true);
    wait(true);
    fail("");
    show("");
    const data = { ...visit, quoteId: menu.quoteId, mount, days: n };
    const payload = JSON.stringify(data);
    if (retry.current?.payload !== payload)
      retry.current = { payload, commandId: crypto.randomUUID() };
    try {
      const result = await postSheetAction("world.boardMount", {
        ...data,
        commandId: retry.current.commandId,
      });
      show(
        horse.name +
          " boarded through " +
          result.through +
          " · " +
          rateLabel(result.cost) +
          ". Collect in Mounts & wagons.",
      );
      refresh((x) => x + 1);
      window.dispatchEvent(
        new CustomEvent("pcm-wallet-changed", { detail: characterId }),
      );
      window.dispatchEvent(new Event("pcm-travel-changed"));
    } catch (e) {
      fail(errorMessage(e));
    } finally {
      sending.current = false;
      lock(false);
      wait(false);
    }
  }
  return (
    <section className="hospitality">
      <h2>{label}</h2>
      {receipt && (
        <p role="status" className="service-receipt">
          {receipt}
        </p>
      )}
      {error && (
        <p role="alert">
          {error} <button onClick={() => refresh((x) => x + 1)}>Refresh</button>
        </p>
      )}
      {!menu && !error && <p role="status">Checking mounts…</p>}
      {menu && (
        <>
          <h3>Stable and feed</h3>
          <p>
            {rateLabel(menu.daily)} per day · Purse{" "}
            {menu.balance ? rateLabel(menu.balance) : "empty"}
          </p>
          {horse ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void confirm();
              }}
            >
              <fieldset className="stable-choice" disabled={busy}>
                <legend>Choose a mount</legend>
                {menu.mounts.map((a, i) => (
                  <label key={a.id}>
                    <input
                      type="radio"
                      name="mount"
                      checked={a.id === mount}
                      onChange={() => select(a.id)}
                    />
                    {i + 1}. {a.name} · {a.pack} cn packed
                    {a.active ? " · Self" : ""}
                  </label>
                ))}
                <label>
                  Days to prepay{" "}
                  <input
                    type="number"
                    min="1"
                    max="365"
                    required
                    value={days}
                    onChange={(e) => setDays(e.target.value)}
                  />
                </label>
              </fieldset>
              {horse.active && (
                <p>
                  Boarding returns you to travel on foot. Any hitched wagon
                  stays here.
                </p>
              )}
              {valid && (
                <p className="service-history">
                  {menu.day} through {plusDays(menu.day, n - 1)}{" "}
                  <strong>{rateLabel(price)}</strong>
                </p>
              )}
              {price > menu.balance && <p>Not enough coins in your purse.</p>}
              <p>
                Today counts as the first day. Your mount and its packs stay
                here until pickup. Extra days cost {rateLabel(menu.daily)} each,
                paid on collection.
              </p>
              <button
                className="service-buy"
                disabled={busy || !valid || price > menu.balance}
              >
                {busy ? "Boarding…" : "Board mount · " + rateLabel(price)}
              </button>
            </form>
          ) : (
            <p>
              No individual mounts available here. List each horse or pony
              separately in Gear.
            </p>
          )}
          <p>
            Pick up through <strong>Mounts & wagons</strong> anywhere in this
            regional hex. Ordinary parking is free.
          </p>
        </>
      )}
    </section>
  );
}
