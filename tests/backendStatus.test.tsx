import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BackendStatus } from "../src/components/BackendStatus";
import { loadBackendStatus } from "../src/google-sheets-api";
import { validateResponse } from "../src/app/validation";
import type { BackendStatus as Status } from "../shared/backendStatus";
import { schedulerHealth, type Diagnostics } from "../shared/backendStatus";
import { statusReport } from "../src/app/statusReport";
import { AppError } from "../src/app/errors";
vi.mock("../src/app/runtime", () => ({ apiBackend: "d1", isDemoMode: false }));
vi.mock("../src/google-sheets-api", () => ({ loadBackendStatus: vi.fn() }));
const now = "2026-10-19T14:00:00.000Z";
const diagnostics: Diagnostics = {
  jobs: {
    invalidHeartbeat: false,
    retrying: 0,
    conflicts: 0,
    scoutingDue: 0,
    ordersDue: 0,
    projectsDue: 0,
    populationDue: 0,
    invalidDeadlines: 0,
    oldestDueAt: null,
  },
  saves: {
    journal: now,
    retainers: null,
    territories: null,
    receipts: now,
    finance: null,
  },
  recovery: {
    foreignKeys: 0,
    incompleteFiles: 0,
    accountMismatches: 0,
    openGuards: 0,
  },
};
const status: Status = {
  ok: true,
  checkedAt: now,
  schema: {
    ready: true,
    missing: [],
    pendingMigrations: [],
    appliedMigrations: null,
  },
  scheduler: {
    lastStartedAt: now,
    lastFinishedAt: now,
    lastSucceededAt: now,
    outcome: "ok",
    failureCount: 0,
    lastFailureCharacterId: null,
    lastFailureCategory: null,
  },
  notifications: { pending: 2, blocked: 1, failed: 0, oldestPendingAt: now },
  storage: { encodedBytes: 16 * 1048576, limitBytes: 128 * 1048576, files: 3 },
  activeCharacters: 2,
};
afterEach(() => vi.resetAllMocks());
function open() {
  const details = screen
    .getByText(/^Backend status( and device saves)?$/)
    .closest("details")!;
  details.open = true;
  fireEvent(details, new Event("toggle"));
}
it("loads only when opened and shows loading before any results", async () => {
  let resolve!: (s: Status) => void;
  vi.mocked(loadBackendStatus).mockReturnValue(
    new Promise((r) => {
      resolve = r;
    }),
  );
  render(<BackendStatus />);
  expect(loadBackendStatus).not.toHaveBeenCalled();
  open();
  expect((await screen.findByRole("status")).textContent).toContain(
    "Checking campaign services",
  );
  expect(screen.queryByText("Schema checks passed.")).toBeNull();
  await act(async () => resolve(status));
  expect(
    await screen.findByText("Schema checks passed.", { exact: false }),
  ).toBeTruthy();
  expect(
    screen
      .getByRole("progressbar", { name: "Upload storage used" })
      .getAttribute("value"),
  ).toBe(String(16 * 1048576));
});
it("preserves the previous check and displays a refresh error explicitly", async () => {
  vi.mocked(loadBackendStatus)
    .mockResolvedValueOnce(status)
    .mockRejectedValueOnce(new Error("Could not reach the campaign."));
  render(<BackendStatus />);
  open();
  await screen.findByText("Last run completed.", { exact: false });
  await waitFor(() =>
    expect(
      (
        screen.getByRole("button", {
          name: "Refresh backend status",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Refresh backend status" }),
  );
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Showing the previous check below",
  );
  expect(
    screen.getByText("Last run completed.", { exact: false }),
  ).toBeTruthy();
});
it("flags an unfinished old run and rejects malformed status payloads", async () => {
  vi.mocked(loadBackendStatus).mockResolvedValue({
    ...status,
    scheduler: {
      ...status.scheduler!,
      lastStartedAt: "2026-10-19T13:00:00Z",
      outcome: "running",
    },
  });
  render(<BackendStatus />);
  open();
  expect(await screen.findByText(/Last run did not finish/)).toBeTruthy();
  expect(() =>
    validateResponse("backend.status", {
      ...status,
      storage: { ...status.storage, encodedBytes: "not loaded" },
    }),
  ).toThrow();
  expect(() =>
    validateResponse("backend.status", { ...status, scheduler: null }),
  ).toThrow();
});

it("03.8 distinguishes missing, late and overdue jobs from stored failures using server time", () => {
  expect(
    schedulerHealth({
      ...status,
      scheduler: { ...status.scheduler!, outcome: null },
    }),
  ).toBe("unseen");
  expect(
    schedulerHealth({ ...status, checkedAt: "2026-10-19T14:00:31Z" }),
  ).toBe("late");
  const jobs = (patch: Partial<Diagnostics["jobs"]>) => ({
    ...status,
    diagnostics: { ...diagnostics, jobs: { ...diagnostics.jobs, ...patch } },
  });
  expect(
    schedulerHealth(
      jobs({ oldestDueAt: "2026-10-19T13:58:00Z", ordersDue: 2 }),
    ),
  ).toBe("overdue");
  expect(schedulerHealth(jobs({ retrying: 1 }))).toBe("failed");
  expect(schedulerHealth(jobs({ invalidHeartbeat: true }))).toBe("invalid");
  expect(() =>
    validateResponse("backend.status", jobs({ retrying: -1 })),
  ).toThrow();
  expect(() =>
    validateResponse("backend.status", jobs({ oldestDueAt: "broken" })),
  ).toThrow();
  expect(() =>
    validateResponse("backend.status", {
      ...status,
      schema: { ...status.schema, changed: ["posting_origin_insert"] },
    }),
  ).toThrow();
});
it("03.8 shows local job cadence and backup warnings, and exports only anonymous counts", async () => {
  const sample = {
    ...status,
    diagnostics: {
      ...diagnostics,
      recovery: { ...diagnostics.recovery, accountMismatches: 1 },
      jobs: { ...diagnostics.jobs, retrying: 1, privateMemo: "hidden-note" },
    },
    scheduler: {
      ...status.scheduler!,
      lastFailureCharacterId: "secret-identity",
      runId: "private-key",
    },
    schema: { ...status.schema, requiredObjects: 95, migrationCount: 23 },
  };
  vi.mocked(loadBackendStatus).mockResolvedValue(sample);
  render(<BackendStatus />);
  open();
  await screen.findByText(/95 definitions across 23 migrations/);
  expect(screen.getByText(/about every 10 seconds/)).toBeTruthy();
  expect(screen.getByText(/Investigate these warnings/)).toBeTruthy();
  expect(screen.getByText(/External delivery is disabled/)).toBeTruthy();
  expect(document.body.textContent).not.toContain("secret-identity");
  const report = statusReport(sample);
  expect(report.checks?.accountMismatches).toBe(1);
  expect(JSON.stringify(report)).not.toMatch(
    /hidden-note|secret-identity|private-key|characterId|lastFailure|receipt|runId/,
  );
});
it("03.8 clears the last status and recovery controls if refreshed DM access is denied", async () => {
  vi.mocked(loadBackendStatus)
    .mockResolvedValueOnce({ ...status, diagnostics })
    .mockRejectedValueOnce(new AppError("permission", "private-error"));
  render(
    <BackendStatus>
      <button>Local recovery</button>
    </BackendStatus>,
  );
  expect(screen.getByText("Backend status and device saves")).toBeTruthy();
  open();
  await screen.findByText("Local recovery");
  fireEvent.click(screen.getByText("Refresh backend status"));
  await screen.findByText(/DM access could not be verified/);
  expect(screen.queryByText("Local recovery")).toBeNull();
  expect(screen.queryByText("Download summary")).toBeNull();
  expect(document.body.textContent).not.toMatch(
    /private-error|Schema checks passed/,
  );
});
