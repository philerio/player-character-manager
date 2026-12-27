import { campaignNow } from "../app/campaignClock";
import {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  type RefObject,
} from "react";
import type { CommandTarget } from "../app/services/commandCenter";
import { postSheetAction } from "../google-sheets-api";
import {
  publishedText,
  rulingLimit,
  type QueuePage,
  type RulingForm,
  type Recipient,
  type Ruling,
  type RulingState,
} from "../../shared/rulings";
import { expenseName } from "../../shared/progression";
import type { WalletOverview } from "../../shared/ledger";
import type { CoinType } from "../../shared/coins";
import "./Rulings.css";
import { RulingEffects } from "./RulingEffects";
import {
  DeliveryPreview,
  planTime,
  timeFields,
  TimingFields,
} from "./EventTiming";

const labels = {
  needs: "Needs ruling",
  waiting: "Waiting",
  resolved: "Resolved",
};
const empty = (): Ruling => ({
  id: "event-" + crypto.randomUUID(),
  revision: 0,
  state: "needs",
  answerId: null,
  response: null,
  characterId: "",
  playerId: "",
  title: "",
  situation: "",
  location: "",
  notes: "",
  outcome: "",
  fee: null,
  billStatus: null,
});
type Props = {
  embedded?: boolean;
  beforeLeave?: RefObject<(() => boolean) | null>;
  rows: CommandTarget[];
  initial: "new" | RulingState;
  matterId?: string;
  closeInbox?: RefObject<(() => void) | null>;
  back: (result?: string) => void;
};
const audience = (r: CommandTarget) => r.name + " · " + r.owner;
const error = (e: unknown) =>
  e instanceof Error ? e.message : "Unable to contact the campaign. Retry.";

function Pick({
  label,
  choices,
  onPick,
}: {
  label: string;
  choices: { id: string; name: string }[];
  onPick: (id: string) => void;
}) {
  const [query, filter] = useState("");
  const results = choices.filter((c) =>
    c.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <div className="ruling-pick">
      <label>
        {label}
        <input
          type="search"
          placeholder="Search by character or player"
          value={query}
          onChange={(e) => filter(e.target.value)}
        />
      </label>
      {results.slice(0, 5).map((c) => (
        <button
          className="pick-option"
          type="button"
          key={c.id}
          onClick={() => onPick(c.id)}
        >
          {c.name}
          {results.some((t) => t.id !== c.id && t.name === c.name) &&
            " · " + c.id}
        </button>
      ))}
      <small>
        {!results.length
          ? "No matching characters."
          : results.length > 5
            ? "Showing 5 of " + results.length + ". Type to narrow the list."
            : ""}
      </small>
    </div>
  );
}

export function Fee({
  fee,
  characterId,
  change,
}: {
  fee: RulingForm["fee"];
  characterId: string;
  change: (fee: RulingForm["fee"]) => void;
}) {
  const [wallets, setWallets] = useState<WalletOverview[]>();
  const [failure, fail] = useState("");
  const [retry, attempt] = useState(0);
  const enabled = !!fee;
  const [opening, prepare] = useState("");
  const pending =
    wallets?.filter(
      (w) =>
        w.balance === null &&
        (w.characterId === characterId || w.accountId === fee?.destination),
    ) ?? [];
  async function initialize(w: WalletOverview) {
    if (
      opening ||
      !window.confirm(
        "Initialize the ledger for " +
          w.name +
          " (" +
          w.playerName +
          ") using the campaign’s saved balance? This will not collect payments.",
      )
    )
      return;
    prepare(w.accountId);
    try {
      const result = await postSheetAction("finance.open", {
        characterId: w.characterId,
        accountId: w.accountId,
        collect: false,
      });
      if (result.accountId !== w.accountId)
        throw Error("Purse changed. Refresh before trying again.");
      attempt((n) => n + 1);
    } catch (e) {
      fail(error(e));
    } finally {
      prepare("");
    }
  }
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    fail("");
    void postSheetAction("finance.wallets", {}).then(
      (d) => {
        if (active) setWallets(d.wallets);
      },
      (e) => {
        if (active) fail(error(e));
      },
    );
    return () => {
      active = false;
    };
  }, [enabled, retry]);
  const [choosing, choose] = useState(false);
  const zero = { pp: 0, gp: 0, sp: 0, cp: 0 };
  const [unit, setUnit] = useState<CoinType>(
    () =>
      (Object.keys(fee?.coins ?? {}).find(
        (c) => fee!.coins[c as CoinType],
      ) as CoinType) || "gp",
  );
  return (
    <section className="ruling-fee">
      <label className="ruling-check">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => {
            choose(false);
            change(
              e.target.checked
                ? { coins: zero, destination: null, payee: expenseName }
                : null,
            );
          }}
        />
        Request payment from the player
      </label>
      {fee && (
        <>
          <div className="ruling-fields">
            <label>
              Amount
              <input
                type="number"
                min="1"
                step="1"
                inputMode="numeric"
                value={fee.coins[unit] || ""}
                onChange={(e) =>
                  change({
                    ...fee,
                    coins: { ...zero, [unit]: Number(e.target.value) },
                  })
                }
              />
            </label>
            <label>
              Coin
              <select
                value={unit}
                onChange={(e) => {
                  const next = e.target.value as CoinType;
                  change({
                    ...fee,
                    coins: { ...zero, [next]: fee.coins[unit] },
                  });
                  setUnit(next);
                }}
              >
                {Object.keys(zero).map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label>
            Destination
            <select
              value={choosing || fee.destination ? "purse" : "remove"}
              onChange={(e) => {
                const pick = e.target.value === "purse";
                choose(pick);
                change({
                  ...fee,
                  destination: pick ? "" : null,
                  payee: pick ? "" : expenseName,
                });
              }}
            >
              <option value="remove">Remove from play</option>
              <option value="purse">Receiving purse</option>
            </select>
          </label>
          {choosing ? (
            <Pick
              label="Choose a receiving purse"
              choices={(wallets || [])
                .filter((w) => w.characterId !== characterId)
                .map((w) => ({
                  id: w.accountId,
                  name:
                    w.name +
                    " · " +
                    w.playerName +
                    (w.balance === null ? " · Unopened" : ""),
                }))}
              onPick={(id) => {
                change({
                  ...fee,
                  destination: id,
                  payee: wallets!.find((w) => w.accountId === id)!.name,
                });
                choose(false);
              }}
            />
          ) : (
            fee.destination && (
              <button type="button" onClick={() => choose(true)}>
                Change purse · {fee.payee}
              </button>
            )
          )}
          {failure ? (
            <p role="alert">
              {failure}{" "}
              <button type="button" onClick={() => attempt((n) => n + 1)}>
                Retry
              </button>
            </p>
          ) : (
            pending.map((w) => (
              <p key={w.accountId}>
                Before publishing, initialize the purse for {w.name} ·{" "}
                {w.playerName}.{" "}
                <button
                  type="button"
                  disabled={!!opening}
                  onClick={() => void initialize(w)}
                >
                  {opening === w.accountId
                    ? "Initializing…"
                    : "Initialize purse"}
                </button>
              </p>
            ))
          )}
          <small>
            The player must confirm payment from this character’s purse or own
            treasury. Exact coins are required.
          </small>
        </>
      )}
    </section>
  );
}

export function Rulings({
  rows,
  embedded,
  beforeLeave,
  initial,
  matterId,
  closeInbox,
  back,
}: Props) {
  const state = initial === "resolved" ? "resolved" : "active";
  const [offset, page] = useState(0);
  const [retry, refresh] = useState(0);
  const [data, show] = useState<QueuePage>();
  const [failure, fail] = useState("");
  const [selected, select] = useState<Ruling | undefined>(() =>
    initial === "new" ? empty() : undefined,
  );
  const [dirty, mark] = useState(false);
  const [busy, wait] = useState(false);
  const [preview, review] = useState(false);
  const [adding, add] = useState(false);
  const [privateClose, closePrivately] = useState(false);
  const [ask, setAsk] = useState(false);
  const [options, setOptions] = useState(["", ""]);
  const [time, setTime] = useState(() => timeFields());
  const timing = planTime(time);
  const [scheduled, setScheduled] = useState(false);
  const choices = options.map((v) => v.trim());
  const [problem, warn] = useState("");
  const [message, tell] = useState("");
  const command = useRef<{ key: string; id: string } | null>(null);
  const lock = useRef(false);
  const origin = useRef<{ button: HTMLButtonElement; scroll: number } | null>(
    null,
  );
  const picker = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    let active = true;
    fail("");
    if (embedded && !matterId) return;
    void postSheetAction("rulings.list", { state, offset, matterId }).then(
      (d) => {
        if (!active) return;
        if (matterId) {
          if (!d.items[0])
            fail(
              "This ruling is no longer pending. Return to check the latest decisions.",
            );
          else {
            select(d.items[0]);
            requestAnimationFrame(() => picker.current?.focus());
          }
          return;
        }
        if (!d.items.length && offset) page(Math.max(0, offset - rulingLimit));
        else show(d);
      },
      (e) => {
        if (active) fail(error(e));
      },
    );
    return () => {
      active = false;
    };
  }, [state, offset, retry, matterId, embedded]);
  useEffect(() => {
    if (matterId) return;
    function update() {
      if (!document.hidden && navigator.onLine && !lock.current)
        refresh((n) => n + 1);
    }
    window.addEventListener("pcm-account-refresh", update);
    window.addEventListener("pcm-decisions-changed", update);
    return () => {
      window.removeEventListener("pcm-account-refresh", update);
      window.removeEventListener("pcm-decisions-changed", update);
    };
  }, [matterId]);
  const who = (r: Recipient) =>
    rows.find(
      (c) => c.characterId === r.characterId && c.ownerId === r.playerId,
    );
  const target = selected && who(selected);
  const question = selected?.id.startsWith("decision-");
  const scout = selected?.id.startsWith("scout-");
  const others = selected?.others ?? [];
  const group = selected ? [selected, ...others] : [];
  const hasEffects = group.some((a) => a.effect);
  const available = rows.filter(
    (r) => !group.some((a) => a.characterId === r.characterId),
  );
  const privateOption =
    scout &&
    selected &&
    !selected.fee &&
    !selected.outcome.trim() &&
    !others.length &&
    !hasEffects;
  const frozen = selected?.state === "resolved";
  const canLeave = () =>
    !lock.current &&
    (!dirty || window.confirm("Discard unsaved ruling edits?"));
  useLayoutEffect(() => {
    if (beforeLeave) {
      beforeLeave.current = canLeave;
      return () => {
        beforeLeave.current = null;
      };
    }
    if (!closeInbox) return;
    closeInbox.current = () => {
      if (canLeave()) back();
    };
    return () => {
      closeInbox.current = null;
    };
  });
  useEffect(() => {
    if (closeInbox) return;
    function resolved(event: Event) {
      if ((event as CustomEvent).detail !== selected?.id || lock.current)
        return;
      const result = "Ruling published from your inbox.";
      if (matterId) back(result);
      else {
        select(undefined);
        mark(false);
        review(false);
        tell(result);
      }
    }
    window.addEventListener("pcm-inbox-ruling", resolved);
    return () => window.removeEventListener("pcm-inbox-ruling", resolved);
  }, [selected?.id, matterId, closeInbox, back]);
  function open(r: Ruling | undefined, button?: HTMLButtonElement) {
    if (!canLeave()) return;
    setAsk(false);
    add(false);
    closePrivately(false);
    setOptions(["", ""]);
    setTime(timeFields());
    setScheduled(false);
    if (button) origin.current = { button, scroll: window.scrollY };
    mark(false);
    select(r);
    review(false);
    warn("");
    tell("");
    if (r) requestAnimationFrame(() => picker.current?.focus());
    else if (origin.current)
      requestAnimationFrame(() => {
        window.scrollTo(0, origin.current!.scroll);
        origin.current?.button.focus({ preventScroll: true });
      });
  }
  function edit(changes: Partial<RulingForm>) {
    select((current) => (current ? { ...current, ...changes } : current));
    warn("");
    tell("");
    mark(true);
    review(false);
  }
  function update(a: Recipient, patch: Partial<Recipient>) {
    if (a === selected) edit(patch);
    else
      edit({ others: others.map((p) => (p === a ? { ...a, ...patch } : p)) });
  }
  function valid(r: Ruling, final: boolean, closing = false) {
    let reason = "";
    if (!target) reason = "Choose an active character.";
    else if (!r.title.trim()) reason = "Enter a matter title.";
    else if (final && !closing && !r.outcome.trim())
      reason = ask
        ? "Enter the question the player will receive."
        : "Enter the outcome the player will receive.";
    else if (
      final &&
      ask &&
      (choices.some((v) => !v) ||
        new Set(choices.map((v) => v.toLowerCase())).size !== choices.length)
    )
      reason = "Enter a different answer for each choice.";
    else if (final && scheduled && (!timing || timing.firstMs <= campaignNow()))
      reason =
        "Choose a future delivery time, a positive whole interval and an end date on or after the first delivery.";
    if (!reason)
      for (const a of group) {
        const person = who(a);
        if (!person)
          reason =
            "A participant is unavailable. Check the character and owner.";
        else if (final && !closing && !a.outcome.trim())
          reason = "Enter the outcome for " + person.name + ".";
        else if (
          a.effect &&
          (!Number.isSafeInteger(a.effect.hp) ||
            !Number.isSafeInteger(a.effect.xp) ||
            (!a.effect.hp && !a.effect.xp))
        )
          reason =
            "Enter a whole HP or XP change for " +
            person.name +
            " or remove sheet changes.";
        else if (
          a.fee &&
          (!Object.values(a.fee.coins).some(
            (n) => Number.isSafeInteger(n) && n > 0,
          ) ||
            !a.fee.payee ||
            a.fee.destination === "")
        )
          reason =
            "Check the payment amount and destination for " + person.name + ".";
        if (reason) break;
      }
    warn(reason);
    return !reason;
  }
  async function checkRuling(closing = false) {
    if (!selected || lock.current || !valid(selected, true, closing)) return;
    lock.current = true;
    wait(true);
    closePrivately(closing);
    try {
      const reviewed = await Promise.all(
        group.map(async (a) => {
          const { characterId, playerId, effect } = a;
          if (!effect) return { ...a, preview: undefined };
          const { sheetRevision, progressRevision, summary } =
            await postSheetAction("rulings.preview", {
              characterId,
              playerId,
              effect,
            });
          return {
            ...a,
            preview: { sheetRevision, progressRevision, summary },
          };
        }),
      );
      select({
        ...selected,
        preview: reviewed[0].preview,
        others: reviewed.slice(1),
      });
      review(true);
      requestAnimationFrame(() => picker.current?.focus());
    } catch (e) {
      warn(error(e));
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  async function save(publish: boolean) {
    if (
      !selected ||
      lock.current ||
      !valid(selected, publish, publish && privateClose)
    )
      return;
    const { state: _, response: __, billStatus: ___, ...record } = selected;
    if (privateClose && publish) record.outcome = "";
    const schedule =
      publish && scheduled && timing
        ? { timing, ...(ask ? { choices } : {}) }
        : undefined;
    const key = JSON.stringify({
      publish,
      record,
      schedule,
      choices: ask ? choices : undefined,
    });
    if (command.current?.key !== key)
      command.current = { key, id: crypto.randomUUID() };
    lock.current = true;
    wait(true);
    warn("");
    tell("");
    try {
      if (publish && ask && !schedule) {
        await postSheetAction("mail.send", {
          commandId: command.current.id,
          subject: record.title.trim(),
          body: record.outcome.trim(),
          from: { voice: "dm" },
          to: { characterId: record.characterId, playerId: record.playerId },
          choices,
        });
        mark(false);
        back("Question sent to " + target!.name + ". See Waiting on players.");
        return;
      }
      const result = await postSheetAction("rulings.save", {
        record,
        commandId: command.current.id,
        publish,
        ...(privateClose && publish ? { closeOnly: true } : {}),
        schedule,
      });
      mark(false);
      review(false);
      if (publish) {
        if (schedule) {
          back(
            "Event scheduled for " +
              (others.length ? group.length + " characters" : target!.name) +
              ". See Upcoming dates.",
          );
          return;
        }
        const notice = privateClose
          ? "Scouting follow-up closed privately."
          : others.length
            ? "Ruling recorded. Separate outcomes queued for " +
              group.length +
              " characters."
            : "Ruling recorded. The outcome is queued for " +
              target!.name +
              " in the player’s inbox.";
        if (closeInbox)
          window.dispatchEvent(
            new CustomEvent("pcm-inbox-ruling", { detail: selected.id }),
          );
        window.dispatchEvent(new Event("pcm-decisions-changed"));
        if (matterId || embedded) {
          back(notice);
          return;
        }
        tell(notice);
        select(undefined);
        window.scrollTo(0, 0);
      } else {
        select({ ...selected, revision: result.revision });
        tell("Private draft saved.");
      }
      if (!matterId) refresh((n) => n + 1);
    } catch (e) {
      warn(error(e));
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  const amount = (selected: Recipient) =>
    selected.fee &&
    Object.entries(selected.fee.coins)
      .filter(([, v]) => v > 0)
      .map(([k, n]) => n + " " + k)
      .join(", ");
  return (
    <section
      className={"ruling-screen" + (selected ? " has-matter" : "")}
      aria-label="Rulings queue"
    >
      {!embedded && (
        <>
          <header>
            <div>
              <button
                className="ruling-link"
                onClick={() => {
                  if (canLeave()) back();
                }}
              >
                {closeInbox ? "‹ Back to conversation" : "‹ DM Home"}
              </button>
              <h1>
                {matterId
                  ? "Event"
                  : state === "resolved"
                    ? "Published rulings"
                    : "Active events"}
              </h1>
            </div>
            {!matterId && (
              <button
                disabled={busy}
                onClick={(e) => open(empty(), e.currentTarget)}
              >
                New event
              </button>
            )}
          </header>
        </>
      )}
      {message && (
        <p role="status" className="ruling-feedback">
          {message}
        </p>
      )}
      <div
        className={matterId || embedded ? "ruling-single" : "ruling-columns"}
      >
        {!matterId && !embedded && (
          <section className="ruling-list" aria-label="Matters">
            {failure ? (
              <p role="alert">{failure}</p>
            ) : !data ? (
              <p role="status">Checking matters…</p>
            ) : (
              <>
                <div className="ruling-label">Matter</div>
                {data.items.map((r) => (
                  <button
                    type="button"
                    aria-pressed={selected?.id === r.id}
                    className="ruling-row"
                    key={r.id}
                    onClick={(e) => open(r, e.currentTarget)}
                  >
                    <strong>{r.title}</strong>
                    <small>
                      {who(r)?.name || "Refresh roster"}
                      {r.others?.length ? " + " + r.others.length : ""} ·{" "}
                      {r.state === "resolved"
                        ? !r.outcome
                          ? "Closed privately"
                          : r.others?.some((a) => a.billStatus === "open")
                            ? "Payment due"
                            : r.billStatus === "open"
                              ? "Payment due"
                              : r.billStatus === "settled"
                                ? "Paid"
                                : "Resolved"
                        : r.state === "waiting"
                          ? "Waiting"
                          : r.revision
                            ? "Draft"
                            : labels[r.state]}
                    </small>
                  </button>
                ))}
                {!data.items.length && (
                  <p>
                    {state === "resolved"
                      ? "No rulings published yet."
                      : "No active events."}
                  </p>
                )}
              </>
            )}
            <div className="ruling-controls">
              {offset > 0 && (
                <button
                  onClick={() => {
                    show(undefined);
                    page(offset - rulingLimit);
                  }}
                >
                  Previous
                </button>
              )}
              <button
                className="ruling-link"
                onClick={() => refresh((n) => n + 1)}
              >
                Refresh queue
              </button>
              {data?.more && (
                <button
                  onClick={() => {
                    show(undefined);
                    page(offset + rulingLimit);
                  }}
                >
                  Next
                </button>
              )}
            </div>
          </section>
        )}
        {matterId && !selected ? (
          failure ? (
            <p role="alert">
              {failure}{" "}
              <button onClick={() => refresh((n) => n + 1)}>Retry</button>
            </p>
          ) : (
            <p role="status">Checking ruling…</p>
          )
        ) : !selected ? (
          <div className="ruling-intro">
            <h2>Review a matter</h2>
            <p>
              Open a player’s decision or create an event for a character. Only
              the confirmed outcome goes to the player.
            </p>
          </div>
        ) : (
          <section className="ruling-editor" aria-label="Ruling details">
            {!matterId && !embedded && (
              <button
                className="ruling-link"
                disabled={busy}
                onClick={() => open(undefined)}
              >
                ‹ Back to queue
              </button>
            )}
            <h2 ref={picker} tabIndex={-1}>
              {preview
                ? ask || scheduled
                  ? "Review event"
                  : "Review ruling"
                : selected.title || "New event"}
            </h2>
            {preview || frozen ? (
              <div className="ruling-preview">
                {privateClose || (frozen && !selected.outcome) ? (
                  <p>
                    {frozen
                      ? "Closed privately."
                      : "Close this scouting follow-up? The player keeps the original report. No message, bill or sheet change will be sent."}
                  </p>
                ) : (
                  <>
                    <p>
                      <b>{frozen ? "Sent to" : "Recipient"}</b> ·{" "}
                      {target && audience(target)}
                    </p>
                    <h3>{selected.title}</h3>
                    <p className="ruling-copy">
                      {publishedText(
                        selected.outcome,
                        selected.fee,
                        selected.preview,
                      )}
                    </p>
                    {others.map((a) => (
                      <div className="ruling-recipient" key={a.characterId}>
                        <b>{frozen ? "Sent to" : "Recipient"}</b> ·{" "}
                        {who(a)
                          ? audience(who(a)!)
                          : "Original character unavailable"}
                        <p className="ruling-copy">
                          {publishedText(a.outcome, a.fee, a.preview)}
                        </p>
                      </div>
                    ))}
                    {ask && (
                      <ol>
                        {choices.map((c) => (
                          <li key={c}>{c}</li>
                        ))}
                      </ol>
                    )}
                    {scheduled && timing && (
                      <DeliveryPreview
                        timing={timing}
                        fee={group.some((a) => a.fee)}
                      />
                    )}
                    {!ask && (
                      <>
                        <h3>Changes</h3>
                        {group.map((selected) => (
                          <p key={selected.characterId}>
                            {!!others.length && (
                              <strong>
                                {who(selected)?.name ?? "Unavailable"} ·{" "}
                              </strong>
                            )}
                            {selected.fee
                              ? (frozen
                                  ? selected.billStatus === "settled"
                                    ? "Paid"
                                    : "Payment due"
                                  : "Payment request") +
                                " · " +
                                amount(selected) +
                                " · " +
                                selected.fee.payee
                              : "No payment requested."}
                          </p>
                        ))}
                      </>
                    )}
                    {!frozen && !scheduled && !ask && (
                      <p>
                        {others.length
                          ? "Each character receives only their own outcome. "
                          : "Confirming sends one inbox notification. "}
                        {hasEffects && "Sheet changes apply immediately. "}No
                        coins move until the player confirms payment.
                      </p>
                    )}
                  </>
                )}
                {frozen && (
                  <>
                    <p>Situation · {selected.situation || "Not recorded"}</p>
                    {selected.response && <p>Response · {selected.response}</p>}
                    <p>Private DM notes · {selected.notes || "None"}</p>
                  </>
                )}
              </div>
            ) : (
              <fieldset disabled={busy}>
                {target ? (
                  <p className="ruling-audience">
                    <b>{audience(target)}</b>
                    {selected.location && " · " + selected.location}
                    {!question &&
                      !scout &&
                      !others.length &&
                      !selected.revision && (
                        <button
                          type="button"
                          className="ruling-link"
                          onClick={() =>
                            edit({
                              characterId: "",
                              playerId: "",
                              fee: null,
                              effect: undefined,
                              preview: undefined,
                            })
                          }
                        >
                          Change
                        </button>
                      )}
                  </p>
                ) : !selected.revision && !question && !scout ? (
                  <Pick
                    label="Affected character"
                    choices={available.map((t) => ({
                      id: t.characterId,
                      name: audience(t),
                    }))}
                    onPick={(id) =>
                      edit({
                        characterId: id,
                        playerId: rows.find((t) => t.characterId === id)!
                          .ownerId,
                      })
                    }
                  />
                ) : (
                  <p role="alert">Character unavailable. Refresh the roster.</p>
                )}
                {!question &&
                  !scout &&
                  !others.length &&
                  !hasEffects &&
                  !selected.revision && (
                    <label>
                      Event type
                      <select
                        name="eventType"
                        value={ask ? "question" : "outcome"}
                        onChange={(e) => {
                          const next = e.target.value === "question";
                          if (
                            next &&
                            selected.fee &&
                            !window.confirm(
                              "Remove the payment request and switch to a question?",
                            )
                          )
                            return;
                          setAsk(next);
                          edit({ fee: null });
                        }}
                      >
                        <option value="outcome">Outcome</option>
                        <option value="question">Question with choices</option>
                      </select>
                    </label>
                  )}
                {!question && (
                  <label>
                    Matter
                    <input
                      maxLength={240}
                      value={selected.title}
                      onChange={(e) => edit({ title: e.target.value })}
                    />
                  </label>
                )}
                {!ask && (
                  <label>
                    Location (optional)
                    <input
                      maxLength={160}
                      value={selected.location}
                      onChange={(e) => edit({ location: e.target.value })}
                    />
                  </label>
                )}
                {ask ? null : scout ? (
                  <div className="ruling-copy">
                    <b>Scouting follow-up · DM only</b>
                    <p>{selected.situation}</p>
                    <small>
                      Opening this event leaves the player’s report and map
                      unchanged.
                    </small>
                  </div>
                ) : question ? (
                  <div>
                    <p className="ruling-copy">{selected.situation}</p>
                    <p>
                      Player response ·{" "}
                      <strong>
                        {selected.response || "Waiting for a decision"}
                      </strong>
                    </p>
                  </div>
                ) : (
                  <label>
                    Situation (DM only)
                    <textarea
                      maxLength={16000}
                      value={selected.situation}
                      onChange={(e) => edit({ situation: e.target.value })}
                    />
                  </label>
                )}
                <div className={ask ? "event-question" : "ruling-fields"}>
                  {!ask && (
                    <label>
                      Private DM notes
                      <textarea
                        maxLength={4000}
                        value={selected.notes}
                        onChange={(e) => edit({ notes: e.target.value })}
                      />
                    </label>
                  )}
                  <label>
                    {ask ? "Question for " : "Outcome for "}
                    {target?.name || "the player"}
                    <textarea
                      maxLength={4000}
                      value={selected.outcome}
                      onChange={(e) => edit({ outcome: e.target.value })}
                    />
                  </label>
                </div>
                {ask ? (
                  <div className="event-options">
                    <strong>Player choices</strong>
                    {options.map((v, i) => (
                      <div key={i} className="event-choice">
                        <input
                          aria-label={"Choice " + (i + 1)}
                          placeholder={"Choice " + (i + 1)}
                          maxLength={120}
                          value={v}
                          onChange={(e) => {
                            setOptions(
                              options.map((s, n) =>
                                n === i ? e.target.value : s,
                              ),
                            );
                            edit({});
                          }}
                        />
                        {options.length > 2 && (
                          <button
                            type="button"
                            aria-label={"Remove choice " + (i + 1)}
                            onClick={() => {
                              setOptions(options.filter((_, n) => n !== i));
                              edit({});
                            }}
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    ))}
                    {options.length < 6 && (
                      <button
                        type="button"
                        onClick={() => {
                          setOptions([...options, ""]);
                          edit({});
                        }}
                      >
                        Add choice
                      </button>
                    )}
                  </div>
                ) : (
                  <Fee
                    key={selected.id}
                    fee={selected.fee}
                    characterId={selected.characterId}
                    change={(fee) => edit({ fee })}
                  />
                )}
                {!ask && target && (
                  <>
                    {!scheduled && (
                      <RulingEffects
                        key={"effect-" + selected.id}
                        recipient={selected}
                        change={(effect) =>
                          edit({ effect, preview: undefined })
                        }
                      />
                    )}
                    {others.map((a) => {
                      const person = who(a);
                      return (
                        <section
                          key={a.characterId}
                          className="ruling-recipient"
                        >
                          <div className="ruling-audience">
                            <b>
                              {person
                                ? audience(person)
                                : "Unavailable character"}
                            </b>
                            <button
                              type="button"
                              className="ruling-link"
                              onClick={() => {
                                if (
                                  !(a.outcome || a.effect || a.fee) ||
                                  window.confirm(
                                    "Remove this character and their unsent changes?",
                                  )
                                )
                                  edit({
                                    others: others.filter((p) => p !== a),
                                  });
                              }}
                            >
                              Remove character
                            </button>
                          </div>
                          <label>
                            Outcome for{" "}
                            {person?.name ?? "unavailable character"}
                            <textarea
                              maxLength={4000}
                              value={a.outcome}
                              onChange={(e) =>
                                update(a, { outcome: e.target.value })
                              }
                            />
                          </label>
                          <Fee
                            characterId={a.characterId}
                            fee={a.fee}
                            change={(fee) => update(a, { fee })}
                          />
                          {!scheduled && (
                            <RulingEffects
                              recipient={a}
                              change={(effect) =>
                                update(a, { effect, preview: undefined })
                              }
                            />
                          )}
                        </section>
                      );
                    })}
                    {!!available.length && (
                      <button
                        type="button"
                        className="ruling-add"
                        onClick={() => add(!adding)}
                      >
                        {adding ? "Cancel addition" : "Add another character"}
                      </button>
                    )}
                    {adding && (
                      <Pick
                        label="Additional character"
                        choices={available.map((t) => ({
                          id: t.characterId,
                          name: audience(t),
                        }))}
                        onPick={(id) => {
                          const p = available.find(
                            (c) => c.characterId === id,
                          )!;
                          edit({
                            others: [
                              ...others,
                              {
                                characterId: id,
                                playerId: p.ownerId,
                                outcome: "",
                                fee: null,
                              },
                            ],
                          });
                          add(false);
                        }}
                      />
                    )}
                  </>
                )}
                {!question && !scout && !hasEffects && (
                  <>
                    <label className="ruling-check">
                      <input
                        type="checkbox"
                        name="scheduleEvent"
                        checked={scheduled}
                        onChange={(e) => {
                          setScheduled(e.target.checked);
                          setTime(timeFields(undefined, e.target.checked));
                          edit({});
                        }}
                      />
                      Schedule delivery
                    </label>
                    {scheduled && (
                      <small>
                        Scheduled outcomes can send messages and bills. To
                        change HP or XP, turn off scheduling and confirm the
                        ruling yourself.
                      </small>
                    )}
                    {scheduled && (
                      <TimingFields
                        value={time}
                        change={(v) => {
                          setTime(v);
                          edit({});
                        }}
                      />
                    )}
                  </>
                )}
              </fieldset>
            )}
            {problem && <p role="alert">{problem}</p>}
            {!frozen && (
              <div className="ruling-controls">
                {preview ? (
                  <>
                    <button
                      className="ruling-primary"
                      disabled={busy}
                      onClick={() => void save(true)}
                    >
                      {privateClose
                        ? "Confirm private closure"
                        : scheduled
                          ? "Confirm schedule"
                          : ask
                            ? "Send question"
                            : "Confirm and notify"}
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => {
                        review(false);
                        closePrivately(false);
                      }}
                    >
                      {ask || scheduled ? "Edit event" : "Edit ruling"}
                    </button>
                  </>
                ) : (
                  <>
                    {selected.state !== "waiting" && (
                      <button
                        className="ruling-primary"
                        disabled={busy}
                        onClick={() => void checkRuling()}
                      >
                        {ask || scheduled ? "Review event" : "Review ruling"}
                      </button>
                    )}
                    {privateOption && (
                      <button
                        disabled={busy}
                        onClick={() => void checkRuling(true)}
                      >
                        Close privately
                      </button>
                    )}
                    {!ask && !scheduled && (
                      <button disabled={busy} onClick={() => void save(false)}>
                        Save draft
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </section>
        )}
      </div>
    </section>
  );
}
