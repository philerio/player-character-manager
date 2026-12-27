import { useEffect, useState } from "react";
import {
  ChevronRight,
  MessagesSquare,
  MapPin,
  ScrollText,
  Search,
} from "lucide-react";
import { postSheetAction } from "../google-sheets-api";
import { openEventWindow } from "./ChatButton";
import { adventureThread } from "../../shared/adventure";
import { directEvent, type ChatList } from "../../shared/dialogue";
import type { QueuePage } from "../../shared/rulings";
import {
  directoryPageSize,
  type DirectorySite,
} from "../../shared/siteDirectory";
import type { CommandTarget } from "../app/services/commandCenter";
import { deferredViews } from "./deferredViews";
const Directory = deferredViews(
  "place directory",
  () => import("./PlaceDirectory"),
).view(
  (m) => m.default,
  (p) => p.close(),
);

export function HomeEvents({ rows }: { rows: CommandTarget[] }) {
  const [events, set] = useState<QueuePage>();
  const [chats, list] = useState<ChatList>();
  const [error, fail] = useState(false);
  useEffect(() => {
    let seq = 0;
    let timer: number;
    const load = () => {
      const n = ++seq;
      Promise.all([
        postSheetAction("chat.list", { view: "active" }),
        postSheetAction("rulings.list", { state: "active", offset: 0 }),
      ]).then(
        ([c, r]) => {
          if (n !== seq) return;
          set(r);
          list(c);
          fail(false);
        },
        () => {
          if (n === seq) fail(true);
        },
      );
    };
    function refresh() {
      clearTimeout(timer);
      timer = window.setTimeout(load, 150);
    }
    const signals = [
      "pcm-chat-refresh",
      "pcm-chat-changed",
      "pcm-decisions-changed",
      "pcm-account-refresh",
      "online",
    ];
    signals.forEach((k) => window.addEventListener(k, refresh));
    load();
    return () => {
      seq++;
      clearTimeout(timer);
      signals.forEach((k) => window.removeEventListener(k, refresh));
    };
  }, []);
  return (
    <article className="dm-feed">
      <div className="dm-heading">
        <h2>
          <button
            className="dm-open-events"
            aria-haspopup="dialog"
            onClick={() => openEventWindow()}
          >
            <MessagesSquare size={19} /> Active Events
          </button>
        </h2>
        <button
          className="dm-text"
          aria-haspopup="dialog"
          onClick={() => openEventWindow()}
        >
          View all <ChevronRight size={16} />
        </button>
      </div>
      {error ? (
        <p role="alert">Couldn’t refresh events. Try Refresh.</p>
      ) : !events || !chats ? (
        <p role="status">Checking events…</p>
      ) : null}
      {chats && events && !chats.items.length && !events.items.length && (
        <p className="dm-empty">No active events.</p>
      )}
      <div className="dm-scroll">
        {events?.items.map((e) => (
          <button
            key={e.id}
            className="dm-link"
            aria-haspopup="dialog"
            onClick={() => openEventWindow({ matterId: e.id })}
          >
            <ScrollText size={17} />
            <span>
              <strong>{e.title}</strong>
              <small>
                {rows.find((c) => c.characterId === e.characterId)?.name}{" "}
                {e.location && " · " + e.location}
              </small>
            </span>
            <small>{e.state === "waiting" ? "Waiting" : "Review"}</small>
          </button>
        ))}
        {chats?.items.map((c) => (
          <button
            key={c.thread}
            className="dm-link"
            aria-haspopup="dialog"
            onClick={() =>
              openEventWindow({
                target: {
                  characterId: c.characterId,
                  thread: c.thread,
                  encounter: c.encounter,
                },
              })
            }
          >
            <MessagesSquare size={17} />
            <span>
              <strong>
                {directEvent(c.thread) ? c.place : c.speaker + " · " + c.place}
              </strong>
              <small>
                {adventureThread(c.thread) && "Adventure · "}
                {c.name}
              </small>
            </span>
            {c.unread ? (
              <b>Unread</b>
            ) : c.due ? (
              <small>Waiting</small>
            ) : (
              <ChevronRight size={16} />
            )}
          </button>
        ))}
      </div>
    </article>
  );
}
export function HomePlaces({
  importSheet,
}: {
  importSheet: (hexId: string) => void;
}) {
  const [query, search] = useState("");
  const [offset, page] = useState(0);
  const [data, list] = useState<{ sites: DirectorySite[]; more: boolean }>();
  const [error, fail] = useState(false);
  const [edit, show] = useState<{ siteId?: string }>();
  const [version, retry] = useState(0);
  useEffect(() => {
    if (edit) return;
    let live = true;
    const reload = () => retry((n) => n + 1);
    window.addEventListener("pcm-decisions-changed", reload);
    const timer = setTimeout(
      () => {
        void postSheetAction("world.sites", { offset, query }).then(
          (r) => {
            if (live) {
              list(r);
              fail(false);
            }
          },
          () => {
            if (live) fail(true);
          },
        );
      },
      query ? 220 : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
      window.removeEventListener("pcm-decisions-changed", reload);
    };
  }, [offset, query, edit, version]);
  return (
    <article className="dm-places">
      <div className="dm-heading">
        <h2>Settlements &amp; places</h2>
        <button className="dm-text" onClick={() => show({})}>
          Directory <ChevronRight size={16} />
        </button>
      </div>
      <label className="dm-place-search">
        <Search size={16} />
        <input
          type="search"
          maxLength={160}
          aria-label="Find a place"
          placeholder="Name, type or hex"
          value={query}
          onChange={(e) => {
            list(undefined);
            search(e.target.value);
            page(0);
          }}
        />
      </label>
      {error ? (
        <p role="alert">
          Places unavailable.{" "}
          <button className="dm-text" onClick={() => retry((n) => n + 1)}>
            Retry
          </button>
        </p>
      ) : !data ? (
        <p role="status">Checking places…</p>
      ) : !data.sites.length ? (
        <p className="dm-empty">No matching places.</p>
      ) : null}
      <div className="dm-scroll" key={offset}>
        {data?.sites.map((s) => (
          <button
            key={s.id}
            className="dm-link"
            onClick={() => show({ siteId: s.id })}
          >
            <MapPin size={17} />
            <span>
              <strong>{s.name}</strong>{" "}
              <small>
                {s.hexId.split("/").pop()} · {s.kind}
              </small>
            </span>
            <ChevronRight size={16} />
          </button>
        ))}
      </div>
      {(!!offset || data?.more) && (
        <div className="dm-heading">
          <button
            className="dm-text"
            disabled={!offset}
            onClick={() => page(offset - directoryPageSize)}
          >
            Previous
          </button>
          <button
            className="dm-text"
            disabled={!data?.more}
            onClick={() => page(offset + directoryPageSize)}
          >
            Next
          </button>
        </div>
      )}
      {edit && (
        <Directory
          importSheet={importSheet}
          initialSite={edit.siteId}
          close={() => show(undefined)}
        />
      )}
    </article>
  );
}
