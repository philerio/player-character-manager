import type { BotActivity, BotHealth } from "../../shared/campaignBot";

const labels: Record<BotActivity["kind"], string> = {
  chat: "Campaign Bot answered or ended a chat",
  letter: "Campaign Bot replied to a letter",
  map: "AI Assistant edited map draft",
  enabled: "A DM turned access on",
  disabled: "A DM turned access off",
  clear: "Routine sheet change cleared",
  flag: "Sheet change flagged for a DM",
  proposed: "Campaign Bot prepared a draft for you",
  edited: "You edited a draft",
  approved: "You approved a draft",
  discarded: "You discarded a draft",
  accepted: "Wake-up accepted",
  failed: "Wake-up failed",
  limited: "Campaign Bot reported a usage limit",
  timeout: "Wake-up timed out",
  resumed: "Campaign Bot resumed on a scheduled check",
  confirmed: "Event sync confirmed",
};

function time(at: number) {
  const date = new Date(at);
  return (
    <time dateTime={date.toISOString()}>
      {date.toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      })}
    </time>
  );
}

function progress(health: BotHealth, granted: boolean) {
  const { sync, reviews, wakeConfigured, asOf } = health;
  if (!sync)
    return "Can’t verify saved sync progress. Check the campaign records before resuming.";
  if (!granted)
    return "Automatic work is paused. You can still review drafts and sheet changes.";
  if (sync.paused)
    return "Usage limit reached. Waiting for Campaign Bot’s next scheduled check. You can handle decisions on DM Home.";
  if (sync.retryAt)
    return "Usage limit reached. Automatic reviews are paused. You can handle decisions on DM Home.";
  if (!sync.events && !reviews) return "No work waiting for Campaign Bot.";
  if (!wakeConfigured)
    return "Automatic wake-ups are unavailable. The bot can still request pending work.";
  if (!sync.wake) return "Waiting for the first wake-up.";
  if (sync.wake.result === "timeout")
    return "The last wake-up timed out. Pending work is saved.";
  if (sync.wake.result === "limited")
    return "Usage pause ended. Pending work is saved.";
  if (sync.wake.result === "failed")
    return "Last wake-up failed. Pending work is saved.";
  if (sync.wake.result === "sending")
    return asOf - sync.wake.at > 10000
      ? "The last wake-up has no recorded response."
      : "Waiting for a wake-up response.";
  return "Last wake-up accepted. Work is still pending.";
}

export function CampaignBotHealth({
  health,
  granted,
  openDrafts,
}: {
  health: BotHealth;
  granted: boolean;
  openDrafts: () => void;
}) {
  const { asOf, activity, sync, drafts, reviews, flagged } = health;
  const next = sync?.nextAttemptAt;
  return (
    <section className="bot-health" aria-label="Connection health">
      <div className="chronicle-header">
        <h2>Connection health</h2>
        <small>Checked {time(asOf)}</small>
      </div>
      <div className="bot-progress">
        <strong>{progress(health, granted)}</strong>
        {granted && sync?.retryAt && !next && (
          <div>Usage pause ends {time(sync.retryAt)}</div>
        )}
        {next !== undefined && (
          <div>
            {next > asOf ? (
              <>Next attempt due {time(next)}</>
            ) : (
              "Wake-up due on the next server check."
            )}
          </div>
        )}
        <div>
          Last confirmed event sync ·{" "}
          {sync === null
            ? "Unknown"
            : sync.confirmedAt
              ? time(sync.confirmedAt)
              : granted
                ? "None since access was enabled"
                : "No active connection"}
        </div>
      </div>
      <dl>
        <div>
          <dt>
            {granted || sync?.confirmedAt
              ? "Events awaiting sync"
              : "Approved events"}
          </dt>
          <dd>{sync?.events ?? "Unknown"}</dd>
        </div>
        <div>
          <dt>Sheet changes to check</dt>
          <dd>{reviews}</dd>
        </div>
        <div>
          <dt>Flagged for a DM</dt>
          <dd>{flagged}</dd>
        </div>
        <div>
          <dt>Your pending drafts</dt>
          <dd>{drafts}</dd>
        </div>
      </dl>
      {drafts > 0 && (
        <button className="chronicle-primary" onClick={openDrafts}>
          Review your drafts ({drafts})
        </button>
      )}
      <details className="chronicle-row">
        <summary>
          <strong>Recent activity</strong>
        </summary>
        <p className="chronicle-hint">
          Automatic wake-ups{" "}
          {health.wakeConfigured ? "configured" : "unavailable"} · Personal
          requests {health.personalConfigured ? "configured" : "unavailable"}
        </p>
        {activity.length ? (
          <>
            <ol>
              {activity.map(({ at, kind }, index) => (
                <li key={index}>
                  <span>{labels[kind]}</span> {time(at)}
                </li>
              ))}
            </ol>
            <small>
              Includes the latest sync and wake-up results for this access
              period. A wake-up only requests work. A sync is confirmed when the
              bot reports saving events.
            </small>
          </>
        ) : (
          <p>No recorded activity yet.</p>
        )}
      </details>
    </section>
  );
}
