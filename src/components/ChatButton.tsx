import type { AdventureLaunch } from "./openAdventure";
import { useEffect, useRef, useState } from "react";
import "./InboxButton.css";
import type { ChatAddress, ChatList } from "../../shared/dialogue";
import { captureSession } from "../app/services/campaign";
import { accessChangedEvent, postSheetAction } from "../google-sheets-api";
import { deferredViews } from "./deferredViews";
const Chats = deferredViews("active chats", () => import("./Dialogue")).view(
  (m) => m.Chats,
  (p) => p.close(),
);

const AdventureSetup = deferredViews(
  "adventures",
  () => import("./AdventureSetup"),
).view(
  (m) => m.AdventureSetup,
  (p) => p.close(),
);

type HomeEvent = { target?: ChatAddress; matterId?: string };
const homeEvent = "pcm-open-event-window";
export function openEventWindow(detail: HomeEvent = {}) {
  window.dispatchEvent(new CustomEvent(homeEvent, { detail }));
}

// The desktop and compact bars share one conversation, badge and polling loop.
export function useChatLauncher(
  enabled: boolean,
  dm: boolean,
  controller: ReturnType<
    typeof import("../app/useAppController").useAppController
  >,
) {
  const [open, show] = useState<HomeEvent & { page: boolean }>();
  const beforeLeave = useRef<(() => boolean) | null>(null);
  const [adventure, prepare] = useState<AdventureLaunch>();
  const [badge, set] = useState<ChatList>();
  const cursor = useRef<number | undefined>(undefined);
  const waiting = useRef(0);
  useEffect(() => {
    if (!enabled) return;
    const session = captureSession();
    let live = true,
      running = false,
      again = false;
    let timer: number;
    function invalidate() {
      live = false;
      show(undefined);
      prepare(undefined);
      set(undefined);
      window.clearTimeout(timer);
    }
    function setup(event: Event) {
      if (dm && session.current())
        prepare((event as CustomEvent<AdventureLaunch>).detail);
    }
    function launch(event: Event) {
      if (session.current())
        show({
          target: (event as CustomEvent<ChatAddress>).detail,
          page: !document.querySelector("dialog:modal"),
        });
    }
    function launchWindow(event: Event) {
      if (dm && session.current())
        show({ ...(event as CustomEvent<HomeEvent>).detail, page: false });
    }
    async function check() {
      window.clearTimeout(timer);
      if (!session.current()) return invalidate();
      if (!live || document.hidden || !navigator.onLine) return;
      if (running) {
        again = true;
        return;
      }
      running = true;
      let delay = dm ? 3000 : 12000;
      try {
        const data = await postSheetAction("chat.list", { view: "badge" });
        if (!live || !session.current()) return;
        if (
          dm &&
          (((cursor.current !== undefined || data.active > 0) &&
            cursor.current !== data.latest) ||
            waiting.current !== (data.waiting ?? 0))
        )
          window.dispatchEvent(new Event("pcm-chat-changed"));
        cursor.current = data.latest;
        waiting.current = data.waiting ?? 0;
        set(data);
        if (data.active) delay = 3000;
      } catch {
        delay = 15000;
      } finally {
        running = false;
        if (live) timer = window.setTimeout(check, again ? 0 : delay);
        again = false;
      }
    }
    void check();
    window.addEventListener("pcm-adventure", setup);
    window.addEventListener("pcm-open-chat", launch);
    window.addEventListener(homeEvent, launchWindow);
    window.addEventListener("pcm-chat-refresh", check);
    window.addEventListener("online", check);
    window.addEventListener(accessChangedEvent, invalidate);
    document.addEventListener("visibilitychange", check);
    return () => {
      live = false;
      window.clearTimeout(timer);
      window.removeEventListener("pcm-adventure", setup);
      window.removeEventListener("pcm-open-chat", launch);
      window.removeEventListener(homeEvent, launchWindow);
      window.removeEventListener("pcm-chat-refresh", check);
      window.removeEventListener("online", check);
      window.removeEventListener(accessChangedEvent, invalidate);
      document.removeEventListener("visibilitychange", check);
    };
  }, [enabled, dm]);
  return {
    unread: (badge?.unread ?? 0) + (badge?.requests ?? 0),
    open: !!open,
    launch: () => show({ page: true }),
    leavePage: () => {
      if (!open?.page) return true;
      if (beforeLeave.current && !beforeLeave.current()) return false;
      show(undefined);
      return true;
    },
    dialogs: (navigation: (leave: () => boolean) => React.ReactNode) =>
      enabled && (
        <>
          {open && (
            <Chats
              navigation={navigation}
              key={open.matterId ?? open.target?.thread ?? "list"}
              initialMatter={open.matterId}
              pageView={open.page}
              beforeLeave={beforeLeave}
              initial={open.target}
              controller={controller}
              dm={dm}
              close={() => show(undefined)}
              latest={badge?.latest}
              requestCount={badge?.requests}
            />
          )}
          {dm && adventure && (
            <AdventureSetup from={adventure} close={() => prepare(undefined)} />
          )}
        </>
      ),
  };
}
