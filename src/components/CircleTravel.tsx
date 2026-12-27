import circleBanner from "../assets/world/services/Teleportation-circle.webp";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, RefreshCw, X } from "lucide-react";
import {
  circleFare,
  type CircleBoard,
  type CircleOrder,
  type CirclePlan,
  type CircleVisit,
} from "../../shared/circles";
import { postSheetAction } from "../google-sheets-api";
import { errorMessage } from "../app/errors";
import "./CircleTravel.css";

const price = (amount: number) => amount.toLocaleString("en-US") + " gp";
type Props = CircleVisit & {
  name: string;
  hexId: string;
  back?: () => void;
  close: () => void;
};
export function CircleTravel({
  characterId,
  visit,
  name,
  hexId,
  back,
  close,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [board, update] = useState<CircleBoard>();
  const [busy, lock] = useState(false),
    [error, report] = useState(""),
    [status, say] = useState("");
  const sequence = useRef(0),
    sending = useRef(false);
  const reload = useCallback(async () => {
    const seq = ++sequence.current;
    try {
      const data = await postSheetAction("world.circles", {
        characterId,
        visit,
      });
      if (seq === sequence.current && data.characterId === characterId) {
        update(data);
        report("");
      }
    } catch (e) {
      if (seq === sequence.current) {
        update(undefined);
        report(errorMessage(e));
      }
    }
  }, [characterId, visit]);
  useEffect(() => {
    const panel = dialog.current!;
    panel.showModal();
    void reload();
    return () => {
      sequence.current++;
      panel.close();
    };
  }, [reload]);
  const watching = board && (board.proposal || board.leader !== board.self);
  useEffect(() => {
    if (!watching || busy || error) return;
    const interval = window.setInterval(() => {
      if (!document.hidden && !sending.current) void reload();
    }, 12000);
    return () => window.clearInterval(interval);
  }, [watching, busy, error, reload]);
  async function submit(
    operation: CircleOrder["operation"],
    plan?: CirclePlan,
  ) {
    if (!board || sending.current) return;
    sending.current = true;
    ++sequence.current;
    lock(true);
    report("");
    say("");
    try {
      const result = await postSheetAction("world.circle", {
        characterId,
        visit,
        operation,
        stamp: board.stamp,
        commandId: crypto.randomUUID(),
        ...(plan ? { plan } : {}),
      });
      if (result.characterId !== characterId)
        throw Error("Refresh World to verify the trip.");
      if (result.arrival) {
        close();
        window.dispatchEvent(
          new CustomEvent("pcm-circle-arrived", { detail: result }),
        );
        window.dispatchEvent(
          new CustomEvent("pcm-wallet-changed", { detail: characterId }),
        );
        window.dispatchEvent(new Event("pcm-travel-changed"));
      } else {
        say(
          operation === "propose"
            ? "Shares sent for approval."
            : operation === "approve"
              ? "Share approved. Your purse will be charged at departure."
              : "Trip canceled. No fares were charged.",
        );
        await reload();
      }
    } catch (e) {
      report(errorMessage(e));
    } finally {
      sending.current = false;
      lock(false);
    }
  }
  return createPortal(
    <dialog
      ref={dialog}
      aria-labelledby="circle-title"
      className="circle-travel"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) (back ?? close)();
      }}
    >
      <header>
        {!back && (
          <button type="button" disabled={busy} onClick={close}>
            <ArrowLeft size={16} /> Map
          </button>
        )}
        <div>
          <small>From {name}</small>
          <h2 id="circle-title">Teleportation circle</h2>
        </div>
        <button aria-label="Close circle" disabled={busy} onClick={close}>
          <X size={20} />
        </button>
      </header>
      <img
        style={{ width: "100%", maxHeight: "20dvh", objectFit: "cover" }}
        className="circle-panorama"
        src={circleBanner}
        alt=""
      />
      <div className="circle-content">
        <button
          type="button"
          className="talk-link"
          disabled={busy}
          onClick={() =>
            window.dispatchEvent(
              new CustomEvent("pcm-open-chat", {
                detail: {
                  characterId,
                  at: { hexId, visit, key: "@circle", serviceId: "@circle" },
                },
              }),
            )
          }
        >
          Talk to the circle keeper
        </button>
        {back && (
          <button
            className="return-services"
            type="button"
            disabled={busy}
            onClick={back}
          >
            <ArrowLeft size={17} aria-hidden="true" /> Leave Teleportation
            circle
          </button>
        )}
        {status && <p role="status">{status}</p>}
        {error && (
          <p role="alert">
            {error}{" "}
            <button disabled={busy} onClick={reload}>
              Refresh
            </button>
          </p>
        )}
        {!board && !error && <p role="status">Checking the circle…</p>}
        {board && (
          <fieldset disabled={busy}>
            <Fare
              key={board.stamp}
              board={board}
              refresh={reload}
              send={submit}
            />
          </fieldset>
        )}
      </div>
    </dialog>,
    document.body,
  );
}

function Fare({
  board,
  send,
  refresh,
}: {
  board: CircleBoard;
  send: (
    operation: CircleOrder["operation"],
    plan?: CirclePlan,
  ) => Promise<void>;
  refresh: () => Promise<void>;
}) {
  const { proposal, leader, self, riders, destinations, availableGp } = board;
  const leading = leader === self,
    group = riders.length > 1;
  const [target, choose] = useState("");
  const [pay, assign] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      riders
        .filter((m) => m.here && m.token !== leader)
        .map((m) => [m.token, "0"]),
    ),
  );
  const [review, confirm] = useState(false);
  const chosen = riders.filter(
    (m) => m.token !== leader && pay[m.token] !== undefined,
  );
  const count =
    proposal?.shares.length ??
    (leading ? chosen.length + 1 : riders.filter((m) => m.here).length);
  const fare = circleFare(count);
  const remaining = fare - chosen.reduce((v, m) => v + Number(pay[m.token]), 0);
  const split = () => {
    const due = String(Math.floor(fare / count));
    assign(Object.fromEntries(chosen.map((m) => [m.token, due])));
  };
  const plan = proposal ?? {
    destination: target,
    shares: [
      { token: leader, gp: remaining },
      ...chosen.map((m) => ({ token: m.token, gp: Number(pay[m.token]) })),
    ],
  };
  const destination = destinations.find((s) => s.siteId === plan.destination);
  const mine = plan.shares.find((s) => s.token === self);
  const enough = !mine || mine.gp <= availableGp;
  const waiting = plan.shares.filter(
    (s) =>
      s.token !== leader && s.gp > 0 && !proposal?.approved.includes(s.token),
  );
  const valid =
    destination &&
    remaining >= 0 &&
    chosen.every(
      (m) =>
        pay[m.token] !== "" &&
        Number.isSafeInteger(Number(pay[m.token])) &&
        Number(pay[m.token]) >= 0,
    );
  const label = (token: string) => riders.find((m) => m.token === token)?.name;
  const editing = leading && !review && !proposal;
  const terms = (
    <p className="circle-note">
      Only PCs and carried gear travel. Mounts, wagons and their cargo stay
      here. Assigned squads are released. No travel days or rations are used.
    </p>
  );
  return (
    <>
      <div className="circle-fare">
        <div>
          <strong aria-live="polite">{price(fare)} total</strong>
          <small>
            {count} {count === 1 ? "traveler" : "travelers"} · Instant
          </small>
        </div>
        <div>
          <strong>{price(availableGp)}</strong>
          <small>Your purse · whole gp</small>
        </div>
      </div>
      <p className="circle-rates">
        1–6 PCs · 1,000 gp &nbsp; / &nbsp; 7–12 PCs · 2,000 gp
      </p>
      {editing ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (valid && enough) confirm(true);
          }}
        >
          <label>
            Destination
            <select
              value={target}
              onChange={(e) => choose(e.target.value)}
              required
            >
              <option value="">Choose a settlement</option>
              {destinations.map((s) => (
                <option key={s.siteId} value={s.siteId}>
                  {s.name} · {s.code}
                </option>
              ))}
            </select>
          </label>
          {group && (
            <>
              <div className="circle-title">
                <h3>Travelers</h3>
                <button type="button" disabled={!chosen.length} onClick={split}>
                  Split evenly
                </button>
              </div>
              <p>
                Choose companions here and set their shares. You cover the
                remainder.
              </p>
              {riders
                .filter((m) => m.token !== leader)
                .map((m) => {
                  const enabled = pay[m.token] !== undefined;
                  return (
                    <div className="circle-person" key={m.token}>
                      <label>
                        <input
                          type="checkbox"
                          checked={enabled}
                          disabled={!m.here}
                          onChange={(e) => {
                            const next = { ...pay };
                            if (enabled) delete next[m.token];
                            else next[m.token] = "0";
                            assign(next);
                          }}
                        />
                        {m.name}
                      </label>
                      {!m.here ? (
                        <small>Away</small>
                      ) : enabled ? (
                        <label>
                          <input
                            type="number"
                            inputMode="numeric"
                            min={0}
                            max={fare}
                            step="1"
                            required
                            aria-label={m.name + " share in gp"}
                            value={pay[m.token]}
                            onChange={(e) =>
                              assign({ ...pay, [m.token]: e.target.value })
                            }
                          />{" "}
                          gp
                        </label>
                      ) : (
                        <small>Stays here</small>
                      )}
                    </div>
                  );
                })}
              <div className="circle-person">
                <strong>Your share</strong>
                <strong>
                  {remaining < 0
                    ? "Over by " + price(-remaining)
                    : price(remaining)}
                </strong>
              </div>
            </>
          )}
          {!enough && (
            <p role="alert">
              Your available purse is short by {price(remaining - availableGp)}.
            </p>
          )}
          {terms}
          <button
            className="circle-main"
            disabled={!valid || !enough}
            type="submit"
          >
            Review trip
          </button>
        </form>
      ) : proposal || leading ? (
        <div>
          <div className="circle-title">
            <h3>
              {destination?.name} · {destination?.code}
            </h3>
            {proposal && (
              <button onClick={refresh}>
                <RefreshCw size={16} /> Refresh
              </button>
            )}
          </div>
          {plan.shares.map((s) => (
            <div className="circle-person" key={s.token}>
              <div>
                <strong>
                  {label(s.token)}
                  {s.token === self ? " (you)" : ""}
                </strong>
                {s.token !== leader && s.gp > 0 && (
                  <small>
                    {proposal?.approved.includes(s.token)
                      ? "Approved"
                      : proposal
                        ? "Awaiting approval"
                        : "Approval needed"}
                  </small>
                )}
              </div>
              <strong>{price(s.gp)}</strong>
            </div>
          ))}
          {terms}
          {mine && !enough && (
            <p role="alert">
              Your purse is short by {price(mine.gp - availableGp)}.
            </p>
          )}
          {leading ? (
            <>
              {waiting.length > 0 ? (
                proposal ? (
                  <p role="status">
                    Waiting for {waiting.map((s) => label(s.token)).join(", ")}.
                    No one has been charged.
                  </p>
                ) : (
                  <button
                    className="circle-main"
                    onClick={() => send("propose", plan)}
                  >
                    Request approval
                  </button>
                )
              ) : (
                <button
                  className="circle-main"
                  disabled={!enough}
                  onClick={() => send("depart", proposal ? undefined : plan)}
                >
                  Teleport now · pay {price(mine!.gp)}
                </button>
              )}
              <button
                className="circle-secondary"
                onClick={() => (proposal ? send("cancel") : confirm(false))}
              >
                {proposal ? "Cancel trip" : "Edit trip"}
              </button>
            </>
          ) : mine && mine.gp > 0 ? (
            <>
              {proposal?.approved.includes(self) ? (
                <p>
                  Your share is approved. The leader can depart when everyone is
                  ready.
                </p>
              ) : (
                <button
                  disabled={!enough}
                  className="circle-main"
                  onClick={() => send("approve")}
                >
                  Approve {price(mine.gp)} at departure
                </button>
              )}
              <button
                className="circle-secondary"
                onClick={() => send("decline")}
              >
                {proposal?.approved.includes(self)
                  ? "Withdraw approval"
                  : "Decline"}
              </button>
            </>
          ) : (
            <p>
              {mine
                ? "Your trip is covered. The leader can depart when everyone is ready."
                : "You’re staying here."}
            </p>
          )}
        </div>
      ) : (
        <>
          <p>
            {label(leader)} leads your party. When they request a share, you can
            review and approve it here.
          </p>
          <button onClick={refresh}>Check for a request</button>
        </>
      )}
    </>
  );
}
