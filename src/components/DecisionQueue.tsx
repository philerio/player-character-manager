import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import type {
  DecisionCursor,
  DecisionFilter,
  DecisionPage,
  DmDecision,
} from "../../shared/decisions";
import { postSheetAction } from "../google-sheets-api";
import { captureSession } from "../app/services/campaign";
import { errorMessage } from "../app/errors";
import { deferredViews } from "./deferredViews";
import { LoyaltyButton } from "./LoyaltyButton";
import { openDiplomacy } from "./openDiplomacy";

const Detail = deferredViews("decision", () => import("./DecisionDetail")).view(
  (m) => m.DecisionDetail,
);
const filters = {
  all: "All decisions",
  review: "Sheet reviews",
  correction: "Awaiting correction",
  training: "Training",
  exploration: "Hex details",
  land: "Land projects",
  scout: "Scouting reports",
  audience: "Audiences",
};
const Land = deferredViews("land project", () => import("./LandOrders")).view(
  (m) => m.LandDesk,
);
const Scout = deferredViews(
  "scouting report",
  () => import("./ScoutReview"),
).view((m) => m.ScoutReview);
const title = (r: DmDecision) =>
  r.kind === "exploration"
    ? "Hex details · " + r.code
    : r.kind === "land" ||
        r.kind === "chat" ||
        r.kind === "audience" ||
        r.kind === "scout" ||
        r.kind === "encounter"
      ? r.title
      : r.kind === "review"
        ? (r.followUp ? "Correction follow-up · " : "Sheet review · ") +
          r.changes +
          (r.changes === 1 ? " change" : " changes")
        : r.kind === "correction"
          ? "Awaiting player correction"
          : r.kind === "training"
            ? "Training · " + r.label + " " + r.level + " → " + (r.level + 1)
            : "Ruling · " + r.title;

type Props = {
  openSheet: (id: string) => void;
  openHex: (id: string) => void;
  drafts: () => void;
  online: boolean;
};

export function DecisionQueue({ openSheet, openHex, drafts, online }: Props) {
  const [filter, choose] = useState<DecisionFilter>("all");
  const [pages, turn] = useState<DecisionCursor[]>([]);
  const [data, set] = useState<DecisionPage>();
  const [error, fail] = useState("");
  const [message, tell] = useState("");
  const [retry, refresh] = useState(0);
  const [selected, select] =
    useState<
      Exclude<
        DmDecision,
        { kind: "ruling" | "chat" | "encounter" | "audience" | "exploration" }
      >
    >();
  const heading = useRef<HTMLHeadingElement>(null);
  const after = pages.at(-1);
  useEffect(() => {
    const check = () => {
      if (!document.hidden) refresh((n) => n + 1);
    };
    const reset = () => {
      select(undefined);
      check();
    };
    window.addEventListener("pcm-account-refresh", check);
    window.addEventListener("pcm-decisions-changed", check);
    window.addEventListener("sheet-reviewed", check);
    window.addEventListener("pcm-dm-home", reset);
    return () => {
      window.removeEventListener("pcm-account-refresh", check);
      window.removeEventListener("pcm-decisions-changed", check);
      window.removeEventListener("sheet-reviewed", check);
      window.removeEventListener("pcm-dm-home", reset);
    };
  }, []);
  useEffect(() => {
    if (!online) {
      fail("Offline. Reconnect to check decisions.");
      return;
    }
    let live = true;
    const session = captureSession();
    void postSheetAction("decisions.list", { filter, after, home: true }).then(
      (result) => {
        if (!live || !session.current()) return;
        if (after && !result.items.length) {
          turn((p) => p.slice(0, -1));
          return;
        }
        set(result);
        fail("");
      },
      (e) => {
        if (live && session.current()) {
          fail(errorMessage(e, "Could not check outstanding decisions."));
        }
      },
    );
    return () => {
      live = false;
    };
  }, [filter, after, online, retry]);
  const focus = () => requestAnimationFrame(() => heading.current?.focus());
  function browse(next: DecisionCursor[], kind = filter) {
    choose(kind);
    turn(next);
    set(undefined);
    fail("");
    tell("");
    focus();
  }
  function close(result = "") {
    select(undefined);
    tell(result);
    set(undefined);
    refresh((n) => n + 1);
    focus();
  }
  const c = data?.counts;
  const total = c
    ? c.review +
      c.training +
      (c.exploration ?? 0) +
      (c.land ?? 0) +
      (c.audience ?? 0) +
      (c.scout ?? 0)
    : undefined;
  const current = selected && data?.items.find((r) => r.key === selected.key);
  useEffect(() => {
    if (selected && data && !error && !current) {
      select(undefined);
      tell(
        "The previous request is no longer on this page. Showing current decisions.",
      );
    }
  }, [selected, data, current, error]);
  const stale =
    !!selected &&
    !!data &&
    (!current ||
      current.playerId !== selected.playerId ||
      (current.kind === "correction" &&
        selected.kind === "correction" &&
        current.revision !== selected.revision) ||
      (current.kind === "review" &&
        selected.kind === "review" &&
        current.through !== selected.through));
  return (
    <section className="decision-queue" aria-label="DM decisions">
      <div className="dm-heading">
        <h2 tabIndex={-1} ref={heading}>
          Needs your decision
        </h2>
        {!error && total !== undefined && (
          <span className="dm-meta" aria-live="polite">
            {total + (c?.drafts ?? 0)} pending
          </span>
        )}
      </div>
      {!error && data?.botPaused && (
        <p className="decision-saved" role="status">
          Campaign Bot reached a usage limit. You can handle decisions here
          while automatic reviews are paused.
        </p>
      )}
      {!error && !!c?.drafts && (
        <button type="button" className="dm-link decision-row" onClick={drafts}>
          <span>
            <strong>Campaign Bot drafts ({c.drafts})</strong>
            <small>Review before sending</small>
          </span>
          <ArrowRight size={17} aria-hidden="true" />
        </button>
      )}
      {message && (
        <p className="decision-saved" role="status">
          {message}
        </p>
      )}
      {error && (
        <p role="alert">
          Decisions unavailable. {error}{" "}
          <button
            className="dm-text"
            type="button"
            onClick={() => refresh((n) => n + 1)}
          >
            Retry
          </button>
        </p>
      )}
      {selected ? (
        <>
          <div className="dm-heading">
            <button type="button" className="dm-text" onClick={() => close()}>
              ‹ Back to decisions
            </button>
            <button
              type="button"
              className="dm-text"
              onClick={() => openSheet(selected.characterId)}
            >
              Character Sheet
            </button>
            <LoyaltyButton
              key={selected.key}
              characterId={selected.characterId}
              className="dm-text"
              disabled={!!error || stale}
            />
          </div>
          <h3>
            {selected.name} · {selected.owner}
          </h3>
          <p>{title(selected)}</p>
          {stale && (
            <p role="status">
              The queue changed. Return to the list to check the latest
              decisions.
            </p>
          )}
          {selected.kind === "scout" ? (
            <Scout
              key={selected.key}
              item={selected}
              disabled={!!error || stale}
              done={close}
            />
          ) : selected.kind === "land" ? (
            <Land
              key={selected.key}
              address={selected}
              initial={selected.project}
              close={close}
              disabled={!!error || stale}
            />
          ) : (
            <Detail
              key={selected.key}
              item={selected}
              disabled={!!error || stale}
              done={close}
            />
          )}
        </>
      ) : (
        <>
          <div className="dm-heading decision-filter decision-tools">
            <select
              value={filter}
              aria-label="Filter decisions"
              onChange={(e) => browse([], e.target.value as DecisionFilter)}
            >
              {Object.entries(filters).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                  {c && k !== "all" && !error
                    ? " (" + (c[k as keyof typeof c] ?? 0) + ")"
                    : ""}
                </option>
              ))}
            </select>
          </div>
          {!error &&
            (!data ? (
              <p role="status">Checking decisions…</p>
            ) : !data.items.length ? (
              <p className="dm-empty" role="status">
                {filter === "correction"
                  ? "No corrections awaiting a player."
                  : total
                    ? "No decisions in this category."
                    : c?.drafts
                      ? "No other decisions pending."
                      : "No decisions pending."}
              </p>
            ) : (
              data.items.map((r) => (
                <button
                  key={r.key}
                  className="dm-link decision-row"
                  type="button"
                  onClick={() => {
                    tell("");
                    if (r.kind === "exploration") openHex(r.hexId);
                    else if (r.kind === "audience")
                      openDiplomacy({ mission: r.mission });
                    else if (
                      r.kind !== "ruling" &&
                      r.kind !== "chat" &&
                      r.kind !== "encounter"
                    ) {
                      select(r);
                      focus();
                    }
                  }}
                >
                  <span>
                    <strong>{title(r)}</strong>
                    <small>
                      {r.name} · {r.owner}
                      {data.items.some(
                        (other) =>
                          other.characterId !== r.characterId &&
                          other.name === r.name &&
                          other.owner === r.owner,
                      ) && " · " + r.characterId}
                    </small>
                    {r.kind !== "exploration" && (
                      <small>
                        <time dateTime={new Date(r.at).toISOString()}>
                          {new Date(r.at).toLocaleString(undefined, {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })}
                        </time>
                      </small>
                    )}
                  </span>
                  <ArrowRight size={17} aria-hidden="true" />
                </button>
              ))
            ))}
          {!error && data && (after || data.more) && (
            <div className="dm-heading">
              {after && (
                <button
                  className="dm-text"
                  onClick={() => browse(pages.slice(0, -1))}
                >
                  Previous
                </button>
              )}
              <span className="dm-meta">Page {pages.length + 1}</span>
              {data.more && (
                <button
                  className="dm-text"
                  onClick={() => {
                    const { key, at } = data.items.at(-1)!;
                    browse([...pages, { key, at }]);
                  }}
                >
                  Next
                </button>
              )}
            </div>
          )}
          {!!c?.correction && !error && filter !== "correction" && (
            <button
              type="button"
              className="dm-text"
              onClick={() => browse([], "correction")}
            >
              Awaiting correction · {c.correction}
            </button>
          )}
        </>
      )}
    </section>
  );
}
