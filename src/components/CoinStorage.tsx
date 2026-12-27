import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import {
  locationSlot,
  type CoinStorage as Storage,
} from "../../shared/coinStorage";
import {
  coinValueInCopper,
  type CoinType,
  type CoinBalances,
} from "../../shared/coins";
import { postSheetAction } from "../google-sheets-api";
import { errorMessage } from "../app/errors";
import "./CoinStorage.css";

const coins = Object.keys(coinValueInCopper) as CoinType[];
const format = (b: CoinBalances) =>
  coins
    .filter((c) => b[c])
    .map((c) => b[c].toLocaleString() + " " + c)
    .join(" · ") || "Empty";
const sum = (b: CoinBalances) => coins.reduce((total, c) => total + b[c], 0);
const empty = { pp: "", gp: "", sp: "", cp: "" };
export function CoinStorage({
  visit,
  close,
}: {
  visit: import("../../shared/provisioner").ShopVisit;
  close: () => void;
}) {
  const { characterId } = visit;
  const ref = useRef<HTMLDialogElement>(null),
    running = useRef(false);
  const [data, show] = useState<Storage>();
  const [attempt, refresh] = useState(0);
  const [note, locate] = useState("");
  const [amounts, set] = useState(empty);
  const [store, storing] = useState(true);
  const [busy, saving] = useState(false);
  const [error, warn] = useState("");
  const [message, notify] = useState("");
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => {
    let live = true;
    postSheetAction("gear.storage", { characterId })
      .then((s) => {
        if (s.characterId !== characterId || !Array.isArray(s.locations))
          throw Error("Check the selected character.");
        if (live) show(s);
      })
      .catch((e) => {
        if (live) warn(errorMessage(e));
      });
    return () => {
      live = false;
    };
  }, [characterId, attempt]);
  const selected = data?.locations.find(
    (l) => locationSlot(l.location) === locationSlot(note),
  );
  const from = store ? data?.balance : selected?.balance;
  const values = Object.fromEntries(
    coins.map((c) => [c, Number(amounts[c])]),
  ) as CoinBalances;
  const invalid = coins.some(
    (c) =>
      !Number.isSafeInteger(values[c]) ||
      values[c] < 0 ||
      values[c] > (from?.[c] ?? 0),
  );
  const valid = !!(data && from && note.trim() && sum(values) && !invalid);
  function reset() {
    show(undefined);
    set(empty);
    locate("");
    storing(true);
    warn("");
    refresh((n) => n + 1);
  }
  async function move() {
    if (!data || !valid || running.current) return;
    running.current = true;
    saving(true);
    warn("");
    notify("");
    const location = selected?.location ?? note.trim();
    try {
      const result = await postSheetAction("gear.moveCoins", {
        ...visit,
        accountId: data.accountId,
        revision: data.revision,
        direction: store ? "store" : "retrieve",
        location,
        coins: values,
      });
      if (result.characterId !== characterId || !result.transferId)
        throw Error("Check the ledger before trying again.");
      notify(
        (store ? "Stored " : "Retrieved ") +
          format(values) +
          (store ? " at " : " from ") +
          location +
          ".",
      );
      window.dispatchEvent(
        new CustomEvent("pcm-wallet-changed", { detail: characterId }),
      );
      reset();
    } catch (e) {
      warn(errorMessage(e));
    } finally {
      running.current = false;
      saving(false);
    }
  }
  return createPortal(
    <dialog
      className="coin-store"
      ref={ref}
      aria-label="Coin storage"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      onClick={(e) => {
        if (!busy && e.target === ref.current) close();
      }}
    >
      <div>
        <header>
          <h2>Coin storage</h2>
          <button
            aria-label="Close coin storage"
            disabled={busy}
            onClick={close}
          >
            <X size={18} />
          </button>
        </header>
        <p>
          Set coins aside with a private note. They add no carried weight.
          Retrieve them free at any moneychanger.
        </p>
        {data?.deposits && (
          <section>
            <h3>Moneychanger deposits</h3>
            <p>
              Withdraw at any moneychanger in the settlement where you deposited
              the coins.
            </p>
            <ul>
              {data.deposits.map((d, i) => (
                <li key={i}>
                  <div>
                    <strong>{d.location}</strong>
                    <br />
                    {d.account} · {format(d.balance)}
                  </div>
                </li>
              ))}
            </ul>
            <h3>Personal stashes</h3>
          </section>
        )}
        {message && <p role="status">{message}</p>}
        {!data && !error && <p role="status">Checking balances…</p>}
        {data && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void move();
            }}
          >
            <fieldset disabled={busy}>
              <strong>Purse · {format(data.balance)}</strong>
              {data.locations.length > 0 && (
                <ul>
                  {data.locations.map((s) => (
                    <li key={s.location}>
                      <div>
                        <b>{s.location}</b>
                        <span>{format(s.balance)}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          locate(s.location);
                          storing(true);
                          set(empty);
                          notify("");
                          warn("");
                        }}
                      >
                        Store here
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          locate(s.location);
                          storing(false);
                          set(empty);
                          notify("");
                          warn("");
                        }}
                      >
                        Retrieve
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {store ? (
                <label>
                  Location note
                  <input
                    aria-label="Location note"
                    required
                    maxLength={120}
                    value={note}
                    onChange={(e) => {
                      locate(e.target.value);
                      notify("");
                    }}
                    placeholder="Where did you leave the coins?"
                  />
                </label>
              ) : (
                <div className="coin-source">
                  <strong>Retrieve from {note}</strong>
                  <button
                    type="button"
                    onClick={() => {
                      storing(true);
                      locate("");
                      set(empty);
                    }}
                  >
                    Cancel retrieval
                  </button>
                </div>
              )}
              <div className="coin-inputs">
                {coins.map((c) => (
                  <label key={c}>
                    {c}
                    <input
                      aria-label={"Move " + c}
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={from?.[c] ?? 0}
                      placeholder="0"
                      value={amounts[c]}
                      onChange={(e) => {
                        set({ ...amounts, [c]: e.target.value });
                        notify("");
                      }}
                    />
                  </label>
                ))}
              </div>
              {invalid ? (
                <p role="alert">Use whole coins available at the source.</p>
              ) : (
                <p>
                  Carried coin weight · {sum(data.balance)} →{" "}
                  {sum(data.balance) + (store ? -1 : 1) * sum(values)} cn
                </p>
              )}
              <button className="coin-confirm" type="submit" disabled={!valid}>
                {busy ? "Saving…" : store ? "Store coins" : "Return to purse"}
              </button>
            </fieldset>
          </form>
        )}
        {error && (
          <p role="alert">
            {error}{" "}
            <button disabled={busy} onClick={reset}>
              Refresh storage
            </button>
          </p>
        )}
      </div>
    </dialog>,
    document.body,
  );
}
