import {
  useCallback,
  useImperativeHandle,
  type Ref,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Mail } from "lucide-react";
import type { DmMailTarget, MailCounts } from "../../shared/mail";
import {
  accessChangedEvent,
  postSheetAction,
  type SheetCharacter,
  type SheetPlayer,
} from "../google-sheets-api";
import { captureSession } from "../app/services/campaign";
import { AppError } from "../app/errors";
import { deferredViews } from "./deferredViews";
import { previewCursor, setPreview, privateAlert } from "./mailPreview";
import "./InboxButton.css";
import type { Launch } from "../../shared/diplomacy";

const Inbox = deferredViews("inbox", () => import("./Inbox")).view(
  (m) => m.Inbox,
);

export function InboxButton({
  actor,
  characters,
  runningId,
  dmPlayers,
  launch,
  onOpen,
}: {
  actor: string;
  characters: SheetCharacter[];
  runningId?: string;
  dmPlayers?: SheetPlayer[];
  launch?: Ref<(target: DmMailTarget) => void>;
  onOpen?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const initial = useRef<
    DmMailTarget | { kind: "magic" | "npc"; characterId: string } | undefined
  >(undefined);
  const origin = useRef<HTMLElement | null>(null);
  const [signal, signalToUser] = useState<{ phone: boolean }>();
  const cursor = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!signal) return;
    const timer = window.setTimeout(() => signalToUser(undefined), 10000);
    return () => window.clearTimeout(timer);
  }, [signal]);
  const [counts, setCounts] = useState<MailCounts>();
  const [failed, setFailed] = useState(false);
  const [refresh, reload] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const draftClose = useRef<(() => void) | null>(null);
  function dismiss() {
    if (draftClose.current) draftClose.current();
    else setOpen(false);
  }
  const request = useRef(0);
  const last = useRef<MailCounts | undefined>(undefined);
  const owned = useMemo(
    () =>
      characters
        .filter((c) => c.playerId === actor)
        .map((c) => ({ id: c.characterId, name: c.name })),
    [actor, characters],
  );
  const update = useCallback(
    async (poll = false) => {
      const serial = ++request.current,
        session = captureSession();
      try {
        const afterAlert = cursor.current ?? previewCursor(actor) ?? -1;
        const next = await postSheetAction("mail.counts", { afterAlert });
        if (serial !== request.current || !session.current()) return;
        const a = next.alerts;
        if (a && !document.hidden) {
          const stored = previewCursor(actor);
          const phone = stored !== null && a.cursor > stored;
          cursor.current = a.cursor;
          if (stored !== null && stored !== a.cursor) {
            try {
              setPreview(actor, a.cursor);
            } catch {
              /* StorageFeedback reports unavailable storage. */
            }
          }
          if (a.eligible && !dialog.current && (phone || a.banner))
            signalToUser({ phone });
          else if (!next.unread) signalToUser(undefined);
        }
        if (
          poll &&
          (last.current?.version !== next.version ||
            last.current?.unread !== next.unread)
        )
          reload((n) => n + 1);
        last.current = next;
        setCounts(next);
        setFailed(false);
      } catch (error) {
        if (serial !== request.current || !session.current()) return;
        if (
          error instanceof AppError &&
          (error.code === "permission" || error.code === "session")
        ) {
          setOpen(false);
          signalToUser(undefined);
        }
        last.current = undefined;
        setCounts(undefined);
        setFailed(true);
      }
    },
    [actor],
  );
  const diplomacy = useRef<Launch | undefined>(undefined);
  function openInbox(target?: typeof initial.current, desk?: Launch) {
    if (open) return;
    diplomacy.current = desk;
    initial.current = target;
    origin.current =
      target && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    signalToUser(undefined);
    onOpen?.();
    setOpen(true);
    void update();
  }
  useImperativeHandle(launch, () => openInbox);
  useEffect(() => {
    const handle = (e: Event) =>
      openInbox(undefined, (e as CustomEvent<Launch>).detail);
    window.addEventListener("pcm-diplomacy", handle);
    return () => window.removeEventListener("pcm-diplomacy", handle);
  });
  useEffect(() => {
    if (dmPlayers) return;
    function compose(event: Event) {
      const characterId = (event as CustomEvent).detail;
      if (owned.some((c) => c.id === characterId))
        openInbox({
          kind: event.type === "pcm-write-magical-letter" ? "magic" : "npc",
          characterId,
        });
    }
    window.addEventListener("pcm-write-magical-letter", compose);
    window.addEventListener("pcm-write-npc-letter", compose);
    return () => {
      window.removeEventListener("pcm-write-magical-letter", compose);
      window.removeEventListener("pcm-write-npc-letter", compose);
    };
  });
  const refreshAll = useCallback(() => {
    reload((n) => n + 1);
    void update();
  }, [update]);
  useEffect(() => {
    const session = captureSession();
    const invalidate = () => {
      request.current++;
      cursor.current = undefined;
      signalToUser(undefined);
      setOpen(false);
      setCounts(undefined);
    };
    const check = () => {
      if (!session.current()) invalidate();
    };
    const sync = (event: Event) => {
      if (!session.current()) return invalidate();
      if ((event as CustomEvent).detail || (dmPlayers && dialog.current))
        refreshAll();
      else void update(true);
    };
    // Only mounted after authentication. Ignore any other fragment and never
    // route an external alert directly to a character, action or message.
    if (window.location.hash === "#inbox") {
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname + window.location.search,
      );
      setOpen(true);
    }
    if (!document.hidden) void update();
    window.addEventListener("pcm-account-refresh", sync);
    window.addEventListener(accessChangedEvent, invalidate);
    window.addEventListener("storage", check);
    return () => {
      request.current++;
      window.removeEventListener("pcm-account-refresh", sync);
      window.removeEventListener(accessChangedEvent, invalidate);
      window.removeEventListener("storage", check);
    };
  }, [refreshAll, update, !!dmPlayers]);
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!open || !node) return;
    const button = origin.current ?? trigger.current;
    // A background refresh can resize content behind the modal. Keep the
    // document at the same position when returning to that screen.
    const position = window.scrollY;
    if (node.showModal) node.showModal();
    else node.setAttribute("open", "");
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      node.close?.();
      document.body.style.overflow = previous;
      button?.focus({ preventScroll: true });
      if (button?.isConnected && window.scrollY !== position)
        window.scrollTo(0, position);
    };
  }, [open]);
  const unread = counts?.letters ?? counts?.unread;
  return (
    <>
      <button
        type="button"
        ref={trigger}
        className="inbox-trigger"
        aria-haspopup="dialog"
        aria-label={unread == null ? "Inbox" : "Inbox, " + unread + " unread"}
        title="Open inbox"
        onClick={() => openInbox()}
      >
        <Mail size={20} aria-hidden="true" />
        <span>Inbox</span>
        {!!unread && <b aria-hidden="true">{unread > 99 ? "99+" : unread}</b>}
      </button>
      {signal &&
        !open &&
        createPortal(
          <aside className="mail-alert" role="status">
            <button onClick={() => openInbox()}>
              <strong>{signal.phone ? "Phone preview" : "Inbox"}</strong>
              <span>{privateAlert}</span>
              <span>Open inbox</span>
            </button>
            <button
              aria-label="Dismiss alert"
              onClick={() => signalToUser(undefined)}
            >
              ×
            </button>
          </aside>,
          document.body,
        )}
      {open &&
        createPortal(
          <dialog
            className="mail-dialog"
            ref={dialog}
            aria-label="Inbox"
            onCancel={(e) => {
              e.preventDefault();
              dismiss();
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget) dismiss();
            }}
          >
            <div className="mail-window">
              <button
                type="button"
                aria-label="Close inbox"
                className="mail-close"
                onClick={dismiss}
              >
                ×
              </button>
              <Inbox
                launch={diplomacy.current}
                initial={initial.current}
                actor={actor}
                characters={owned}
                runningId={
                  initial.current?.kind === "magic" ||
                  initial.current?.kind === "npc"
                    ? initial.current.characterId
                    : runningId
                }
                dm={
                  dmPlayers
                    ? { players: dmPlayers, roster: characters, actor }
                    : undefined
                }
                draftClose={draftClose}
                closeInbox={() => setOpen(false)}
                counts={counts}
                countFailed={failed}
                refresh={refresh}
                refreshAll={refreshAll}
              />
            </div>
          </dialog>,
          document.body,
        )}
    </>
  );
}
