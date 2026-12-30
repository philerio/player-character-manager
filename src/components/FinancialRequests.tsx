import { useEffect, useState } from "react";
import { type ObligationList, denominations } from "../../shared/obligations";
import { campaignDate } from "../app/campaignClock";
import type { CoinBalances } from "../../shared/coins";
import { postSheetAction } from "../google-sheets-api";
import { captureSession } from "../app/services/campaign";
import { History } from "./ObligationDetails";
import { errorMessage } from "../app/errors";

const coins = (balance: CoinBalances) =>
  denominations
    .filter((c) => balance[c])
    .map((c) => balance[c].toLocaleString() + " " + c)
    .join(" · ") || "0 gp";

export function FinancialRequests({
  characterId,
  name,
}: {
  characterId: string;
  name: string;
}) {
  const [closed, archive] = useState(false);
  const [page, go] = useState(0);
  const [list, show] = useState<ObligationList>();
  const [error, fail] = useState("");
  const [attempt, reload] = useState(0);
  useEffect(() => {
    let live = true;
    const session = captureSession();
    show(undefined);
    fail("");
    void postSheetAction("finance.obligations", {
      characterId,
      page,
      closed,
    }).then(
      (data) => {
        if (live && session.current()) show(data);
      },
      (err) => {
        if (live && session.current())
          fail(errorMessage(err, "Unable to load requests."));
      },
    );
    return () => {
      live = false;
    };
  }, [characterId, closed, page, attempt]);
  return (
    <section
      className="dm-bills"
      aria-label={"Requests and obligations for " + name}
    >
      <div className="dm-wallet-actions">
        <strong>
          {closed ? "Closed requests" : "Open requests and obligations"}
        </strong>
        <button
          type="button"
          className="secondary-action"
          onClick={() => {
            go(0);
            archive(!closed);
          }}
        >
          {closed ? "Show open" : "Show closed"}
        </button>
      </div>
      {error ? (
        <p role="alert">
          {error}{" "}
          <button type="button" onClick={() => reload((n) => n + 1)}>
            Retry
          </button>
        </p>
      ) : !list ? (
        <p role="status">Checking requests…</p>
      ) : (
        <>
          {!list.items.length && (
            <p>No {closed ? "closed" : "open"} requests on this page.</p>
          )}
          {list.items.map((o) => {
            const pending = o.status === "pending";
            const overdue = !closed && o.dueDate && o.dueDate < campaignDate();
            const direction = o.removed
              ? "Payment leaves play"
              : o.owed
                ? "Payable to " + o.party
                : "Receivable from " + o.party;
            const status = pending
              ? (o.owed ? name : o.party) + " to decide"
              : o.status === "open"
                ? (o.owed ? name : o.party) + " to pay"
                : o.status;
            return (
              <section key={o.id + "-" + o.revision} className="dm-bill">
                <strong>{o.description}</strong>
                <p>
                  {o.training ? "Training · " : o.ruling ? "Ruling · " : ""}
                  {direction}
                </p>
                <p>
                  Requested {coins(o.requested)}
                  {!closed && !pending && (
                    <b> · Remaining {coins(o.remaining)}</b>
                  )}
                </p>
                <p>
                  {status}
                  {!closed && o.dueDate && (
                    <span className={overdue ? "form-error" : ""}>
                      {" "}
                      · {overdue ? "Overdue since " : "Due "}
                      {o.dueDate}
                    </span>
                  )}
                  {o.scheduledFor && " · Scheduled " + o.scheduledFor}
                </p>
                <History
                  id={o.id}
                  requests={{
                    history: (obligationId, page) =>
                      postSheetAction("finance.obligations", {
                        characterId,
                        obligationId,
                        page,
                      }),
                  }}
                />
              </section>
            );
          })}
        </>
      )}
      <div className="dm-wallet-actions">
        {page > 0 && (
          <button type="button" onClick={() => go(page - 1)}>
            Newer requests
          </button>
        )}
        {list?.more && (
          <button type="button" onClick={() => go(page + 1)}>
            Older requests
          </button>
        )}
      </div>
    </section>
  );
}
