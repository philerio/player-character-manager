import { memo } from "react";
import { catalog, statusLabel, type MapWork } from "../../shared/land";
import { grid, localSize } from "../app/localGrid";
import type { WorkIndex, ParcelWork } from "../app/mapWork";
import "./MapWork.css";

function Tool({ job }: { job: MapWork }) {
  if (job.status === "paused")
    return <path fill="#ffebbc" d="M-8 -9h6v18h-6zm10 0h6v18H2z" />;
  if (job.status === "review")
    return (
      <path fill="none" stroke="#c2ffc8" strokeWidth="5" d="M-10 0l7 7L10 -7" />
    );
  if (job.status === "requested")
    return (
      <g fill="#ffe1ac">
        <path d="M-9 -10H9v4H7v2L3 0l4 4v2h2v4H-9V6h2V4l4-4-4-4v-2h-2z" />
        <path fill="#654839" d="M-5 -6H5L0 -1zm0 12h10L0 1z" />
      </g>
    );
  if (["pasture", "orchard", "field"].includes(job.kind))
    return (
      <g className="work-grain">
        <path
          fill="#98ce65"
          d="M-1 11V0h2v11zM-1 9L-10 5V0l9 5zM1 9l9-4V0L1 5z"
        />
        <path
          fill="#ffda66"
          d="M-1 3l-6-4v-5l6 4zm2 0l6-4v-5L1-2zM-3-7l3-5 3 5-3 5z"
        />
      </g>
    );
  const wood = ["clear", "scrub", "timber"].includes(job.kind);
  const mining = job.kind === "prospect" || job.kind === "mine";
  return (
    <g className="work-swing">
      <path d="M-11 8L4-7l3 3-15 15z" fill="#f3a143" />
      <path d="M-10 8L3-5" stroke="#ffe09f" strokeWidth="1.8" />
      <path
        fill="#ffefd0"
        d={
          mining
            ? "M-7-10h6l6 2 5 5 2 7-1 5-4-7-9-9z"
            : wood
              ? "M-4-7l5-5 4 4v2l7 2v5l-5 5-4-8H1z"
              : "M-5-7l5-5 11 11-5 5zM-9-3l3-6 5-2-4 6z"
        }
      />
      <path
        d={
          mining
            ? "M-4-9L6-3l5 10-4-5-8-8z"
            : wood
              ? "M6 3l4-5 2-2v5L7 6z"
              : "M4 2l5-5 2 2-5 5z"
        }
        fill="#96babd"
      />
    </g>
  );
}

const tone = {
  active: "#ffbf41",
  paused: "#d6c3a4",
  review: "#84e8a9",
  requested: "#9fcafa",
  done: "",
  cancelled: "",
  denied: "",
};

// A single symbol per working parcel. The ring is drawn from the saved
// percentage, with no elapsed-time animation or extrapolation.
export const WorkOverlay = memo(function WorkOverlay({
  work,
  active,
}: {
  work: WorkIndex;
  active: string;
}) {
  if (!work.size) return null;
  return (
    <svg
      className="map-work"
      aria-hidden="true"
      viewBox={`0 0 ${localSize.width} ${localSize.height}`}
    >
      {grid.map((c) => {
        const info = work.get(c.key);
        if (!info) return null;
        const job = info.jobs[0],
          count = info.jobs.length;
        return (
          <g key={c.key} transform={`translate(${c.x} ${c.y})`}>
            {info.cleared > 0 && (
              <g
                data-cleared={info.cleared}
                transform="translate(-27 14)"
                stroke="#392110"
                strokeWidth="1.8"
              >
                <ellipse cy="6" rx="15" ry="5" fill="#25190e" opacity=".65" />
                {[
                  [0, 0],
                  [-8, -1],
                  [-4, -8],
                ].map(([x, y]) => (
                  <g key={x} transform={`translate(${x} ${y})`}>
                    <path fill="#9e5521" d="M-1 0L10-5q6-1 6 7L2 8z" />
                    <path stroke="#e0a854" d="M0 2l12-5" />
                    <circle cy="4" r="4.3" fill="#ffd58b" />
                  </g>
                ))}
              </g>
            )}
            {job && (
              <g
                transform="translate(-22 -21)"
                data-work={c.key}
                data-status={job.status}
                data-progress={job.progress}
                data-projects={count}
                className={
                  c.key === active && job.status === "active"
                    ? "work-selected"
                    : undefined
                }
              >
                <circle
                  r="19"
                  fill="#261710"
                  stroke="#25150e"
                  strokeWidth="2"
                />
                <circle
                  r="17.5"
                  fill={job.status === "review" ? "#163f2c" : "#3c2417"}
                  stroke="#ae9674"
                  strokeWidth="2"
                />
                {job.progress > 0 && (
                  <circle
                    r="17"
                    transform="rotate(-90)"
                    pathLength="100"
                    strokeDasharray={job.progress + " 100"}
                    fill="none"
                    stroke={tone[job.status]}
                    strokeWidth="4"
                  />
                )}
                <Tool job={job} />
                {count > 1 && (
                  <g transform="translate(16 8)">
                    <circle
                      r="10"
                      fill="#ffedbb"
                      stroke="#311c10"
                      strokeWidth="2"
                    />
                    <text
                      y="5"
                      textAnchor="middle"
                      fontWeight="bold"
                      fontSize="15"
                      fill="#331d0a"
                    >
                      {count > 9 ? "9+" : count}
                    </text>
                  </g>
                )}
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
});

export function WorkDetails({ parcel }: { parcel?: ParcelWork }) {
  if (!parcel) return null;
  return (
    <div className="work-details">
      {parcel.cleared > 0 && <p>{parcel.cleared}% of this subhex cleared</p>}
      {parcel.jobs.map((job, i) => (
        <div key={i}>
          <strong>
            {job.kind === "custom" ? "Custom project" : catalog[job.kind]}
          </strong>
          <span>
            {statusLabel[job.status]}
            {job.status !== "requested" && " · " + job.progress + "%"}
          </span>
        </div>
      ))}
    </div>
  );
}
