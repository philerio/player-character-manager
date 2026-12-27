import {
  eventUnits,
  zonedMinute,
  enteredMinute,
  validTiming,
  repeatLabel,
  type EventTiming,
} from "../../shared/eventTiming";
import { campaignZone } from "../../shared/worldClock";
import { useDeadline } from "../app/deadlines";
import { campaignNow } from "../app/campaignClock";
import "./EventTiming.css";

export type TimeFields = {
  zone: string;
  saved?: number;
  time: string;
  unit: "once" | (typeof eventUnits)[number];
  every: string;
  end: string;
};
export function timeFields(event?: EventTiming, suggest = false): TimeFields {
  const zone = event?.zone ?? campaignZone;
  return {
    zone,
    saved: event?.firstMs,
    time: event
      ? zonedMinute(event.firstMs, zone)
      : suggest
        ? zonedMinute(campaignNow() + 3600000, zone)
        : "",
    unit: event?.repeat?.unit ?? "once",
    every: String(event?.repeat?.every ?? 1),
    end: event?.repeat?.end ?? "",
  };
}
export function planTime(f: TimeFields): EventTiming | undefined {
  const firstMs = enteredMinute(f.time, f.zone, f.saved);
  if (!firstMs) return;
  const value: EventTiming = {
    firstMs,
    zone: f.zone,
    ...(f.unit !== "once"
      ? {
          repeat: {
            unit: f.unit,
            every: Number(f.every),
            ...(f.end ? { end: f.end } : {}),
          },
        }
      : {}),
  };
  return validTiming(value) ? value : undefined;
}
export function TimingFields({
  value,
  change,
}: {
  value: TimeFields;
  change: (v: TimeFields) => void;
}) {
  const update = (v: Partial<TimeFields>) => change({ ...value, ...v });
  const deadline = useDeadline();
  const instant = enteredMinute(value.time, value.zone, value.saved);
  return (
    <div className="event-timing">
      <div className="mail-due">
        <label>
          Delivery time ({value.zone === campaignZone ? "Eastern" : value.zone})
          <input
            name="deliveryTime"
            type="datetime-local"
            required
            value={value.time}
            onChange={(e) => update({ time: e.target.value })}
          />
        </label>
        {instant === undefined || instant <= campaignNow() ? (
          <small role="alert">
            Choose a valid future date and time in {value.zone}.
          </small>
        ) : (
          <small>{deadline(instant)}</small>
        )}
      </div>
      <div className="event-period">
        <label>
          Repeat
          <select
            name="repeatUnit"
            value={value.unit}
            onChange={(e) =>
              update({ unit: e.target.value as TimeFields["unit"] })
            }
          >
            <option value="once">One time</option>
            {eventUnits.map((unit, i) => (
              <option key={unit} value={unit}>
                {["Daily", "Weekly", "Monthly", "Yearly"][i]}
              </option>
            ))}
          </select>
        </label>
        {value.unit !== "once" && (
          <>
            <label>
              Every ({value.unit}s)
              <input
                name="repeatEvery"
                type="number"
                min="1"
                step="1"
                value={value.every}
                onChange={(e) => update({ every: e.target.value })}
              />
            </label>
            <label>
              End date (optional)
              <input
                name="repeatEnd"
                type="date"
                min={value.time.slice(0, 10)}
                value={value.end}
                onChange={(e) => update({ end: e.target.value })}
              />
            </label>
          </>
        )}
      </div>
      {value.unit !== "once" && (
        <small>
          Leave the end date blank to repeat until canceled. Missed deliveries
          are sent when service resumes.
        </small>
      )}
    </div>
  );
}
export function DeliveryPreview({
  timing,
  fee,
}: {
  timing: EventTiming;
  fee: boolean;
}) {
  const deadline = useDeadline();
  return (
    <div className="event-preview">
      <strong>{deadline(timing.firstMs)}</strong>
      <p>{repeatLabel(timing)}</p>
      {timing.repeat && (
        <p>
          Every occurrence will be delivered, including any missed during
          downtime.{fee && " Each delivery creates its own payment request."}
        </p>
      )}
      {fee && (
        <p>The player confirms each payment. Scheduling moves no coins.</p>
      )}
    </div>
  );
}
