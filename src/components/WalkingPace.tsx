import { useEffect, useState } from "react";
import type { PaceReport } from "../../shared/travelRates";
import { postSheetAction } from "../google-sheets-api";

type Props = {
  characterId: string;
  version: number;
  hexId?: string;
  available: boolean;
};
const miles = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });
const clock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

function Estimate({
  pace,
  available,
}: {
  pace: PaceReport;
  available: boolean;
}) {
  const { daily, origin, selected, terrain, directMiles, step } = pace;
  return (
    <>
      {daily && (
        <>
          <p>
            {pace.movement === "3–4″" ? "3–4″ (using 3″)" : pace.movement}{" "}
            movement · Miles per day
          </p>
          <dl>
            {["Normal", "Rugged", "Very rugged"].map((grade, i) => (
              <div key={grade}>
                <dt>{grade}</dt>
                <dd>{miles.format(daily[i])}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {pace.issue && <p>{pace.issue}</p>}
      {origin && selected && directMiles !== undefined && directMiles > 0 ? (
        <>
          <strong>
            {origin} → {selected} · {directMiles} mi{!step && " minimum"}
          </strong>
          <p>
            {step
              ? step.reason
                ? terrain
                : step.via
              : terrain + " · Actual route may be longer or blocked."}
          </p>
          {step?.reason && <p>{step.reason}</p>}
          {step?.days !== undefined && (
            <p>
              {miles.format(step.days)}{" "}
              {step.days === 1 ? "travel day" : "travel days"}
              {available && step.arrival !== undefined && (
                <>
                  <br />
                  Estimated arrival · {clock.format(step.arrival)} Eastern
                </>
              )}
            </p>
          )}
        </>
      ) : (
        <p>27 mi per regional step · 3 mi per local step</p>
      )}
      <small>8 a.m. to 5 p.m. Eastern · Estimates only</small>
    </>
  );
}

function PaceRead({ characterId, version, hexId, available }: Props) {
  const [pace, setPace] = useState<PaceReport>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let pending = 0;
    async function read() {
      const id = ++pending;
      if (document.hidden) return;
      try {
        const result = await postSheetAction("world.pace", {
          characterId,
          expectedVersion: version,
          hexId,
        });
        if (result.characterId !== characterId || !Number.isFinite(result.asOf))
          throw Error("Invalid pace");
        if (id === pending) {
          setPace(result);
          setFailed(false);
        }
      } catch {
        if (id === pending) setFailed(true);
      }
    }
    void read();
    window.addEventListener("pcm-travel-changed", read);
    document.addEventListener("visibilitychange", read);
    const timer = window.setInterval(read, 60000);
    return () => {
      pending++;
      window.removeEventListener("pcm-travel-changed", read);
      document.removeEventListener("visibilitychange", read);
      window.clearInterval(timer);
    };
  }, [characterId, version, hexId]);
  if (failed)
    return (
      <p role="alert">
        Couldn’t check this pace. Refresh the location and reopen Walking pace.
      </p>
    );
  if (!pace) return <p role="status">Checking movement…</p>;
  return <Estimate pace={pace} available={available} />;
}

export function WalkingPace(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="walking-pace"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>Individual walking pace</summary>
      {open && (
        <PaceRead
          key={JSON.stringify([props.characterId, props.version, props.hexId])}
          {...props}
        />
      )}
    </details>
  );
}
