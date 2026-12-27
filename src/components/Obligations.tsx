import { useEffect, useState } from "react";
import type { ObligationList } from "../../shared/obligations";
import type { ObligationProps as Props } from "./ObligationDetails";
import { deferredViews } from "./deferredViews";

const details = deferredViews(
  "payment details",
  () => import("./ObligationDetails"),
);
const NewRequest = details.view((m) => m.NewRequest);
const ObligationItem = details.view((m) => m.ObligationItem);

export function Obligations(props: Props) {
  const { requests, payments, busy, error } = props;
  const [expanded, expand] = useState(false),
    [creating, create] = useState(false),
    [closed, archive] = useState(false);
  const [page, go] = useState(0),
    [retry, refresh] = useState(0);
  const [data, set] = useState<ObligationList>(),
    [failure, fail] = useState("");
  useEffect(() => {
    if (!expanded) return;
    details.preload();
    let current = true;
    fail("");
    requests
      .list(page, closed)
      .then((result) => {
        if (!current) return;
        if (page && !result.items.length) go(page - 1);
        else set(result);
      })
      .catch(() => {
        if (current)
          fail("Could not load payment requests. Refresh and try again.");
      });
    return () => {
      current = false;
    };
  }, [expanded, closed, page, retry, payments.purse]);
  function navigate(next: number) {
    set(undefined);
    go(next);
  }
  return (
    <details
      className="ornamental-card treasury transfer-panel obligations"
      onToggle={(e) => expand(e.currentTarget.open)}
    >
      <summary>
        Payment requests &amp; obligations
        {requests.count ? " · " + requests.count + " active" : ""}
      </summary>
      {expanded && (
        <>
          <div className="request-actions">
            <button disabled={busy} onClick={() => create(!creating)}>
              {creating ? "Close request" : "New request"}
            </button>
            <button
              onClick={() => {
                archive(!closed);
                navigate(0);
              }}
            >
              {closed ? "Show active" : "Show closed"}
            </button>
            <button onClick={() => refresh((n) => n + 1)}>
              Refresh requests
            </button>
          </div>
          {creating && (
            <NewRequest
              {...props}
              done={() => {
                create(false);
                archive(false);
                go(0);
                refresh((n) => n + 1);
              }}
            />
          )}
          {(failure || error) && (
            <p role="alert" className="form-error">
              {failure || error}
            </p>
          )}
          {data ? (
            <>
              {!data.items.length && (
                <p>No {closed ? "closed" : "active"} requests.</p>
              )}
              {data.items.map((o) => (
                <ObligationItem
                  {...props}
                  item={o}
                  canSchedule={data.canSchedule}
                  key={o.id + ":" + o.revision}
                />
              ))}
              <div className="request-actions">
                {!!page && (
                  <button onClick={() => navigate(page - 1)}>Newer</button>
                )}
                {data.more && (
                  <button onClick={() => navigate(page + 1)}>Older</button>
                )}
              </div>
            </>
          ) : (
            !failure && <p>Loading requests...</p>
          )}
        </>
      )}
    </details>
  );
}
