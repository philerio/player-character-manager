import { useState, useEffect, useRef } from "react";
import {
  businessMoney,
  businessFee,
  type BusinessDestination,
  monthlyNet,
  defaultRate,
  type BusinessRate,
  type BusinessRecord,
  type Business,
} from "../../shared/enterprise";
import { errorMessage } from "../app/errors";
import { postSheetAction } from "../google-sheets-api";
import "./BusinessAccounts.css";

type RateProps = {
  rate: BusinessRate;
  change: (r: BusinessRate) => void;
  trade: string;
  settlement: string;
};

export function RateEditor({ rate, change, trade, settlement }: RateProps) {
  const field = (key: "gross" | "costs" | "share" | "net", title: string) => {
    const divisor = key === "share" ? 1 : 200;
    return (
      <label>
        {title}
        <input
          type="number"
          inputMode={divisor === 1 ? "numeric" : "decimal"}
          min={0}
          max={divisor === 1 ? 100 : 10000000}
          step={1 / divisor}
          value={Number.isFinite(rate[key]) ? rate[key]! / divisor : ""}
          required
          onChange={(e) =>
            change({
              ...rate,
              [key]:
                divisor === 1
                  ? e.target.valueAsNumber
                  : Math.round(e.target.valueAsNumber * divisor),
            })
          }
        />
      </label>
    );
  };
  const fixed = rate.net !== undefined;
  return (
    <div className="deed-rate">
      <div className="deed-split">
        <strong>Monthly earnings</strong>
        {settlement && (
          <button
            type="button"
            onClick={() => change(defaultRate(settlement, trade))}
          >
            Use {settlement.toLowerCase()} defaults
          </button>
        )}
      </div>
      {!fixed && (
        <div className="deed-fields">
          {field("gross", "Takings (gp)")}
          {field("costs", "Costs & dues (gp)")}
          {field("share", "Owner share (%)")}
        </div>
      )}
      <label className="deed-check">
        <input
          type="checkbox"
          checked={fixed}
          onChange={() =>
            change(
              fixed
                ? { gross: rate.gross, costs: rate.costs, share: rate.share }
                : { ...rate, net: monthlyNet(rate) },
            )
          }
        />
        Set a fixed net amount
      </label>
      {fixed && field("net", "Monthly net (gp)")}
      <div className="deed-net">
        Kept on site each month{" "}
        <strong>
          {Number.isFinite(monthlyNet(rate))
            ? businessMoney(monthlyNet(rate))
            : "—"}
        </strong>
      </div>
      {!fixed && rate.gross < rate.costs && (
        <small>
          Costs exceed takings. No coins will be deposited or deducted.
        </small>
      )}
    </div>
  );
}

function Register() {
  const grantForm = useRef<HTMLFormElement>(null);
  const [owners, people] = useState<{ id: string; name: string }[]>([]);
  const [creating, start] = useState(false);
  useEffect(() => {
    if (creating) grantForm.current?.scrollIntoView({ block: "nearest" });
  }, [creating]);
  const [rows, set] = useState<BusinessRecord[]>(),
    [active, edit] = useState<BusinessRecord>();
  const [busy, lock] = useState(false),
    [issue, fail] = useState(""),
    [notice, show] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let live = true;
    void postSheetAction("business.register", {}).then(
      (r) => {
        if (live) {
          set(r.records);
          people(r.owners ?? []);
        }
      },
      (e) => {
        if (live) fail(errorMessage(e));
      },
    );
    return () => {
      live = false;
    };
  }, [attempt]);
  async function grant(data: FormData) {
    const value = (key: string) => String(data.get(key) ?? "").trim();
    const name = value("name"),
      code = value("code").toUpperCase(),
      place = value("place"),
      characterId = value("owner");
    lock(true);
    fail("");
    try {
      const result = await postSheetAction("business.grant", {
        characterId,
        commandId: crypto.randomUUID(),
        name,
        code,
        place,
        monthly: Math.round(Number(value("monthly")) * 200),
      });
      start(false);
      show(name + " granted · " + businessMoney(result.monthly) + " monthly.");
      retry((n) => n + 1);
    } catch (e) {
      fail(errorMessage(e));
    } finally {
      lock(false);
    }
  }
  async function save(row: BusinessRecord) {
    lock(true);
    fail("");
    try {
      const { id, revision, characterId, rate } = row;
      await postSheetAction("business.update", {
        id,
        revision,
        characterId,
        rate,
        commandId: crypto.randomUUID(),
      });
      edit(undefined);
      show("Earnings updated for the next month end.");
      retry((n) => n + 1);
    } catch (e) {
      fail(errorMessage(e));
    } finally {
      lock(false);
    }
  }
  return (
    <div className="deed">
      {issue && (
        <p role="alert">
          {issue}{" "}
          <button
            onClick={() => {
              edit(undefined);
              fail("");
              retry((n) => n + 1);
            }}
          >
            Refresh
          </button>
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {rows && !creating && !active && (
        <button
          type="button"
          className="deed-primary"
          onClick={() => {
            fail("");
            show("");
            start(true);
          }}
        >
          Grant business
        </button>
      )}
      {creating ? (
        <form
          ref={grantForm}
          className="business-grant"
          onSubmit={(e) => {
            e.preventDefault();
            void grant(new FormData(e.currentTarget));
          }}
        >
          <fieldset disabled={busy}>
            <strong>Grant business</strong>
            <label>
              Owner
              <select name="owner" required defaultValue="">
                <option value="" disabled>
                  Choose character
                </option>
                {owners.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Business name
              <input name="name" maxLength={100} required />
            </label>
            <label>
              Regional hex
              <input
                name="code"
                autoCapitalize="characters"
                maxLength={12}
                required
              />
            </label>
            <label>
              Settlement (optional)
              <input name="place" maxLength={100} />
            </label>
            <label>
              Monthly income (gp)
              <input
                type="number"
                name="monthly"
                min="0"
                max="10000000"
                step="0.005"
                inputMode="decimal"
                required
              />
            </label>
            <div className="deed-actions">
              <button
                type="button"
                onClick={() => {
                  fail("");
                  start(false);
                }}
              >
                Cancel
              </button>
              <button type="submit" className="deed-primary">
                Grant business
              </button>
            </div>
          </fieldset>
        </form>
      ) : active ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save(active);
          }}
        >
          <strong>
            {active.name} · {active.place}
          </strong>
          <p>
            {active.owner} · {businessMoney(active.balance)} on site
          </p>
          <fieldset disabled={busy}>
            <RateEditor
              {...active}
              change={(rate) => edit({ ...active, rate })}
            />
            <div className="deed-actions">
              <button type="button" onClick={() => edit(undefined)}>
                Back
              </button>
              <button className="deed-primary">Save earnings</button>
            </div>
          </fieldset>
        </form>
      ) : !rows ? (
        !issue && "Loading businesses…"
      ) : !rows.length ? (
        "No businesses granted yet."
      ) : (
        rows.map((r) => (
          <button
            type="button"
            className="deed-row"
            key={r.id}
            onClick={() => {
              show("");
              edit(r);
            }}
          >
            <strong>
              {r.name} · {r.place}
            </strong>
            <small>
              {r.owner} · {businessMoney(monthlyNet(r.rate))} monthly ·{" "}
              {businessMoney(r.balance)} on site
            </small>
          </button>
        ))
      )}
    </div>
  );
}
export function BusinessRegister() {
  const [open, toggle] = useState(false);
  return (
    <details
      className="chat-bio deed-box"
      onToggle={(e) => toggle(e.currentTarget.open)}
    >
      <summary>
        Business accounts <strong>Manage earnings</strong>
      </summary>
      {open && <Register />}
    </details>
  );
}

function SendProceeds({
  b,
  treasuries,
  disabled,
  send,
}: {
  b: Business;
  treasuries: BusinessDestination[];
  disabled: boolean;
  send: (amount: number, destination: string) => Promise<boolean>;
}) {
  const [remote, setRemote] = useState(false),
    [to, choose] = useState("purse"),
    [value, enter] = useState(String(b.balance / 200));
  if (!remote)
    return (
      <button
        disabled={disabled || b.balance < 2}
        onClick={() => setRemote(true)}
      >
        Transfer proceeds · 10% fee
      </button>
    );
  const raw = Number(value) * 200;
  const amount = Math.round(raw);
  const fee = businessFee(amount);
  const valid =
    Number.isSafeInteger(amount) &&
    Math.abs(amount - raw) < 0.000001 &&
    amount <= b.balance &&
    amount > fee &&
    (to === "purse" || treasuries.some((t) => t.id === to));
  return (
    <div className="business-send">
      <label>
        Send to
        <select
          disabled={disabled}
          value={to}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="purse">Available Purse</option>
          {treasuries.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} treasury
            </option>
          ))}
        </select>
      </label>
      <label>
        Amount (gp)
        <input
          type="number"
          inputMode="decimal"
          disabled={disabled}
          min={0.01}
          max={b.balance / 200}
          step={0.005}
          value={value}
          onChange={(e) => enter(e.target.value)}
        />
      </label>
      <div className="deed-split" aria-live="polite">
        {valid ? (
          <>
            <span>10% fee · {businessMoney(fee)}</span>
            <strong>Receives {businessMoney(amount - fee)}</strong>
          </>
        ) : (
          <span>
            Enter 0.01 to {b.balance / 200} gp in whole copper pieces.
          </span>
        )}
      </div>
      <div className="business-actions">
        <button
          disabled={disabled || !valid}
          onClick={async () => {
            if (await send(amount, to)) setRemote(false);
          }}
        >
          Confirm transfer
        </button>
        <button
          disabled={disabled}
          className="cancel"
          onClick={() => setRemote(false)}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
export function BusinessAccounts({
  characterId,
  locked,
}: {
  characterId: string;
  locked?: boolean;
}) {
  const [treasuries, options] = useState<BusinessDestination[]>([]);
  const [rows, set] = useState<Business[]>(),
    [issue, fail] = useState(""),
    [notice, show] = useState(""),
    [busy, lock] = useState(false),
    [attempt, retry] = useState(0);
  useEffect(() => {
    let live = true;
    void postSheetAction("business.list", { characterId }).then(
      (r) => {
        if (live) {
          set(r.businesses);
          options(r.treasuries ?? []);
        }
      },
      (e) => {
        if (live) fail(errorMessage(e));
      },
    );
    return () => {
      live = false;
    };
  }, [characterId, attempt]);
  async function collect(
    b: Business,
    amount = b.balance,
    destination?: string,
  ) {
    if (busy || locked) return false;
    lock(true);
    fail("");
    show("");
    try {
      const receipt = await postSheetAction("business.collect", {
        characterId,
        id: b.id,
        revision: b.revision,
        amount,
        destination,
        commandId: crypto.randomUUID(),
      });
      set((rows) =>
        rows?.map((r) =>
          r.id === b.id ? { ...r, balance: r.balance - amount } : r,
        ),
      );
      window.dispatchEvent(
        new CustomEvent("pcm-wallet-changed", { detail: characterId }),
      );
      show(
        destination
          ? businessMoney(receipt.collected) +
              " sent to " +
              (destination === "purse"
                ? "your purse"
                : treasuries.find((t) => t.id === destination)?.name +
                  " treasury") +
              "."
          : businessMoney(b.balance) + " collected from " + b.name + ".",
      );
      return true;
    } catch (e) {
      fail(errorMessage(e));
      return false;
    } finally {
      lock(false);
      retry((n) => n + 1);
    }
  }
  if (!issue && !notice && !rows?.length) return null;
  return (
    <section className="business-wallet">
      <div className="deed-split">
        <h2>Business proceeds</h2>
        <button
          disabled={busy}
          onClick={() => {
            fail("");
            show("");
            retry((n) => n + 1);
          }}
        >
          Refresh
        </button>
      </div>
      {issue && <p role="alert">{issue}</p>}
      {notice && <p role="status">{notice}</p>}
      {rows?.map((b) => (
        <article key={b.id}>
          <div className="deed-split">
            <strong>
              {b.name}
              {b.place && " · " + b.place}
            </strong>
            <strong>{businessMoney(b.balance)}</strong>
          </div>
          <small>
            {b.former
              ? "Former owner · final proceeds"
              : businessMoney(b.monthly) + " monthly"}{" "}
            · {b.code}
            {b.cell ? " / " + b.cell : ""}
          </small>
          {b.terms !== "Granted by DM" && (
            <details>
              <summary>Agreed terms</summary>
              <p>{b.terms}</p>
            </details>
          )}
          <div className="business-actions">
            {b.here ? (
              <button
                disabled={busy || locked || !b.balance}
                onClick={() => void collect(b)}
              >
                Collect into purse · Free
              </button>
            ) : (
              <small>Collect free in {b.code}.</small>
            )}
            {b.balance > 0 && (
              <SendProceeds
                key={b.revision}
                b={b}
                treasuries={treasuries}
                disabled={!!(busy || locked)}
                send={(amount, to) => collect(b, amount, to)}
              />
            )}
          </div>
        </article>
      ))}
    </section>
  );
}
