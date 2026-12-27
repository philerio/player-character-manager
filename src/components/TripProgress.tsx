import { useState } from "react";
import { TravelParty } from "./TravelParty";
import { partyFigure, PartySprite } from "./PartySprite";
import { rateLabel } from "../../shared/hospitality";
import type { PresenceModel } from "./WorldPresence";

const when = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

export function TripProgress({
  model: m,
  destinationName,
  onward,
}: {
  model: PresenceModel;
  destinationName?: string;
  onward?: () => void;
}) {
  const [stopping, confirm] = useState<string>();
  const record = m.record,
    walk = record?.walk;
  if (!walk || !record) return null;
  const paused = walk.state === "paused",
    done = walk.state === "arrived";
  const waiting = !done && !paused && walk.started > walk.asOf;
  const processing =
    !done && walk.arrival !== undefined && walk.arrival <= walk.asOf;
  const remaining = walk.remaining;
  const end = remaining && remaining.target.hexId.split("/").at(-1);
  const trip = walk.voyage ? "Voyage" : walk.transport ? "Trip" : "Walk";
  const point = walk.position;
  const party = (record.party?.size ?? 0) > 1;
  const canEnd =
    !done &&
    !walk.voyage &&
    !processing &&
    (!record.party?.size || record.party.leading) &&
    !!point;
  const destination = m.at?.name || m.at?.id;
  const figure = partyFigure(m.pc?.class, record.travelMode);
  return (
    <div className="walk-progress">
      {!done && (
        <div className="walk-heading">
          {figure && <PartySprite figure={figure} size={40} />}
          <div>
            <strong>{m.pc?.name}</strong>
            <small>
              {paused
                ? "Paused"
                : walk.voyage
                  ? "Sailing"
                  : waiting
                    ? "Waiting"
                    : walk.transport
                      ? "Travelling"
                      : "Walking"}
              {point ? " · Now in " + point : ""}
            </small>
          </div>
        </div>
      )}
      {!done && (
        <h2>
          {destinationName || destination}
          {destinationName && m.at?.id ? " · " + m.at.id : ""}
          {m.place?.cellKey ? " · " + m.place.cellKey : ""}
        </h2>
      )}
      <strong className={!done && !processing ? "journey-status" : undefined}>
        {done
          ? remaining
            ? "Stop reached"
            : trip + " complete"
          : paused
            ? trip + " paused"
            : processing
              ? "Recording arrival…"
              : waiting
                ? walk.voyage
                  ? "Waiting to sail"
                  : "Waiting for marching hours"
                : trip + " in progress"}
      </strong>
      {walk.encounter && (
        <button
          type="button"
          className="atlas-open"
          onClick={() =>
            window.dispatchEvent(
              new CustomEvent("pcm-open-chat", {
                detail: {
                  characterId: record.characterId,
                  thread: walk.encounter,
                  encounter: true,
                },
              }),
            )
          }
        >
          Open encounter
        </button>
      )}
      {walk.voyage && (
        <p>
          {walk.voyage.name} · {walk.voyage.vessel} · {walk.voyage.propulsion}
          <br />
          {walk.voyage.weather} · {number.format(walk.voyage.speed)} mi/day
        </p>
      )}
      <progress
        max={walk.miles}
        value={walk.covered}
        aria-label="Travel distance"
      />
      <span>
        {number.format(walk.covered)} of {walk.miles} mi
        {walk.miles > 0 && (
          <b className="miles-percent">
            {Math.floor((100 * walk.covered) / walk.miles)}%
          </b>
        )}
      </span>
      {!done && (walk.next || destination) && (
        <p className="trip-fact">
          <span>
            {!walk.next
              ? "Next stop"
              : point?.includes(".")
                ? "Next subhex"
                : "Next hex"}
          </span>
          <b>
            {walk.next ??
              (m.place?.cellKey ? "Subhex " + m.place.cellKey : destination)}
          </b>
        </p>
      )}
      {waiting && <p>Travel from {when.format(walk.started)} ET</p>}
      {walk.arrival !== undefined && (
        <p className="trip-fact">
          <span>{done ? "Arrived" : "Arrival"}</span>{" "}
          <b>{when.format(walk.arrival)} ET</b>
        </p>
      )}
      {remaining && (
        <p>
          {done ? "Continue when ready" : "Waiting stop"} · Onward to {end}
          {remaining.target.cellKey ? " / " + remaining.target.cellKey : ""}
        </p>
      )}
      {!done &&
        !walk.voyage &&
        !!record.party?.size &&
        !record.party.leading && (
          <p>
            {record.party.leader} leads this {trip.toLowerCase()}. Leave the
            party to finish this leg independently.
          </p>
        )}
      {!done && party && <TravelParty model={m} />}
      {canEnd &&
        (stopping === point ? (
          <div className="end-question">
            <strong>End journey in {point}?</strong>
            <p>
              {party ? "Your party" : m.pc?.name} will stay here. The remaining
              route will be cleared.
            </p>
            <button
              className="atlas-open"
              disabled={m.saving}
              onClick={() =>
                void m.save({
                  operation: "end",
                  expectedStop: point,
                  revision: walk.revision,
                  expectedVersion: record.version,
                  characterId: record.characterId,
                })
              }
            >
              End journey
            </button>
            <button
              className="continue-trip"
              disabled={m.saving}
              onClick={() => confirm(undefined)}
            >
              Keep travelling
            </button>
          </div>
        ) : (
          <button
            className="atlas-open"
            disabled={m.saving}
            onClick={() => confirm(point)}
          >
            End journey
          </button>
        ))}
      {m.error && !done && <p role="alert">{m.error}</p>}
      {done && onward && (
        <button className="atlas-open" onClick={onward}>
          Continue route
        </button>
      )}
      {done && remaining && !onward && !record.blockers.length && (
        <p>
          {remaining.target.hexId === record.current?.hexId
            ? "Open the local map"
            : "Open Damocles"}{" "}
          to continue.
        </p>
      )}
      <details>
        <summary>
          {walk.voyage ? (
            "Passage details"
          ) : (
            <>
              Route · {walk.nights} {walk.nights === 1 ? "night" : "nights"}
            </>
          )}
        </summary>
        <p>{walk.path.join(" → ")}</p>
        {walk.voyage && (
          <p>
            {walk.voyage.scheduled ? "Scheduled passage" : "Private vessel"} ·{" "}
            {walk.voyage.channel} · {walk.voyage.aboard} in group
            <br />
            {walk.voyage.fareSp
              ? "Party paid " +
                walk.voyage.fareSp +
                " sp for " +
                walk.voyage.billedDays +
                (walk.voyage.billedDays === 1
                  ? " sailing day"
                  : " sailing days") +
                " · Meals included."
              : "No coins or provisions deducted."}
          </p>
        )}
        {walk.nights > walk.lodging.length && (
          <p>Most recent {walk.lodging.length} nights</p>
        )}
        {walk.lodging.map((s) => (
          <p key={s.night}>
            {when.format(s.night)} ET · {s.location} ·{" "}
            {s.meal === "inn"
              ? "Inn · " + rateLabel(s.cost ?? 0)
              : s.meal === "standard"
                ? "Camp · standard ration"
                : s.meal === "iron"
                  ? "Camp · iron ration"
                  : s.meal === "pending"
                    ? "Meal needed"
                    : s.meal === "shared"
                      ? "Party covered supper"
                      : s.meal === "missed"
                        ? "Missed meal · rest required"
                        : s.lodging === "inn"
                          ? "Inn"
                          : "Camp"}
            {s.feed && (
              <>
                <br />
                Mount ·{" "}
                {s.feed === "inn"
                  ? "Stable and feed " + rateLabel(s.feedCost ?? 0)
                  : (
                      {
                        gear: "Carried grain",
                        pack: "Grain from packs",
                        wagon: "Wagon grain",
                        shared: "Party supplied feed",
                        pending: "Feed needed",
                        missed: "Unfed · rest required",
                      } as const
                    )[s.feed]}
              </>
            )}
          </p>
        ))}
        {walk.nights > 0 && !walk.lodging.some((s) => s.meal || s.feed) && (
          <small>No coins or provisions deducted.</small>
        )}
      </details>
    </div>
  );
}
