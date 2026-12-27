import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import {
  Correspondence,
  type ComposeContext,
} from "../src/components/Correspondence";
import { SchedulePanel } from "../src/components/MailSchedule";
import { AppError } from "../src/app/errors";

const api = vi.hoisted(() => vi.fn());
vi.mock("../src/google-sheets-api", () => ({
  postSheetAction: api,
  getSessionToken: () => "signed-in",
  getDraftScope: () => "user",
  getAccessRevision: () => 1,
}));
const sent = vi.fn(),
  cancel = vi.fn();
beforeEach(() => {
  api.mockReset();
  sent.mockReset();
  cancel.mockReset();
});
const letter = {
  target: { kind: "letter" as const },
  characters: [
    { id: "a", name: "Alix" },
    { id: "b", name: "Beren" },
  ],
  runningId: "b",
  cancel,
  sent,
};
const player = (name: string) => ({
  playerId: name,
  displayName: name,
  active: true,
  role: "player" as const,
  territoriesEnabled: true,
  retainersEnabled: true,
});
const dm: NonNullable<ComposeContext["dm"]> = {
  actor: "master",
  players: [
    player("Pip"),
    player("Kit"),
    { ...player("Retired"), active: false },
    { ...player("Master"), role: "dm" },
  ],
  roster: [
    {
      name: "Gwin",
      characterId: "g",
      playerId: "Pip",
      class: "Fighter",
      level: 3,
    },
  ],
};
const announcement = {
  ...letter,
  target: { kind: "announcement" as const },
  dm,
  characters: [],
};
const receipt = { messageId: 22, threadId: "th", commandId: "cmd" };
const write = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const button = (name: string) =>
  screen.getByRole("button", { name }) as HTMLButtonElement;
const click = (name: string) => fireEvent.click(button(name));
function fill() {
  write("Subject", "Rendezvous");
  write("Message", "At the mill.");
}
function pending<T>() {
  let resolve!: (v: T) => void;
  const result = new Promise<T>((r) => {
    resolve = r;
  });
  return { resolve, result };
}

it("14.8 sends letters when ready and leaves courier travel time to the server", async () => {
  const { unmount } = render(<Correspondence {...letter} />);
  expect(screen.queryByLabelText("Deliver later")).toBeNull();
  unmount();
  api.mockResolvedValueOnce(receipt);
  render(<Correspondence {...letter} dm={dm} characters={[]} />);
  write("To", "g");
  fill();
  expect(screen.queryByLabelText("Deliver later")).toBeNull();
  click("Send letter");
  await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
  expect(api.mock.calls[0][0]).toBe("mail.send");
  expect(api.mock.calls[0][1]).not.toHaveProperty("releaseMs");
});
it("14.8 reviews an announcement and retries exactly the same request", async () => {
  api
    .mockRejectedValueOnce(new AppError("uncertain", "Lost response"))
    .mockResolvedValueOnce(receipt);
  render(<Correspondence {...announcement} />);
  fill();
  fireEvent.click(screen.getByLabelText("Kit"));
  click("Review announcement");
  click("Send announcement");
  await screen.findByText("Retry same message");
  click("Retry same message");
  await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
  expect(api.mock.calls[0]).toEqual(api.mock.calls[1]);
  expect(api.mock.calls[0][1]).toMatchObject({
    audience: { playerIds: ["Kit"] },
  });
});
it("05.9 reschedules with a revision and confirms cancellation before saving", async () => {
  const refresh = vi.fn();
  const schedule = {
    state: "scheduled" as const,
    version: 4,
    dueMs: new Date("2099-01-01T14:00").getTime(),
    changedMs: 15,
  };
  api.mockResolvedValue({ version: 5 });
  const { rerender } = render(
    <SchedulePanel
      schedule={schedule}
      messageId={42}
      total={1}
      refresh={refresh}
    />,
  );
  click("Change time");
  const when = "2099-02-20T19:00";
  write("Delivery time", when);
  click("Save time");
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(api).toHaveBeenCalledWith("mail.schedule", {
    operation: "reschedule",
    messageId: 42,
    expectedVersion: 4,
    releaseMs: new Date(when).getTime(),
  });
  rerender(
    <SchedulePanel
      schedule={{ ...schedule, version: 5 }}
      messageId={42}
      total={1}
      refresh={refresh}
    />,
  );
  click("Cancel delivery");
  expect(api).toHaveBeenCalledTimes(1);
  click("Confirm cancellation");
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
  expect(api).toHaveBeenLastCalledWith("mail.schedule", {
    operation: "cancel",
    messageId: 42,
    expectedVersion: 5,
  });
});
const postage = {
  options: [
    { method: "foot", price: 1, arrival: null },
    { method: "mounted", price: 5, arrival: null },
  ],
};
it("sends a custom name and title even if a directory match is identical", async () => {
  api
    .mockResolvedValueOnce(postage)
    .mockResolvedValueOnce({
      matches: [{ npcId: "n", name: "Mira", location: "Keep" }],
    })
    .mockResolvedValueOnce(receipt);
  render(<Correspondence {...letter} characters={[]} dm={dm} />);
  expect(api).not.toHaveBeenCalled();
  write("To", "g");
  fill();
  write("Send as", "Mira");
  await screen.findByRole("option", { name: /Mira.*Keep/ });
  write("Title (optional)", "Messenger");
  click("Send letter");
  await waitFor(() => expect(sent).toHaveBeenCalled());
  expect(api).toHaveBeenLastCalledWith(
    "mail.send",
    expect.objectContaining({
      from: { voice: "mask", name: "Mira", title: "Messenger" },
    }),
  );
});
it("chooses a namesake explicitly without transmitting location or showing stale matches", async () => {
  const slow = pending<unknown>();
  api
    .mockReturnValueOnce(slow.result)
    .mockResolvedValueOnce({
      matches: [
        { npcId: "n1", name: "Mira", title: "Sage", location: "Keep" },
        { npcId: "n2", name: "Mira", title: "Sage", location: "Tower" },
      ],
    })
    .mockResolvedValueOnce(postage)
    .mockResolvedValueOnce(receipt);
  render(<Correspondence {...letter} dm={dm} characters={[]} />);
  write("Send as", "M");
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith("mail.suggest", { query: "M" }),
  );
  write("Send as", "Mira");
  const match = await screen.findByRole("option", { name: /Mira.*Tower/ });
  await act(async () =>
    slow.resolve({ matches: [{ npcId: "other", name: "Older result" }] }),
  );
  expect(screen.queryByText("Older result")).toBeNull();
  fireEvent.click(match);
  expect(screen.queryByLabelText("Title (optional)")).toBeNull();
  write("To", "g");
  fill();
  await screen.findByLabelText("Delivery");
  write("Delivery", "mounted");
  click("Send letter");
  await waitFor(() => expect(sent).toHaveBeenCalled());
  expect(api).toHaveBeenLastCalledWith(
    "mail.send",
    expect.objectContaining({
      from: { voice: "npc", npcId: "n2" },
      postage: { method: "mounted", price: 5 },
    }),
  );
  expect(JSON.stringify(api.mock.calls.at(-1))).not.toContain("Tower");
});
it("clears a keyboard selection on editing and returns to DM on clearing", async () => {
  api
    .mockResolvedValueOnce({
      matches: Array.from({ length: 5 }, (_, i) => ({
        npcId: String(i),
        name: "Alix " + i,
      })),
    })
    .mockResolvedValueOnce(receipt);
  render(<Correspondence {...letter} dm={dm} characters={[]} />);
  write("Send as", "Alix");
  const list = await screen.findByRole("listbox");
  expect(list.querySelectorAll("button")).toHaveLength(5);
  const field = screen.getByLabelText("Send as");
  fireEvent.keyDown(field, { key: "ArrowDown" });
  fireEvent.keyDown(field, { key: "Enter" });
  expect((field as HTMLInputElement).value).toBe("Alix 0");
  expect(api).toHaveBeenCalledTimes(1);
  write("Send as", "Someone else");
  expect(screen.getByLabelText("Title (optional)")).toBeTruthy();
  write("Send as", "");
  write("To", "g");
  fill();
  click("Send letter");
  await waitFor(() => expect(sent).toHaveBeenCalled());
  expect(api).toHaveBeenLastCalledWith(
    "mail.send",
    expect.objectContaining({ from: { voice: "dm" } }),
  );
});
it("verifies exact names only on request and ignores a late confirmation for a previous address", async () => {
  const slow = pending<unknown>();
  const contact = { name: "Gwin", confirmation: "ticket" };
  api
    .mockReturnValueOnce(slow.result)
    .mockResolvedValueOnce({ contact })
    .mockResolvedValueOnce(receipt);
  render(<Correspondence {...letter} />);
  fill();
  write("Exact character name", "Gwyn");
  expect(api).not.toHaveBeenCalled();
  click("Check name");
  write("Exact character name", "Gwin");
  await act(async () =>
    slow.resolve({ contact: { name: "Gwyn", confirmation: "stale" } }),
  );
  expect(button("Send letter").disabled).toBe(true);
  fireEvent.keyDown(screen.getByLabelText("Exact character name"), {
    key: "Enter",
  });
  await screen.findByText("To Gwin");
  expect(api).toHaveBeenNthCalledWith(2, "mail.lookup", { name: "Gwin" });
  click("Send letter");
  await waitFor(() => expect(sent).toHaveBeenCalledWith(receipt));
  expect(api).toHaveBeenLastCalledWith("mail.send", {
    from: { voice: "character", characterId: "b" },
    to: contact,
    subject: "Rendezvous",
    body: "At the mill.",
    commandId: expect.any(String),
  });
});

it("loads NPCs on demand, clears a selected NPC when switching writers and ignores stale contacts", async () => {
  const pendingA = pending<unknown>();
  const npc = { npcId: "s", name: "Edda", mode: "contact" };
  api
    .mockResolvedValueOnce({ characterId: "b", contacts: [npc] })
    .mockResolvedValueOnce(postage)
    .mockReturnValueOnce(pendingA.result)
    .mockResolvedValueOnce({
      characterId: "b",
      contacts: [{ ...npc, mode: "known" }],
    });
  render(<Correspondence {...letter} />);
  fill();
  write("To", "npc");
  await screen.findByText("Edda");
  write("NPC contact", "s");
  await screen.findByText(/Sending spends 1 sp/);
  expect(button("Send letter").disabled).toBe(false);
  write("From", "pc:a");
  expect(button("Send letter").disabled).toBe(true);
  write("From", "pc:b");
  await screen.findByText(/Edda.*Cannot start letters/);
  await act(async () =>
    pendingA.resolve({
      characterId: "a",
      contacts: [{ ...npc, name: "Other contact" }],
    }),
  );
  expect(screen.queryByText("Other contact")).toBeNull();
  expect(button("Send letter").disabled).toBe(true);
});
it("allows an account to write to the DM without a character and confirms discarding text", async () => {
  const closeInbox = vi.fn(),
    draftClose = { current: null } as { current: (() => void) | null };
  render(
    <Correspondence
      {...letter}
      characters={[]}
      closeInbox={closeInbox}
      draftClose={draftClose}
    />,
  );
  expect(screen.queryByLabelText("Exact character name")).toBeNull();
  fill();
  act(() => draftClose.current?.());
  expect(closeInbox).not.toHaveBeenCalled();
  click("Keep writing");
  expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toBe(
    "At the mill.",
  );
  api.mockRejectedValueOnce(new AppError("rejected", "Check the subject."));
  click("Send letter");
  await screen.findByText("Check the subject.");
  expect(api).toHaveBeenCalledWith(
    "mail.send",
    expect.objectContaining({ from: { voice: "account" }, to: { dm: true } }),
  );
  act(() => draftClose.current?.());
  click("Discard");
  expect(closeInbox).toHaveBeenCalledTimes(1);
});

it("resets the DM's choice when ownership changes instead of redirecting a private letter", async () => {
  const props = { ...letter, dm, characters: [] };
  const { rerender } = render(<Correspondence {...props} />);
  fill();
  write("To", "g");
  expect(button("Send letter").disabled).toBe(false);
  rerender(
    <Correspondence
      {...props}
      dm={{ ...dm, roster: [{ ...dm.roster[0], playerId: "Kit" }] }}
    />,
  );
  expect(button("Send letter").disabled).toBe(true);
  expect(screen.getByRole("alert").textContent).toContain(
    "Choose the recipient again",
  );
  write("To", "g");
  api.mockResolvedValueOnce(receipt);
  click("Send letter");
  await waitFor(() => expect(sent).toHaveBeenCalled());
  expect(api).toHaveBeenCalledWith(
    "mail.send",
    expect.objectContaining({
      from: { voice: "dm" },
      to: { playerId: "Kit", characterId: "g" },
    }),
  );
});

it("shows only active players, requires a fresh review after a roster change and retries the same audience", async () => {
  const { rerender } = render(<Correspondence {...announcement} />);
  expect(screen.getAllByRole("checkbox", { name: /Kit|Pip/ })).toHaveLength(2);
  expect(screen.queryByLabelText("Retired")).toBeNull();
  expect(screen.queryByLabelText("Master")).toBeNull();
  expect(button("Review announcement").disabled).toBe(true);
  fill();
  fireEvent.click(screen.getByLabelText("All players (2)"));
  click("Review announcement");
  expect(screen.getByText("Kit, Pip")).toBeTruthy();
  expect(api).not.toHaveBeenCalled();
  const roster = { ...dm, players: dm.players.concat(player("Wren")) };
  rerender(<Correspondence {...announcement} dm={roster} />);
  expect(screen.queryByText("Send announcement")).toBeNull();
  expect(screen.getByRole("alert").textContent).toContain(
    "player list changed",
  );
  click("Review announcement");
  expect(screen.getByText("Kit, Pip, Wren")).toBeTruthy();
  api
    .mockRejectedValueOnce(new AppError("uncertain", "Lost response."))
    .mockResolvedValueOnce(receipt);
  click("Send announcement");
  await screen.findByText("Retry same message");
  rerender(<Correspondence {...announcement} />);
  click("Retry same message");
  await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
  expect(api.mock.calls[0]).toEqual([
    "mail.announce",
    {
      commandId: expect.any(String),
      subject: "Rendezvous",
      body: "At the mill.",
      audience: { playerIds: ["Kit", "Pip", "Wren"] },
    },
  ]);
  expect(api.mock.calls[1]).toEqual(api.mock.calls[0]);
});

it("keeps filtered selections, lets the DM edit before sending and drops removed recipients", () => {
  const roster = {
    ...dm,
    players: dm.players.concat(
      Array.from({ length: 8 }, (_, i) => player("Player " + i)),
    ),
  };
  const { rerender } = render(<Correspondence {...announcement} dm={roster} />);
  fill();
  fireEvent.click(screen.getByLabelText("Kit"));
  write("Find a player", "Player 4");
  fireEvent.click(screen.getByLabelText("Player 4"));
  click("Review announcement");
  expect(screen.getByText("Kit, Player 4")).toBeTruthy();
  click("Edit");
  rerender(<Correspondence {...announcement} />);
  click("Review announcement");
  expect(screen.getByText("Send to 1 player?")).toBeTruthy();
  expect(screen.getByText("Kit")).toBeTruthy();
  expect(api).not.toHaveBeenCalled();
});

it("replies once to the delivered message without setting a new sender, audience or read state", async () => {
  const wait = pending<unknown>();
  api.mockReturnValueOnce(wait.result);
  render(
    <Correspondence
      {...letter}
      target={{
        kind: "reply",
        from: "Alix",
        recipient: "Gwin",
        replyTo: 7,
        threadId: "north",
        subject: "The ford",
        announcement: false,
      }}
    />,
  );
  expect(button("Send reply").disabled).toBe(true);
  write("Message", "Before dusk.");
  click("Send reply");
  fireEvent.submit(screen.getByRole("form", { name: "Reply" }));
  expect(api.mock.calls).toEqual([
    [
      "mail.reply",
      {
        commandId: expect.any(String),
        threadId: "north",
        replyTo: 7,
        body: "Before dusk.",
      },
    ],
  ]);
  await act(async () => wait.resolve(receipt));
  expect(sent).toHaveBeenCalledWith(receipt);
});
