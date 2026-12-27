import { useRef, useState } from "react";
import type { DecisionInput, ThreadPage } from "../../shared/mail";
import { postSheetAction } from "../google-sheets-api";
import { captureSession } from "../app/services/campaign";
import { AppError, errorMessage } from "../app/errors";

export function PlayerDecision({
  threadId,
  decision,
  mine,
  refresh,
}: {
  threadId: string;
  decision: NonNullable<ThreadPage["decision"]>;
  mine: boolean;
  refresh: () => void;
}) {
  const { choices, outcome, messageId } = decision;
  const [request, choose] = useState<DecisionInput>(),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [closed, done] = useState(false);
  const lock = useRef(false);
  function select(choice: DecisionInput["choice"]) {
    choose({ choice, threadId, messageId, commandId: crypto.randomUUID() });
  }
  async function confirm() {
    if (!request || lock.current) return;
    lock.current = true;
    wait(true);
    fail("");
    const session = captureSession();
    try {
      await postSheetAction("mail.decide", request);
      if (session.current()) {
        done(true);
        if (mine) window.dispatchEvent(new Event("pcm-decisions-changed"));
        refresh();
      }
    } catch (e) {
      if (!session.current()) return;
      if (e instanceof AppError && e.code === "conflict") {
        done(true);
        refresh();
      } else
        fail(
          errorMessage(
            e,
            "Decision unconfirmed. Retry this same answer or refresh the inbox.",
          ),
        );
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  return (
    <section className="mail-decision" aria-label="Player decision">
      {outcome !== undefined ? (
        <strong>
          {outcome === "withdrawn"
            ? "Decision withdrawn"
            : "Decision recorded · " + choices[outcome]}
        </strong>
      ) : closed ? (
        <p role="status">Request closed. Refresh for the outcome.</p>
      ) : request ? (
        <>
          <strong>
            {mine
              ? "Withdraw this request?"
              : "Confirm “" + choices[request.choice as number] + "”?"}
          </strong>
          <p>
            {mine
              ? "The player will be notified."
              : "Your answer will be sent to the DM and cannot be changed."}
          </p>
          <div className="npc-row">
            <button
              type="button"
              disabled={busy}
              onClick={() => void confirm()}
            >
              {busy
                ? "Sending…"
                : mine
                  ? "Confirm withdrawal"
                  : "Confirm decision"}
            </button>
            <button
              type="button"
              disabled={busy || !!error}
              onClick={() => choose(undefined)}
            >
              Back
            </button>
          </div>
          {error && (
            <div role="alert">
              {error} <button onClick={refresh}>Refresh</button>
            </div>
          )}
        </>
      ) : (
        <>
          <strong>
            {mine ? "Awaiting player decision" : "Decision requested"}
          </strong>
          {mine ? (
            <>
              <ol>
                {choices.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ol>
              <button type="button" onClick={() => select("withdraw")}>
                Withdraw request
              </button>
            </>
          ) : (
            <div className="npc-row">
              {choices.map((c, i) => (
                <button type="button" key={c} onClick={() => select(i)}>
                  {c}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
