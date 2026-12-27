import {
  render,
  screen,
  fireEvent,
  act,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, it, expect, vi } from "vitest";
import {
  previewCursor,
  setPreview,
  privateAlert,
} from "../src/components/mailPreview";
import { InboxButton } from "../src/components/InboxButton";
import { Inbox } from "../src/components/Inbox";
import { AppError } from "../src/app/errors";
import type { MailEntry } from "../shared/mail";

const { api, auth } = vi.hoisted(() => ({
  api: vi.fn(),
  auth: { revision: 1 },
}));
vi.mock("../src/google-sheets-api", () => ({
  postSheetAction: api,
  accessChangedEvent: "changed",
  getSessionToken: () => "signed-in",
  getDraftScope: () => "user",
  getAccessRevision: () => auth.revision,
}));
beforeEach(() => {
  api.mockReset();
  auth.revision = 1;
  setPreview("user", null);
});
const roster = ["Alix", "Beren", "Private"].map((name, n) => ({
  name,
  characterId: name.toLowerCase(),
  playerId: n === 2 ? "another" : "user",
  class: "Fighter",
  level: 3,
}));
const row = (id: number): MailEntry => ({
  messageId: id,
  threadId: "road",
  kind: "letter",
  subject: "Letter " + id,
  sentMs: 100 + id,
  identity: { voice: "character", characterId: "beren" },
  sender: { name: "Gwin", title: "Sage" },
  delivery: { read: false, archived: false, version: 1, deliveredMs: 100 + id },
});
function thread(id: number, next?: number) {
  const { identity, sender, kind, threadId, subject, sentMs, delivery } =
    row(id);
  return {
    threadId,
    subject,
    kind,
    identity,
    messages: [
      {
        messageId: id,
        mine: false,
        sender,
        sentMs,
        body: "Only message " + id,
        delivery,
      },
    ],
    next,
  };
}
function button() {
  render(<InboxButton actor="user" characters={roster} onOpen={() => {}} />);
  return screen.getByRole("button", { name: /^Inbox/ });
}
function panel() {
  return render(
    <Inbox
      counts={{ unread: 1, version: 1 }}
      countFailed={false}
      refresh={0}
      refreshAll={() => {}}
      characters={[{ id: "beren", name: "Beren" }]}
    />,
  );
}
it("05.10 previews privately and saves device consent only after the server confirms account preferences", async () => {
  let saved = false;
  api.mockImplementation(async (action: string, input: any) => {
    if (action === "mail.counts")
      return {
        version: 1,
        unread: 1,
        alerts: { cursor: 3, banner: false, eligible: false },
      };
    if (action === "mail.inbox") return { items: [row(4)] };
    if (action === "mail.preferences")
      return { version: 2, banners: false, topics: ["letters"], cursor: 3 };
    if (action === "mail.preferences.save") {
      if (!saved) throw new AppError("conflict", "Changed");
      return { ...input, version: 3, cursor: 3 };
    }
  });
  fireEvent.click(button());
  fireEvent.click(await screen.findByLabelText("Notification preferences"));
  fireEvent.click(await screen.findByText("Preview phone alert"));
  expect(screen.getByText(privateAlert)).toBeTruthy();
  expect(previewCursor("user")).toBeNull();
  fireEvent.click(screen.getByText("Mute all"));
  fireEvent.click(screen.getByLabelText("Training"));
  fireEvent.click(screen.getByLabelText("Preview new alerts on this device"));
  fireEvent.click(screen.getByText("Save preferences"));
  expect(await screen.findByText(/changed on another device/)).toBeTruthy();
  expect(api).toHaveBeenCalledWith("mail.preferences.save", {
    expectedVersion: 2,
    banners: false,
    topics: ["training"],
  });
  expect(previewCursor("user")).toBeNull();
  saved = true;
  fireEvent.click(screen.getByText("Reload preferences"));
  await screen.findByLabelText("Letters and replies");
  fireEvent.click(screen.getByLabelText("Preview new alerts on this device"));
  fireEvent.click(screen.getByText("Save preferences"));
  await screen.findByText("Notification preferences saved.");
  expect(previewCursor("user")).toBe(3);
  expect(previewCursor("another")).toBeNull();
  expect(api.mock.calls.some(([a]) => a === "mail.change")).toBe(false);
});
it("05.10 groups phone previews on return, dismisses them on account change and does not replay", async () => {
  setPreview("user", 1);
  let cursor = 5;
  api.mockImplementation(async (_: string, { afterAlert }) => ({
    version: cursor,
    unread: cursor,
    alerts: { cursor, banner: false, eligible: afterAlert < cursor },
  }));
  button();
  await screen.findByText(privateAlert);
  expect(previewCursor("user")).toBe(5);
  fireEvent.click(screen.getByLabelText("Dismiss alert"));
  const poll = () =>
    act(async () => {
      window.dispatchEvent(new Event("pcm-account-refresh"));
    });
  await poll();
  expect(api).toHaveBeenLastCalledWith("mail.counts", { afterAlert: 5 });
  expect(screen.queryByText(privateAlert)).toBeNull();
  cursor++;
  await poll();
  expect(screen.getByText("Phone preview")).toBeTruthy();
  act(() => {
    auth.revision++;
    window.dispatchEvent(new Event("changed"));
  });
  expect(screen.queryByText(privateAlert)).toBeNull();
});
it("05.10 starts with a quiet baseline and opens a banner without marking anything read", async () => {
  let cursor = 3;
  api.mockImplementation(async (action: string, { afterAlert }) => {
    if (action === "mail.inbox") return { items: [row(4)] };
    const banner = afterAlert === 3 && cursor === 4;
    return {
      unread: cursor,
      version: cursor,
      alerts: { banner, eligible: banner, cursor },
    };
  });
  button();
  await screen.findByLabelText("Inbox, 3 unread");
  expect(api).toHaveBeenCalledWith("mail.counts", { afterAlert: -1 });
  expect(screen.queryByText(privateAlert)).toBeNull();
  cursor++;
  act(() => {
    window.dispatchEvent(new Event("pcm-account-refresh"));
  });
  fireEvent.click(await screen.findByText("Open inbox"));
  await screen.findByText("Letter 4");
  expect(previewCursor("user")).toBeNull();
  expect(api.mock.calls.map(([a]) => a)).not.toContain("mail.change");
});
it("05.10 consumes the private inbox link without drilling into a letter", async () => {
  window.history.replaceState(null, "", "/#inbox");
  api.mockImplementation(async (action: string) =>
    action === "mail.inbox" ? { items: [row(4)] } : { version: 1, unread: 1 },
  );
  button();
  await screen.findByText("Letter 4");
  expect(window.location.hash).toBe("");
  expect(api.mock.calls.map(([a]) => a)).not.toContain("mail.thread");
});
it("loads summaries only on opening, hides other rosters and clears private content on access changes", async () => {
  api.mockImplementation(async (action: string) => {
    if (action === "mail.counts") return { version: 1, unread: 1 };
    if (action === "mail.inbox") return { items: [row(4)] };
    if (action === "mail.thread") return thread(4);
  });
  const open = button();
  await screen.findByRole("button", { name: "Inbox, 1 unread" });
  expect(api.mock.calls.map(([action]) => action)).toEqual(["mail.counts"]);
  fireEvent.click(open);
  await screen.findByText("Letter 4");
  expect(screen.queryByText("Private")).toBeNull();
  expect(screen.getAllByRole("option").map((o) => o.textContent)).toContain(
    "Beren",
  );
  expect(api.mock.calls.some(([a]) => a === "mail.thread")).toBe(false);
  fireEvent.click(screen.getByText("Letter 4"));
  await screen.findByText("Only message 4");
  expect(api.mock.calls.filter(([a]) => a === "mail.change")).toEqual([
    [
      "mail.change",
      { messageId: 4, expectedVersion: 1, field: "read", on: true },
    ],
  ]);
  act(() => {
    auth.revision++;
    window.dispatchEvent(new Event("changed"));
  });
  expect(screen.queryByText("Only message 4")).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.body.style.overflow).toBe("");
});
it("rejects late responses from old filters and uses only the caller's sent mail", async () => {
  let finish!: (data: object) => void;
  const slow = new Promise<object>((resolve) => {
    finish = resolve;
  });
  api.mockImplementation(
    async (action: string, input: Record<string, unknown>) => {
      if (input.folder === "sent")
        return { items: [{ ...row(12), delivery: undefined }] };
      if (input.forCharacter === "beren") return { items: [row(3)] };
      return slow;
    },
  );
  panel();
  fireEvent.change(screen.getByLabelText("Filter by character"), {
    target: { value: "beren" },
  });
  await screen.findByText("Letter 3");
  await act(async () => finish({ items: [row(22)] }));
  expect(screen.queryByText("Letter 22")).toBeNull();
  fireEvent.change(screen.getByLabelText("Mailbox folder"), {
    target: { value: "sent" },
  });
  await screen.findByText("Letter 12");
  expect(api).toHaveBeenLastCalledWith(
    "mail.inbox",
    expect.objectContaining({ forCharacter: "beren", folder: "sent" }),
  );
});
it("opens the requested older message directly, then pages through the conversation and the inbox independently", async () => {
  const cursor = { messageId: 8, time: 108 };
  api.mockImplementation(
    async (action: string, input: Record<string, unknown>) => {
      if (action === "mail.inbox")
        return input.before
          ? { items: [row(3)] }
          : { items: [row(28)], next: cursor };
      if (input.beforeId === 4) return thread(3, 3);
      if (input.beforeId === 3) return thread(1);
      return thread(28, 9);
    },
  );
  panel();
  await screen.findByText("Letter 28");
  const left = within(screen.getByRole("region", { name: "Messages" }));
  fireEvent.click(left.getByText("Older"));
  fireEvent.click(await screen.findByText("Letter 3"));
  await screen.findByText("Only message 3");
  const right = within(screen.getByRole("region", { name: "Conversation" }));
  fireEvent.click(right.getByText("Older"));
  await screen.findByText("Only message 1");
  fireEvent.click(right.getByText("Newer"));
  fireEvent.click(await screen.findByText("Show latest messages"));
  await screen.findByText("Only message 28");
  fireEvent.click(left.getByText("Newer"));
  await screen.findByText("Letter 28");
  expect(screen.queryByRole("region", { name: "Conversation" })).toBeNull();
});
it("polls counts on the shared clock and refreshes an open list when the version changes", async () => {
  let version = 1;
  api.mockImplementation(async (action: string) =>
    action === "mail.counts"
      ? { unread: 1, version }
      : { items: [row(version)] },
  );
  const open = button();
  fireEvent.click(open);
  await screen.findByText("Letter 1");
  const pulse = () =>
    window.dispatchEvent(
      new CustomEvent("pcm-account-refresh", { detail: false }),
    );
  await act(async () => {
    pulse();
  });
  expect(api.mock.calls.filter(([a]) => a === "mail.inbox")).toHaveLength(1);
  version++;
  await act(async () => {
    pulse();
  });
  await screen.findByText("Letter 2");
  fireEvent.click(screen.getByLabelText("Close inbox"));
  expect(document.activeElement).toBe(open);
});
it("retries a failed load without exposing a previous page and sends only one explicit state change at a time", async () => {
  const requests: unknown[] = [];
  let first = true;
  let finish!: (data: object) => void;
  const pending = new Promise<object>((resolve) => {
    finish = resolve;
  });
  api.mockImplementation(async (action: string, input: unknown) => {
    if (action === "mail.counts") return { unread: 1, version: 1 };
    if (action === "mail.thread") return thread(5);
    if (action === "mail.change") {
      requests.push(input);
      return pending;
    }
    if (first) {
      first = false;
      throw new AppError("offline", "Try again online.");
    }
    return { items: [row(5)] };
  });
  fireEvent.click(button());
  await screen.findByText("Try again online.");
  fireEvent.click(screen.getByText("Retry"));
  fireEvent.click(await screen.findByText("Letter 5"));
  const mark = await screen.findByText("Mark read");
  fireEvent.click(mark);
  fireEvent.click(mark);
  expect(requests).toEqual([
    { messageId: 5, field: "read", on: true, expectedVersion: 1 },
  ]);
  fireEvent.click(screen.getByLabelText("Close inbox"));
  const reads = () =>
    api.mock.calls.filter(([a]) => a === "mail.counts").length;
  const before = reads();
  await act(async () => finish({ messageId: 5, version: 2 }));
  await waitFor(() => expect(reads()).toBeGreaterThan(before));
  expect(screen.queryByRole("dialog")).toBeNull();
});
