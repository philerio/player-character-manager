import { useEffect, useRef, useState } from "react";
import type {
  BotDraft,
  DraftPage,
  DraftPreview,
  PendingDraft,
  ProposalRecipient,
} from "../../shared/botDrafts";
import type { WalletOverview } from "../../shared/ledger";
import { expenseName } from "../../shared/progression";
import { captureSession } from "../app/services/campaign";
import { postSheetAction } from "../google-sheets-api";
import { errorMessage } from "../app/errors";
import { RulingEffects } from "./RulingEffects";
import "./Rulings.css";
import "./BotDrafts.css";

const labels = {
  ruling: "Ruling",
  letter: "Letter",
  reply: "Reply",
  announcement: "Announcement",
};
const start = () => window.scrollTo(0, 0);

function Consequences({
  recipient: r,
  change,
}: {
  recipient: ProposalRecipient;
  change: (p: Partial<ProposalRecipient>) => void;
}) {
  const [wallets, set] = useState<WalletOverview[]>([]);
  const [error, fail] = useState("");
  const fee = r.fee;
  useEffect(() => {
    if (!fee) return;
    let active = true;
    const session = captureSession();
    void postSheetAction("finance.wallets", {}).then(
      (result) => {
        if (active && session.current()) set(result.wallets);
      },
      () => {
        if (active)
          fail(
            "Could not load receiving purses. Reopen the draft to try again.",
          );
      },
    );
    return () => {
      active = false;
    };
  }, [!!fee]);
  return (
    <>
      <RulingEffects recipient={r} change={(effect) => change({ effect })} />
      {!fee ? (
        <button
          type="button"
          className="ruling-link"
          onClick={() =>
            change({
              fee: {
                destination: null,
                payee: expenseName,
                coins: { pp: 0, gp: 0, sp: 0, cp: 0 },
              },
            })
          }
        >
          Add a bill
        </button>
      ) : (
        <div className="draft-bill">
          <strong>Payment request</strong>
          <div className="draft-coins">
            {(["pp", "gp", "sp", "cp"] as const).map((k) => (
              <label key={k}>
                {k.toUpperCase()}
                <input
                  type="number"
                  min="0"
                  step="1"
                  inputMode="numeric"
                  value={fee.coins[k] || ""}
                  placeholder="0"
                  onChange={(e) =>
                    change({
                      fee: {
                        ...fee,
                        coins: { ...fee.coins, [k]: Number(e.target.value) },
                      },
                    })
                  }
                />
              </label>
            ))}
          </div>
          <label>
            Payment destination
            <select
              value={fee.destination ?? ""}
              onChange={(e) => {
                const wallet = wallets.find(
                  (w) => w.accountId === e.target.value,
                );
                change({
                  fee: {
                    ...fee,
                    destination: wallet?.accountId ?? null,
                    payee: wallet?.name ?? expenseName,
                  },
                });
              }}
            >
              <option value="">{expenseName}</option>
              {fee.destination &&
                !wallets.some((w) => w.accountId === fee.destination) && (
                  <option value={fee.destination}>
                    {fee.payee} · check purse
                  </option>
                )}
              {wallets
                .filter(
                  (w) => w.characterId !== r.characterId && w.balance !== null,
                )
                .map((w) => (
                  <option key={w.accountId} value={w.accountId}>
                    {w.name} · {w.playerName}
                  </option>
                ))}
            </select>
          </label>
          {error && <p role="alert">{error}</p>}
          <button
            type="button"
            className="ruling-link"
            onClick={() => change({ fee: null })}
          >
            Remove bill
          </button>
        </div>
      )}
    </>
  );
}
function Editor({
  item,
  d,
  edit,
}: {
  item: PendingDraft;
  d: BotDraft;
  edit: (d: BotDraft) => void;
}) {
  const { audience } = item;
  if (d.kind === "ruling")
    return (
      <>
        {d.matter ? (
          <h2>{d.title}</h2>
        ) : (
          <label>
            Event title
            <input
              maxLength={240}
              value={d.title}
              onChange={(e) => edit({ ...d, title: e.target.value })}
            />
          </label>
        )}
        {d.recipients.map((r, i) => {
          const change = (patch: Partial<ProposalRecipient>) =>
            edit({
              ...d,
              recipients: d.recipients.map((a, j) =>
                i === j ? { ...a, ...patch } : a,
              ),
            });
          return (
            <section className="draft-recipient" key={r.characterId}>
              <label>
                Outcome for {audience.targets[i].label}
                <textarea
                  value={r.outcome}
                  maxLength={4000}
                  rows={4}
                  onChange={(e) => change({ outcome: e.target.value })}
                />
              </label>
              <Consequences recipient={r} change={change} />
            </section>
          );
        })}
      </>
    );
  return (
    <>
      <p>
        <strong>From</strong> {audience.from}
      </p>
      <p>
        <strong>To</strong> {audience.targets.map((t) => t.label).join(", ")}
      </p>
      {d.kind === "reply" ? (
        <h2>{audience.subject}</h2>
      ) : (
        <label>
          Subject
          <input
            maxLength={240}
            value={d.subject}
            onChange={(e) => edit({ ...d, subject: e.target.value })}
          />
        </label>
      )}
      <label>
        Message
        <textarea
          name="body"
          maxLength={16000}
          rows={8}
          value={d.body}
          onChange={(e) => edit({ ...d, body: e.target.value })}
        />
      </label>
    </>
  );
}

export function BotDrafts({
  back,
  backLabel,
}: {
  back: () => void;
  backLabel: string;
}) {
  const [page, show] = useState<DraftPage>();
  const [cursors, move] = useState<number[]>([]);
  const [item, select] = useState<PendingDraft>();
  const [draft, edit] = useState<BotDraft>();
  const [preview, review] = useState<DraftPreview>();
  const [discard, confirmDiscard] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const [message, tell] = useState("");
  const [refresh, reload] = useState(0);
  const live = useRef(false);
  const before = cursors.at(-1);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    let active = true;
    const session = captureSession();
    show(undefined);
    void postSheetAction("drafts.list", { before }).then(
      (data) => {
        if (!active || !session.current()) return;
        if (before && !data.items.length) move((p) => p.slice(0, -1));
        else show(data);
      },
      (e) => {
        if (active && session.current()) fail(errorMessage(e));
      },
    );
    return () => {
      active = false;
    };
  }, [before, refresh]);
  const dirty = item && draft !== item.draft;
  const [leaving, warn] = useState(false);
  function close(msg = "") {
    edit(undefined);
    select(undefined);
    review(undefined);
    fail("");
    tell(msg);
    warn(false);
    confirmDiscard(false);
    reload((n) => n + 1);
    start();
  }
  async function run(task: (current: () => boolean) => Promise<void>) {
    if (busy) return;
    const session = captureSession();
    const current = () => live.current && session.current();
    setBusy(true);
    tell("");
    fail("");
    warn(false);
    try {
      await task(current);
    } catch (e) {
      if (current()) {
        review(undefined);
        fail(errorMessage(e));
      }
    } finally {
      if (current()) setBusy(false);
    }
  }
  function open(id: string) {
    void run(async (current) => {
      const data = await postSheetAction("drafts.read", { id });
      if (current()) {
        select(data);
        edit(data.draft);
        start();
      }
    });
  }
  function save(next: boolean) {
    if (!item || !draft) return;
    void run(async (current) => {
      let revision = item.revision;
      if (dirty) {
        const result = await postSheetAction("drafts.change", {
          operation: "edit",
          id: item.id,
          expectedRevision: revision,
          draft,
          commandId: crypto.randomUUID(),
        });
        if (!current()) return;
        revision = result.revision;
        select({ ...item, draft, revision });
        tell("Changes saved privately.");
      }
      if (next) {
        const data = await postSheetAction("drafts.preview", {
          id: item.id,
          expectedRevision: revision,
        });
        if (current()) {
          review(data);
          start();
        }
      }
    });
  }
  function finish() {
    if (!item || (!preview && !discard)) return;
    void run(async (current) => {
      const result = await postSheetAction("drafts.change", {
        id: item.id,
        expectedRevision: item.revision,
        commandId: crypto.randomUUID(),
        ...(preview
          ? { operation: "approve" as const, reviewKey: preview.reviewKey }
          : { operation: "discard" as const }),
      });
      if (!current()) return;
      close(
        result.state === "approved"
          ? draft?.kind === "ruling"
            ? "Ruling sent and approved consequences applied."
            : "Message sent."
          : "Draft discarded. Nothing was sent.",
      );
      for (const name of [
        "pcm-decisions-changed",
        "pcm-replies-changed",
        "pcm-account-refresh",
      ])
        window.dispatchEvent(new Event(name));
    });
  }
  const selected = item && draft;
  return (
    <section className="dm-home bot-drafts" aria-labelledby="draft-heading">
      <button
        className="dm-text"
        type="button"
        disabled={busy}
        onClick={() =>
          item
            ? preview
              ? review(undefined)
              : dirty
                ? warn(true)
                : close()
            : back()
        }
      >
        ‹ {preview ? "Back to editing" : item ? "All drafts" : backLabel}
      </button>
      <h1 id="draft-heading">
        {preview
          ? "Review delivery"
          : selected
            ? labels[selected.kind] + " draft"
            : "Campaign Bot drafts"}
      </h1>
      {message && (
        <p role="status" className="decision-saved">
          {message}
        </p>
      )}
      {error && (
        <p role="alert">
          {error}{" "}
          {!item && (
            <button type="button" onClick={() => close()}>
              Refresh drafts
            </button>
          )}
        </p>
      )}
      {busy && <p role="status">Checking campaign records…</p>}
      {!item || !draft ? (
        <article>
          <p>
            Only you can see these proposals. Nothing goes to players until you
            approve it.
          </p>
          {page?.items.map((row) => (
            <button
              type="button"
              className="dm-link"
              disabled={busy}
              key={row.id}
              onClick={() => open(row.id)}
            >
              <span>
                <strong>{row.title}</strong>
                <small>
                  {labels[row.kind]} · {row.to}
                </small>
              </span>
              <small>{new Date(row.at).toLocaleDateString()}</small>
            </button>
          ))}
          {page && !page.items.length && <p>No drafts awaiting review.</p>}
          {before && (
            <button
              type="button"
              disabled={busy}
              className="dm-text"
              onClick={() => move((p) => p.slice(0, -1))}
            >
              Newer drafts
            </button>
          )}
          {page?.next && (
            <button
              type="button"
              disabled={busy}
              className="dm-text"
              onClick={() => move((p) => [...p, page.next!])}
            >
              Older drafts
            </button>
          )}
        </article>
      ) : (
        <article>
          <fieldset disabled={busy}>
            {leaving ? (
              <>
                <p>
                  Leave without saving your edits? The last saved draft will
                  remain.
                </p>
                <div className="draft-actions">
                  <button onClick={() => warn(false)}>Keep editing</button>
                  <button onClick={() => close()}>Leave without saving</button>
                </div>
              </>
            ) : discard ? (
              <>
                <p>
                  Discard this draft and any unsaved changes? Nothing will be
                  sent.
                </p>
                <div className="draft-actions">
                  <button onClick={() => confirmDiscard(false)}>
                    Keep draft
                  </button>
                  <button className="draft-primary" onClick={finish}>
                    Confirm discard
                  </button>
                </div>
              </>
            ) : preview ? (
              <>
                <h2>{preview.subject}</h2>
                <p>From {preview.from}</p>
                {preview.messages.map((entry, i) => (
                  <section className="draft-recipient" key={i}>
                    <strong>To {entry.to}</strong>
                    <p className="draft-body">{entry.body}</p>
                  </section>
                ))}
                {draft.kind === "ruling" && (
                  <p>
                    Any HP and XP changes apply immediately. Bills go to the
                    players for payment.
                  </p>
                )}
                <div className="draft-actions">
                  <button className="draft-primary" onClick={finish}>
                    {draft.kind === "ruling"
                      ? "Approve and apply ruling"
                      : "Approve and send"}
                  </button>
                  <button onClick={() => review(undefined)}>Edit</button>
                </div>
              </>
            ) : (
              <>
                <p>
                  Private to you. Check names, amounts and player-facing text
                  before approving.
                </p>
                <Editor item={item} d={draft} edit={edit} />
                <div className="draft-actions">
                  <button className="draft-primary" onClick={() => save(true)}>
                    {dirty ? "Save and review" : "Review delivery"}
                  </button>
                  {dirty && (
                    <button onClick={() => save(false)}>Save draft</button>
                  )}
                  <button onClick={() => confirmDiscard(true)}>
                    Discard draft
                  </button>
                </div>
              </>
            )}
          </fieldset>
        </article>
      )}
    </section>
  );
}
