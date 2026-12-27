import { useEffect, useRef, useState } from "react";
import type { BotStatus } from "../../shared/campaignBot";
import { captureSession } from "../app/services/campaign";
import { errorMessage } from "../app/errors";
import { postSheetAction } from "../google-sheets-api";
import { CampaignBotHealth } from "./CampaignBotHealth";

export function CampaignBotAccess({
  back,
  openDrafts,
}: {
  back: () => void;
  openDrafts: () => void;
}) {
  const [data, setData] = useState<BotStatus>();
  const [pages, setPages] = useState<number[]>([]);
  const [busy, setBusy] = useState(true);
  const [message, tell] = useState("");
  const [error, fail] = useState("");
  const request = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const feedHeading = useRef<HTMLHeadingElement>(null);
  const lock = useRef(false);
  const attempt = useRef<{ revision: number; commandId: string }>(undefined);
  async function load(next: number[], change?: BotStatus) {
    if (lock.current) return;
    const id = ++request.current;
    const session = captureSession();
    const current = () => id === request.current && session.current();
    lock.current = !!change;
    setBusy(true);
    fail("");
    tell("");
    try {
      if (change) {
        if (attempt.current?.revision !== change.revision)
          attempt.current = {
            revision: change.revision,
            commandId: crypto.randomUUID(),
          };
        await postSheetAction("chronicle.delegate", {
          commandId: attempt.current.commandId,
          expectedRevision: change.revision,
          enabled: !change.enabled,
        });
        if (!current()) return;
      }
      const status = await postSheetAction("chronicle.bot", {
        health: true,
        after: next.at(-1),
      });
      if (!current()) return;
      setData(status);
      setPages(next);
      if (change)
        tell(
          status.enabled
            ? "Campaign Bot permission is on."
            : "Campaign Bot permission is off.",
        );
      else if (next.length)
        requestAnimationFrame(() => feedHeading.current?.focus());
    } catch (e) {
      if (current())
        fail(errorMessage(e, "Couldn’t check Campaign Bot access."));
    } finally {
      if (id === request.current) lock.current = false;
      if (current()) setBusy(false);
    }
  }
  useEffect(() => {
    heading.current?.focus();
    void load([]);
    return () => {
      request.current++;
    };
  }, []);
  const page = data?.preview;
  return (
    <section className="dm-home chronicle bot-access" aria-label="Campaign Bot">
      <div className="chronicle-actions">
        <button onClick={back}>‹ Administration</button>
        <button disabled={busy} onClick={() => void load(pages)}>
          Refresh
        </button>
      </div>
      <h1 tabIndex={-1} ref={heading}>
        Campaign Bot
      </h1>
      {busy && <p role="status">Checking Campaign Bot status…</p>}
      {error && (
        <p role="alert">{error} Refresh to confirm the current setting.</p>
      )}
      {message && <p role="status">{message}</p>}
      {data && !error && (
        <>
          <div className="chronicle-header">
            <h2>Campaign access</h2>
            <button
              type="button"
              role="switch"
              aria-checked={data.enabled}
              aria-label="Allow Campaign Bot access"
              disabled={busy || (!data.enabled && data.pairing !== "self")}
              onClick={() => void load(pages, data)}
            >
              <span aria-hidden="true" />
              {data.enabled ? "On" : "Off"}
            </button>
          </div>
          <p className="chronicle-hint">
            {data.pairing === "unassigned"
              ? "Disconnected. No DM is paired on the server. You can still preview the event feed."
              : !data.configured
                ? "Disconnected. Server credentials are missing or invalid. Changing permission here sends nothing."
                : data.granted
                  ? "API access is allowed. The bot’s current availability is unknown."
                  : data.enabled
                    ? "Access is blocked. Check the paired DM account, then turn permission off and have the paired DM enable it again."
                    : "API access is off. Campaign Bot cannot read the feed or review changes."}
          </p>
          <p className="chronicle-hint">
            {data.pairing === "self" ? "You are the paired DM. " : ""}
            Only the paired DM can turn access on. Any DM can turn it off.
          </p>
          {data.health && (
            <CampaignBotHealth
              health={data.health}
              granted={data.granted}
              openDrafts={openDrafts}
            />
          )}
          {data.health === null && (
            <p role="alert">
              Connection health and activity are unavailable. You can still
              change access. Refresh to try again.
            </p>
          )}
          <details className="chronicle-row">
            <summary>
              <strong>What access allows</strong>
            </summary>
            <p>
              Campaign Bot can read approved events and individual outcomes,
              clear routine sheet notifications or flag changes. DMs handle
              exceptions, corrections and training.
            </p>
            <p>
              Verified personal requests can also retrieve records the paired DM
              can see, including their private notes, and prepare private
              drafts. Campaign Bot can answer chats and letters directly, end
              chats, adjust shop stock and save private map drafts. Map edits
              alert you in Inbox. Only a DM can publish maps, reveal
              discoveries, approve rulings or send new correspondence from
              drafts.
            </p>
          </details>
          <div className="chronicle-header">
            <h2 tabIndex={-1} ref={feedHeading}>
              Event feed
            </h2>
            <button disabled={busy} onClick={() => void load(page ? [] : [0])}>
              {page ? "Close preview" : "Preview event feed"}
            </button>
          </div>
          <p className="chronicle-hint">
            Previewing sends nothing. Moving an entry to drafts or setting it
            aside keeps its last approved version in the feed until you approve
            a replacement.
          </p>
          {page && (
            <>
              {!page.events.length && (
                <p className="chronicle-empty">
                  {pages.length > 1
                    ? "No more approved entries."
                    : "No approved entries yet."}
                </p>
              )}
              {page.events.map((e) => (
                <details className="chronicle-row" key={e.id}>
                  <summary>
                    <span>
                      <strong>{e.title}</strong>
                      <small>
                        {e.day}
                        {e.worldDay && " · " + e.worldDay} · {e.id} · Revision{" "}
                        {e.revision}
                      </small>
                    </span>
                  </summary>
                  <div className="chronicle-copy">
                    {e.summary && <p>{e.summary}</p>}
                    {e.outcomes.map((p, i) => (
                      <div key={i}>
                        <strong>{p.name}</strong>
                        <p>{p.outcome}</p>
                      </div>
                    ))}
                  </div>
                </details>
              ))}
              <div className="chronicle-actions">
                {pages.length > 1 && (
                  <button
                    disabled={busy}
                    onClick={() => void load(pages.slice(0, -1))}
                  >
                    Previous page
                  </button>
                )}
                {page.more && (
                  <button
                    disabled={busy}
                    onClick={() => void load([...pages, page.next])}
                  >
                    Next page
                  </button>
                )}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
