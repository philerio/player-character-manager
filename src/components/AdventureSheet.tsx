import { EventNavigation } from "./EventNavigation";
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ChevronRight, ChevronUp } from "lucide-react";
import {
  loadSharedRosterCache,
  postSheetAction,
  readCharacterSheet,
} from "../google-sheets-api";
import { equippedStats } from "../../shared/defense";
import type { SheetFields } from "../../shared/characterSheet";
import { captureSession, checkCharacter } from "../app/services/campaign";
import { hpChanged } from "../app/services/characterSheet";
import { sheetSnapshot, type Snapshot } from "../app/services/sheetPrint";
import { appStorage } from "../app/storage";
import { errorMessage } from "../app/errors";
import { PrintableRecord } from "./PrintableRecord";
import { CurrentHp } from "./CurrentHp";
import { CharacterReference } from "./CharacterReference";
import "./PrintSheet.css";
import "./AdventureSheet.css";

// The collapsed bar also needs current gear to show the same AC as the sheet.
async function readReference(characterId: string, expanded: boolean) {
  const session = captureSession();
  const sheet = await readCharacterSheet(characterId, true);
  session.check();
  checkCharacter(characterId, sheet);
  const data = expanded ? await sheetSnapshot(sheet) : undefined;
  const [book, gear] = await Promise.all([
    data?.conditions ?? postSheetAction("conditions.read", { characterId }),
    data?.gear ?? postSheetAction("gear.read", { characterId }),
  ]);
  checkCharacter(characterId, gear);
  session.check();
  checkCharacter(characterId, book);
  if (book.sheetRevision !== sheet.revision)
    throw Error("Sheet changed while loading. Try again.");
  return {
    data,
    stats: equippedStats(
      sheet.fields,
      book.entries,
      book.now,
      gear.items,
      sheet.classes,
    ).fields,
  };
}

function useReference(characterId: string, expanded: boolean) {
  const [record, set] = useState<{ data?: Snapshot; stats: SheetFields }>();
  const [error, fail] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const session = captureSession();
    let serial = 0,
      timer: number;
    async function refresh() {
      clearTimeout(timer);
      const id = ++serial;
      if (document.hidden || !session.current()) return;
      try {
        const next = await readReference(characterId, expanded);
        if (id !== serial || !session.current()) return;
        set(next);
        fail("");
        timer = window.setTimeout(refresh, 30000);
      } catch (e) {
        if (id !== serial || !session.current()) return;
        set(undefined);
        fail(errorMessage(e, "Could not load this sheet."));
      }
    }
    const hp = (e: Event) => {
      if ((e as CustomEvent<string>).detail === characterId) void refresh();
    };
    void refresh();
    window.addEventListener(hpChanged, hp);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      serial++;
      clearTimeout(timer);
      window.removeEventListener(hpChanged, hp);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [characterId, expanded, attempt]);
  return {
    record,
    error,
    reload: () => {
      fail("");
      retry((n) => n + 1);
    },
  };
}

function SheetDialog({
  full = false,
  close,
  children,
}: {
  full?: boolean;
  close: () => void;
  children: React.ReactNode;
}) {
  const navigation = useContext(EventNavigation);
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className={full ? "scene-sheet" : "reference-drawer"}
      ref={ref}
      aria-label={full ? "Full character sheet" : "Character sheet"}
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      {children}
      {!full && navigation}
    </dialog>
  );
}

export function AdventureSheet({
  characterId,
  editable,
  cover,
}: {
  characterId: string;
  editable: boolean;
  cover: (covered: boolean) => void;
}) {
  const [preference] = useState(() => {
    const player = loadSharedRosterCache()?.currentPlayer.playerId;
    return player && "pcm-adventure-sheet:" + player;
  });
  const [wide] = useState(() => window.matchMedia("(min-width: 1000px)"));
  const [desktop, resize] = useState(wide.matches);
  const [side, showSide] = useState(
    () => !!preference && appStorage.getItem(preference) === "open",
  );
  const [drawer, showDrawer] = useState(false);
  const [full, showFull] = useState(false);
  const open = desktop ? side : drawer;
  const { record, error, reload } = useReference(characterId, open);
  const stats = record?.stats;
  const data = record?.data;
  const trigger = useRef<HTMLButtonElement>(null);
  const touch = useRef(0);
  function toggle(value: boolean) {
    if (desktop) {
      showSide(value);
      if (preference) appStorage.setItem(preference, value ? "open" : "closed");
    } else showDrawer(value);
    if (!value) {
      showFull(false);
      trigger.current?.focus({ preventScroll: true });
    }
  }
  useEffect(() => {
    function change() {
      resize(wide.matches);
      showDrawer(false);
      showFull(false);
    }
    wide.addEventListener("change", change);
    return () => wide.removeEventListener("change", change);
  }, [wide]);
  const covered = drawer || full;
  useLayoutEffect(() => {
    cover(covered);
    return () => cover(false);
  }, [covered, cover]);
  useEffect(() => {
    if (!desktop || !open || full) return;
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        toggle(false);
      }
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [desktop, open, full]);

  const content = open && (
    <div className="reference-content">
      <button
        type="button"
        className="reference-close"
        aria-label="Collapse character sheet"
        onClick={() => toggle(false)}
        onTouchStart={(e) => {
          touch.current = e.touches[0].clientY;
        }}
        onTouchEnd={(e) => {
          if (!desktop && e.changedTouches[0].clientY - touch.current > 36)
            toggle(false);
        }}
      >
        {desktop && (
          <>
            Character sheet <ChevronRight aria-hidden size={20} />
          </>
        )}
      </button>
      {data ? (
        <>
          <h3 className="reference-identity">
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={() => showFull(true)}
            >
              <span>
                {data.sheet.name}
                <small>
                  {data.sheet.classes
                    .map((c) =>
                      [c.label, c.level].filter((v) => v != null).join(" "),
                    )
                    .join(" / ")}
                </small>
              </span>
              <ChevronRight size={18} aria-hidden />
            </button>
          </h3>
          <CharacterReference data={data} editable={editable} />
        </>
      ) : error ? (
        <div role="alert">
          <p>{error}</p>
          <button type="button" onClick={reload}>
            Retry
          </button>
        </div>
      ) : (
        <p role="status">Reading the character sheet…</p>
      )}
      {full && (
        <SheetDialog full close={() => showFull(false)}>
          <div className="print-toolbar">
            <button
              type="button"
              className="secondary-action"
              onClick={() => showFull(false)}
            >
              Back to reference
            </button>
          </div>
          {data ? (
            <PrintableRecord
              data={data}
              charts={false}
              hitPoints={
                stats && (
                  <CurrentHp
                    sheet={data.sheet}
                    values={stats}
                    editable={editable}
                  />
                )
              }
            />
          ) : (
            <p role="alert">{error}</p>
          )}
        </SheetDialog>
      )}
    </div>
  );
  return (
    <>
      <button
        type="button"
        ref={trigger}
        className="reference-toggle"
        aria-expanded={open}
        onClick={() => toggle(!open)}
        onTouchStart={(e) => {
          touch.current = e.touches[0].clientY;
        }}
        onTouchEnd={(e) => {
          if (!desktop && touch.current - e.changedTouches[0].clientY > 36)
            toggle(true);
        }}
      >
        <span>
          Character sheet
          <small>
            {stats
              ? "HP " +
                (stats.currentHp ?? "—") +
                "/" +
                (stats.maximumHp ?? "—") +
                " · AC " +
                (stats.armorClass ?? "—")
              : error
                ? "Retry"
                : "…"}
          </small>
        </span>
        {desktop ? (
          <ChevronRight size={16} aria-hidden />
        ) : (
          <ChevronUp size={16} aria-hidden />
        )}
      </button>
      {open &&
        (desktop ? (
          <aside className="reference-side" aria-label="Character sheet">
            {content}
          </aside>
        ) : (
          <SheetDialog close={() => toggle(false)}>{content}</SheetDialog>
        ))}
    </>
  );
}
