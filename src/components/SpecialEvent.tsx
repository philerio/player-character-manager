import { useState, useEffect } from "react";
import { directEvent, type ChatPage } from "../../shared/dialogue";
import type { ControlRequest } from "../../shared/control";
import { purseValueInCopper } from "../../shared/coins";
import {
  businessMoney,
  type EventVisit,
  type PropertyOptions,
  type GrantRequest,
  type BusinessRate,
} from "../../shared/enterprise";
import { postSheetAction } from "../google-sheets-api";
import { errorMessage } from "../app/errors";
import { RateEditor } from "./BusinessAccounts";

type Props = {
  data: ChatPage;
  busy: boolean;
  lock: (value: boolean) => void;
  done: () => void;
};
type Review = {
  title: string;
  effect: string;
  stamp: string;
  commandId: string;
  control?: ControlRequest;
  grant?: GrantRequest;
};
function GrantEditor({ data, busy, lock, done }: Props) {
  const { characterId, revision, thread } = data;
  const turn: EventVisit = { characterId, revision, thread };
  const [options, set] = useState<PropertyOptions>(),
    [problem, fail] = useState(""),
    [attempt, retry] = useState(0);
  const [kind, choose] = useState<"business" | "custom" | "land">("business"),
    [custom, change] = useState({ name: "", code: "", place: "", monthly: "" }),
    [rate, adjust] = useState<BusinessRate>(),
    [terms, write] = useState(directEvent(thread) ? "Granted by DM" : "");
  const [id, pick] = useState(""),
    [name, rename] = useState(""),
    [cells, select] = useState<string[]>([]),
    [includeBalance, include] = useState(false);
  const [review, show] = useState<Review>();
  const existing = options?.land.find((p) => p.id === id);
  const business = options?.business;
  useEffect(() => {
    let live = true;
    void postSheetAction("chat.properties", {
      characterId,
      thread,
      revision,
    }).then(
      (r) => {
        if (!live) return;
        set(r);
        adjust(r.business?.rate);
        choose(
          r.business && !r.business.mine
            ? "business"
            : directEvent(thread)
              ? "custom"
              : "land",
        );
      },
      (e) => {
        if (live) fail(errorMessage(e));
      },
    );
    return () => {
      live = false;
    };
  }, [characterId, thread, revision, attempt]);
  async function preview() {
    if (busy) return;
    lock(true);
    fail("");
    try {
      const commandId = crypto.randomUUID();
      if (kind === "land" && existing) {
        const control: ControlRequest = {
          territoryId: id,
          plan: {
            mode: "transfer",
            target: characterId,
            cells,
            reason: "Special event",
            event: { thread, revision, terms },
          },
        };
        const { stamp, effect } = await postSheetAction(
          "world.controlPreview",
          control,
        );
        if (!effect) throw new Error("Review the holding again.");
        const whole = cells.length === existing.cells.length;
        show({
          title: existing.name + " · " + existing.code,
          effect: [
            effect.summary,
            whole
              ? "All controlled land and the treasury (" +
                businessMoney(purseValueInCopper(effect.left)) +
                ") transfer."
              : "Subhexes " +
                cells.join(", ") +
                ". The treasury stays with the current holding.",
            effect.cancelled.length
              ? "Work cancelled upon transfer · " + effect.cancelled.join(", ")
              : "No unfinished work affected.",
          ].join("\n"),
          stamp,
          commandId,
          control,
        });
      } else {
        const grant: GrantRequest = {
          ...turn,
          plan:
            kind === "business"
              ? { kind, terms, rate: rate!, includeBalance }
              : kind === "custom"
                ? {
                    kind,
                    terms,
                    ...custom,
                    monthly: Math.round(Number(custom.monthly) * 200),
                  }
                : { kind, terms, code: id, name },
        };
        const p = await postSheetAction("chat.grantPreview", grant);
        show({
          title: p.summary,
          effect: p.effect,
          stamp: p.stamp,
          commandId,
          grant,
        });
      }
    } catch (e) {
      fail(errorMessage(e));
    } finally {
      lock(false);
    }
  }
  async function confirm(r: Review) {
    if (busy) return;
    lock(true);
    fail("");
    try {
      const { stamp, commandId } = r;
      if (r.control)
        await postSheetAction("world.control", {
          ...r.control,
          stamp,
          commandId,
        });
      else
        await postSheetAction("chat.grant", { ...r.grant!, stamp, commandId });
      done();
    } catch (e) {
      fail(errorMessage(e));
    } finally {
      lock(false);
    }
  }
  return (
    <div className="deed">
      {problem && (
        <p role="alert">
          {problem}{" "}
          <button
            disabled={busy}
            onClick={() => {
              show(undefined);
              set(undefined);
              pick("");
              include(false);
              fail("");
              retry((n) => n + 1);
            }}
          >
            Refresh
          </button>
        </p>
      )}
      {!options ? (
        !problem && "Checking ownership…"
      ) : review ? (
        <div>
          <h3>Confirm grant to {data.name}</h3>
          <strong>{review.title}</strong>
          <p>{review.effect}</p>
          <small>Terms shared in this chat</small>
          <p>{terms}</p>
          <div className="deed-actions">
            <button disabled={busy} onClick={() => show(undefined)}>
              Edit
            </button>
            <button
              className="deed-primary"
              disabled={busy}
              onClick={() => void confirm(review)}
            >
              Confirm grant
            </button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void preview();
          }}
        >
          <fieldset disabled={busy}>
            <div className="deed-actions">
              {business && !business.mine && (
                <button
                  type="button"
                  aria-pressed={kind === "business"}
                  onClick={() => choose("business")}
                >
                  Grant business
                </button>
              )}
              {directEvent(thread) && (
                <button
                  type="button"
                  aria-pressed={kind === "custom"}
                  onClick={() => choose("custom")}
                >
                  Grant business
                </button>
              )}
              <button
                type="button"
                aria-pressed={kind === "land"}
                onClick={() => choose("land")}
              >
                Grant land
              </button>
            </div>
            <strong>Recipient · {data.name}</strong>
            {business?.mine && (
              <p>Already owns {business.name}. Manage earnings in Events.</p>
            )}
            {kind === "custom" ? (
              <>
                <label>
                  Business name
                  <input
                    name="name"
                    required
                    maxLength={100}
                    value={custom.name}
                    onChange={(e) =>
                      change({ ...custom, name: e.target.value })
                    }
                  />
                </label>
                <label>
                  Regional hex
                  <input
                    name="code"
                    required
                    maxLength={12}
                    placeholder="S13"
                    value={custom.code}
                    onChange={(e) =>
                      change({ ...custom, code: e.target.value.toUpperCase() })
                    }
                  />
                </label>
                <label>
                  Settlement (optional)
                  <input
                    name="place"
                    maxLength={100}
                    value={custom.place}
                    onChange={(e) =>
                      change({ ...custom, place: e.target.value })
                    }
                  />
                </label>
                <label>
                  Monthly income (gp)
                  <input
                    name="monthly"
                    required
                    type="number"
                    min="0"
                    max="10000000"
                    step="0.005"
                    value={custom.monthly}
                    onChange={(e) =>
                      change({ ...custom, monthly: e.target.value })
                    }
                  />
                </label>
              </>
            ) : kind === "business" && business && rate ? (
              <div>
                <p>
                  {business.name} · {data.place}
                </p>
                <p>Current owner · {business.owner || "Proprietor"}</p>
                {business.owner && (
                  <label className="deed-check">
                    <input
                      type="checkbox"
                      checked={includeBalance}
                      onChange={(e) => include(e.target.checked)}
                    />
                    Include the existing {businessMoney(business.balance)} in
                    this sale. Otherwise the former owner keeps it.
                  </label>
                )}
                <RateEditor {...business} rate={rate} change={adjust} />
              </div>
            ) : (
              <>
                <label>
                  Property
                  <select
                    value={id}
                    required
                    onChange={(e) => {
                      const v = e.target.value;
                      pick(v);
                      select(options.land.find((p) => p.id === v)?.cells ?? []);
                    }}
                  >
                    <option value="">Choose a holding or hex</option>
                    <optgroup label="Existing holdings">
                      {options.land.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code} · {p.name} · {p.owner}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Unclaimed land">
                      {options.vacant.map((c) => (
                        <option value={c} key={c}>
                          {c}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </label>
                {existing ? (
                  <>
                    <p>Current owner · {existing.owner}</p>
                    <details>
                      <summary>
                        {cells.length} of {existing.cells.length} subhexes ·
                        Change selection
                      </summary>
                      <button
                        type="button"
                        onClick={() =>
                          select(cells.length ? [] : existing.cells)
                        }
                      >
                        {cells.length ? "Clear selection" : "Select all"}
                      </button>
                      <div className="deed-cells">
                        {existing.cells.map((c) => (
                          <button
                            key={c}
                            type="button"
                            aria-pressed={cells.includes(c)}
                            onClick={() =>
                              select((prev) =>
                                prev.includes(c)
                                  ? prev.filter((k) => k !== c)
                                  : [...prev, c],
                              )
                            }
                          >
                            {c}
                          </button>
                        ))}
                      </div>
                    </details>
                  </>
                ) : (
                  id && (
                    <label>
                      New holding name
                      <input
                        required
                        value={name}
                        maxLength={100}
                        onChange={(e) => rename(e.target.value)}
                      />
                    </label>
                  )
                )}
              </>
            )}
            <label>
              Agreed terms · visible to {data.name}
              <textarea
                required
                maxLength={500}
                value={terms}
                onChange={(e) => write(e.target.value)}
              />
            </label>
            <small>
              Granting property does not charge the character. Record any
              payment separately.
            </small>
            <button
              className="deed-primary"
              disabled={
                !terms.trim() ||
                (kind === "land" && (!id || (!!existing && !cells.length)))
              }
            >
              Review grant
            </button>
          </fieldset>
        </form>
      )}
    </div>
  );
}
export function SpecialEvent(props: Props) {
  const [open, toggle] = useState(false);
  return (
    <details
      className="chat-bio deed-box"
      onToggle={(e) => toggle(e.currentTarget.open)}
    >
      <summary>
        {directEvent(props.data.thread) ? "Grant property" : "Special event"}{" "}
        <strong>
          {directEvent(props.data.thread)
            ? "Business or land"
            : "Grant property"}
        </strong>
      </summary>
      {open && <GrantEditor {...props} />}
    </details>
  );
}
