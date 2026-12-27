import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { ArrowLeft, Bell, Smartphone } from "lucide-react";
import {
  alertTopics,
  type MailPreferences,
  type AlertTopic,
} from "../../shared/mailAlerts";
import { postSheetAction } from "../google-sheets-api";
import { captureSession } from "../app/services/campaign";
import { AppError, errorMessage } from "../app/errors";
import { privateAlert, previewCursor, setPreview } from "./mailPreview";
import "./NotificationPreferences.css";

const names: Record<AlertTopic, string> = {
  letters: "Letters and replies",
  decisions: "Decisions and answers",
  announcements: "Announcements",
  money: "Payments and bills",
  training: "Training",
  character: "XP, conditions and sheet reviews",
  scouting: "Scouting and missions",
  territory: "Land development",
};
function support() {
  if (
    !window.isSecureContext ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  )
    return "This browser doesn’t currently offer web push.";
  if (Notification.permission === "denied")
    return "Notifications are blocked in this browser’s settings.";
  return "This browser supports web push.";
}

export function NotificationPreferences({
  actor,
  back,
  saved,
  closeRef,
}: {
  actor: string;
  back: () => void;
  saved: () => void;
  closeRef?: RefObject<(() => void) | null>;
}) {
  const [prefs, set] = useState<MailPreferences>();
  const [preview, enable] = useState(false);
  const [example, show] = useState(false);
  const [attempt, reload] = useState(0);
  const [error, fail] = useState("");
  const [saving, busy] = useState(false);
  const [stale, conflict] = useState(false);
  const mounted = useRef(false);
  const lock = useRef(false);
  const title = useRef<HTMLHeadingElement>(null);
  const sample = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!closeRef) return;
    closeRef.current = () => {
      if (!lock.current) back();
    };
    return () => {
      closeRef.current = null;
    };
  }, [closeRef, back]);
  useEffect(() => {
    let active = true;
    mounted.current = true;
    const session = captureSession();
    title.current?.focus();
    set(undefined);
    fail("");
    conflict(false);
    enable(previewCursor(actor) !== null);
    void postSheetAction("mail.preferences", {}).then(
      (data) => {
        if (active && session.current()) set(data);
      },
      (e) => {
        if (active && session.current())
          fail(errorMessage(e, "Could not load your preferences."));
      },
    );
    return () => {
      active = false;
      mounted.current = false;
    };
  }, [actor, attempt]);
  useEffect(() => {
    if (example) sample.current?.focus();
  }, [example]);
  async function save() {
    if (!prefs || lock.current || stale) return;
    const session = captureSession();
    lock.current = true;
    busy(true);
    fail("");
    try {
      const confirmed = await postSheetAction("mail.preferences.save", {
        expectedVersion: prefs.version,
        banners: prefs.banners,
        topics: prefs.topics,
      });
      if (!mounted.current || !session.current()) return;
      set(confirmed);
      try {
        if (preview || previewCursor(actor) !== null)
          setPreview(actor, preview ? confirmed.cursor : null);
      } catch {
        enable(previewCursor(actor) !== null);
        fail(
          "Account preferences saved. This browser could not save the phone preview setting.",
        );
        return;
      }
      saved();
    } catch (e) {
      if (!mounted.current || !session.current()) return;
      const changed = e instanceof AppError && e.code === "conflict";
      conflict(changed);
      fail(
        changed
          ? "Preferences changed on another device. Reload to see the latest choices."
          : errorMessage(e, "Could not save your preferences."),
      );
    } finally {
      lock.current = false;
      if (mounted.current) busy(false);
    }
  }
  return (
    <section
      className="mail-panel mail-preferences"
      aria-label="Notification preferences"
    >
      <header className="mail-heading">
        <button
          type="button"
          disabled={saving}
          onClick={back}
          aria-label="Back to inbox"
        >
          <ArrowLeft size={20} />
        </button>
        <h2 ref={title} tabIndex={-1}>
          Notifications
        </h2>
      </header>
      <div className="alert-options">
        {!prefs && !error && <p role="status">Loading preferences…</p>}
        {prefs && (
          <fieldset disabled={saving || stale}>
            <legend>For this account</legend>
            <label className="alert-channel">
              <input
                type="checkbox"
                checked={prefs.banners}
                onChange={(e) => set({ ...prefs, banners: e.target.checked })}
              />
              <span>Show banners while the app is open</span>
            </label>
            <div className="alert-topic-heading">
              <h3>Alert me about</h3>
              <button
                onClick={() =>
                  set({
                    ...prefs,
                    topics: prefs.topics.length ? [] : alertTopics,
                  })
                }
              >
                {prefs.topics.length ? "Mute all" : "Select all"}
              </button>
            </div>
            <p>Muted mail still arrives and counts toward your unread badge.</p>
            <div className="alert-topics">
              {alertTopics.map((t) => (
                <label key={t}>
                  <input
                    type="checkbox"
                    name={t}
                    checked={prefs.topics.includes(t)}
                    onChange={(e) =>
                      set({
                        ...prefs,
                        topics: e.target.checked
                          ? [...prefs.topics, t]
                          : prefs.topics.filter((k) => k !== t),
                      })
                    }
                  />
                  {names[t]}
                </label>
              ))}
            </div>
            <div className="alert-device">
              <h3>
                <Smartphone size={18} />
                Phone alerts <small>Local preview only</small>
              </h3>
              <label className="alert-channel">
                <input
                  type="checkbox"
                  name="preview"
                  checked={preview}
                  onChange={(e) => enable(e.target.checked)}
                />
                Preview new alerts on this device
              </label>
              <p>
                See a private preview inside the app when new mail arrives or
                when you return. Live phone delivery is disconnected.
              </p>
              <button
                type="button"
                aria-expanded={example}
                onClick={() => show(!example)}
              >
                <Bell size={16} />
                {example ? "Hide preview" : "Preview phone alert"}
              </button>
              {example && (
                <button className="alert-example" ref={sample} onClick={back}>
                  <strong>Campaign Manager</strong>
                  <span>{privateAlert}</span>
                  <span>Open inbox</span>
                </button>
              )}
              <details>
                <summary>iPhone and Android support</summary>
                <p>{support()} No permission is requested here.</p>
                <p>
                  For future live alerts, add the app to the Home Screen on
                  iPhone with iOS 16.4 or later. On Android, use a browser that
                  supports web push. Each device will need permission.
                </p>
              </details>
            </div>
          </fieldset>
        )}
      </div>
      <footer>
        {error && (
          <>
            <span role="alert">{error}</span>
            <button onClick={() => reload((n) => n + 1)}>
              Reload preferences
            </button>
          </>
        )}
        {prefs && !stale && (
          <button
            className="alert-save"
            disabled={saving}
            onClick={() => void save()}
          >
            {saving ? "Saving…" : "Save preferences"}
          </button>
        )}
      </footer>
    </section>
  );
}
