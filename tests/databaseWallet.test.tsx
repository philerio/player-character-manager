import {
  act,
  renderHook,
  waitFor,
  render,
  screen,
  fireEvent,
} from "@testing-library/react";
import { it, expect, vi, afterEach } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});
it("reads D1 on each visit, ignores local coins, and never shows an unconfirmed entry", async () => {
  vi.stubEnv("VITE_DEMO_MODE", "false");
  vi.stubEnv("VITE_API_BACKEND", "d1");
  vi.stubEnv("VITE_API_URL", "http://127.0.0.1:8788");
  vi.stubEnv("VITE_DATABASE_WALLET", "true");
  vi.resetModules();
  const { appStorage } = await import("../src/app/storage");
  appStorage.setItem("pcm-session-token", "synthetic");
  const localKey = "pcm-local-wallet:v1:pc";
  const old = JSON.stringify({
    version: 1,
    characterId: "pc",
    transactions: [
      { id: 12, coins: { gp: 200 }, kind: "income", label: "Old coins" },
    ],
    recurringExpenses: [],
  });
  appStorage.setItem(localKey, old);
  let version = 0;
  const tx = {
    id: 1,
    transactionId: "entry",
    label: "Reward",
    timestamp: new Date().toISOString(),
    kind: "income",
    coins: { pp: 0, gp: 7, sp: 0, cp: 0 },
  };
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const requests: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_, options) => {
    const payload = JSON.parse(String(options?.body));
    requests.push(payload.action);
    if (payload.action === "finance.open") expect(payload.collect).toBe(true);
    if (payload.action === "finance.post") {
      expect(payload.accountId).toBe("purse-id");
      expect(payload.version).toBe(0);
      expect(payload.commandId).toBeTruthy();
      expect(payload.transactions).toBeUndefined();
      await pending;
      version++;
    }
    return Response.json({
      ok: true,
      accountId: "purse-id",
      accounts: [
        {
          id: "purse-id",
          kind: "character",
          entityId: "pc",
          slot: "primary",
          label: "",
          revision: version + 1,
          balance: { pp: 0, gp: version * 7, sp: 0, cp: 0 },
        },
      ],
      characterId: "pc",
      version,
      balance: { pp: 0, gp: version * 7, sp: 0, cp: 0 },
      total: version ? 1 : 0,
      page: 0,
      pageSize: 50,
      transactions: version ? [tx] : [],
      recurringExpenses: [],
      treasuries: {},
    });
  });
  const { useWallet } = await import("../src/app/useWallet");
  const ctx = {
    selectedCharacter: undefined,
    selectedCharacterIdRef: { current: "pc" },
    setModal: vi.fn(),
    setSection: vi.fn(),
  };
  const open = () => renderHook(() => useWallet(() => ctx, "pc"));
  const first = open();
  await waitFor(() =>
    expect(first.result.current.walletLoadedCharacterIdRef.current).toBe("pc"),
  );
  expect(first.result.current.gold).toBe(0);
  let saving!: Promise<void>;
  act(() => {
    saving = first.result.current.recordTransaction(
      "Reward",
      7,
      "gp",
      "income",
      "",
    );
  });
  expect(first.result.current.gold).toBe(0);
  await act(async () => {
    finish();
    await saving;
  });
  expect(first.result.current.gold).toBe(7);
  first.unmount();
  expect(appStorage.getItem(localKey)).toBe(old);
  appStorage.removeItem(localKey);
  const second = open();
  await waitFor(() => expect(second.result.current.gold).toBe(7));
  expect(second.result.current.transactions).toHaveLength(1);
  expect(appStorage.getItem(localKey)).toBeNull();
  expect(requests).toEqual(["finance.open", "finance.post", "finance.open"]);
  // The verification after a lost response must not collect another payment.
  vi.mocked(globalThis.fetch).mockImplementationOnce(async (_, options) => {
    requests.push(JSON.parse(String(options?.body)).action);
    throw new TypeError("Lost confirmation");
  });
  await act(async () => {
    await second.result.current.recordTransaction(
      "Unconfirmed",
      1,
      "gp",
      "income",
      "",
    );
  });
  expect(requests.slice(-2)).toEqual(["finance.post", "finance.snapshot"]);
  expect(second.result.current.gold).toBe(7);
  second.unmount();
});

it("navigates history in place and exports every page only for one revision", async () => {
  vi.stubEnv("VITE_DEMO_MODE", "false");
  vi.stubEnv("VITE_API_BACKEND", "d1");
  vi.stubEnv("VITE_API_URL", "http://127.0.0.1:8788");
  vi.stubEnv("VITE_DATABASE_WALLET", "true");
  vi.resetModules();
  const { appStorage } = await import("../src/app/storage");
  appStorage.setItem("pcm-session-token", "synthetic");
  const { useWallet } = await import("../src/app/useWallet");
  const { FullLedgerModal } = await import("../src/components/WalletViews");
  const transfer = await import("../src/app/walletTransfer");
  const download = vi
    .spyOn(transfer, "downloadWalletTransfer")
    .mockImplementation(() => {});
  const balance = { pp: 0, gp: 2, sp: 0, cp: 0 };
  let stale = false;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_, options) => {
    const input = JSON.parse(String(options?.body));
    const page = input.page ?? 0;
    if (page) {
      expect(input.action).toBe("finance.history");
      expect(input.commandId).toBeUndefined();
      expect(input.version).toBe(2);
    }
    const version = stale && page ? 3 : 2;
    return Response.json({
      ok: true,
      characterId: "pc",
      accountId: "wallet",
      page,
      pageSize: 1,
      total: 2,
      version,
      balance,
      accounts: [
        {
          id: "wallet",
          kind: "character",
          entityId: "pc",
          slot: "primary",
          balance,
          revision: version + 1,
        },
      ],
      transactions: [
        {
          id: 2 - page,
          kind: "income",
          timestamp: "2026-01-01",
          label: page ? "First" : "Last",
          coins: { ...balance, gp: 1 },
          runningBalance: { ...balance, gp: 2 - page },
          reversed: !!page,
        },
      ],
      recurringExpenses: [],
      treasuries: {},
    });
  });
  const ctx = {
    selectedCharacter: undefined,
    selectedCharacterIdRef: { current: "pc" },
    setModal: vi.fn(),
    setSection: vi.fn(),
  };
  const { result, rerender } = renderHook(() => useWallet(() => ctx, "pc"));
  await waitFor(() => expect(result.current.gold).toBe(2));
  const displayed = result.current.transactions;
  rerender();
  expect(result.current.transactions).toBe(displayed);
  render(
    <FullLedgerModal
      history={result.current.treasury!.history}
      transactions={result.current.transactions}
      onDelete={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByText("Older"));
  await screen.findByText("First");
  fireEvent.click(screen.getByText("First"));
  expect(screen.getByText("Balance after entry")).toBeTruthy();
  expect(screen.queryByLabelText("Reverse First")).toBeNull();
  expect(screen.queryByText("Remove")).toBeNull();
  fireEvent.click(screen.getByText("Newer"));
  await screen.findByText("Last");
  await act(async () => {
    await result.current.exportCurrentWallet();
  });
  expect(download.mock.calls[0][0].transactions.map((t) => t.id)).toEqual([
    2, 1,
  ]);
  stale = true;
  await act(async () => {
    await result.current.exportCurrentWallet();
  });
  expect(download).toHaveBeenCalledTimes(1);
  expect(result.current.walletBackupError).toMatch(/changed/);
});

it("renders the full ledger in order without mixing pages while rows are appearing", async () => {
  const { FullLedgerModal } = await import("../src/components/WalletViews");
  const page = (start: number) =>
    Array.from({ length: 50 }, (_, index) => ({
      id: start - index,
      label: "Entry " + (start - index),
      timestamp: "2026-01-01",
      kind: "income" as const,
      coins: { pp: 0, gp: 1, sp: 0, cp: 0 },
    }));
  const ledger = (start: number) => (
    <FullLedgerModal transactions={page(start)} onClose={vi.fn()} />
  );
  const view = render(ledger(100));
  const rows = () =>
    [...view.container.querySelectorAll(".transaction-name strong")].map(
      (el) => el.textContent,
    );
  expect(rows()[0]).toBe("Entry 100");
  expect(rows().length).toBeLessThan(50);
  view.rerender(ledger(50));
  expect(rows()[0]).toBe("Entry 50");
  expect(screen.queryByText("Entry 100")).toBeNull();
  await waitFor(() => expect(rows()).toEqual(page(50).map((row) => row.label)));
  expect(
    view.container
      .querySelector(".full-ledger-list")
      ?.getAttribute("aria-busy"),
  ).toBe("false");
});

it("distinguishes same-name recipients without changing account identifiers", async () => {
  const { CharacterOptions } =
    await import("../src/components/CharacterOptions");
  render(
    <select>
      <CharacterOptions
        prefix="pc:"
        characters={[
          { characterId: "first", name: "Ada" },
          { characterId: "second", name: "Ada" },
          { characterId: "third", name: "Lin" },
        ]}
      />
    </select>,
  );
  expect(
    screen
      .getAllByRole("option")
      .map((el) => [el.textContent, el.getAttribute("value")]),
  ).toEqual([
    ["Ada (first)", "pc:first"],
    ["Ada (second)", "pc:second"],
    ["Lin", "pc:third"],
  ]);
});

it("keeps grants in the treasury panel and sends versioned DM commands with balance-only as default", async () => {
  vi.stubEnv("VITE_DEMO_MODE", "false");
  vi.stubEnv("VITE_API_BACKEND", "d1");
  vi.stubEnv("VITE_API_URL", "http://127.0.0.1:8788");
  vi.stubEnv("VITE_DATABASE_WALLET", "true");
  vi.resetModules();
  const { appStorage } = await import("../src/app/storage");
  appStorage.setItem("pcm-session-token", "synthetic");
  const { useWallet } = await import("../src/app/useWallet");
  const { Treasury } = await import("../src/components/Treasury");
  const balance = { pp: 0, gp: 0, sp: 0, cp: 0 };
  const guest = { characterId: "guest", name: "Ada" };
  const commands: Record<string, unknown>[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_, options) => {
    const input = JSON.parse(String(options?.body));
    if (input.action === "finance.access") commands.push(input);
    const access = {
      name: "Forest",
      permission: "owner",
      revision: commands.length,
      grants: commands.length === 1 ? [{ ...guest, permission: "view" }] : [],
    };
    return Response.json({
      ok: true,
      characterId: "pc",
      accountId: "wallet",
      page: 0,
      pageSize: 50,
      total: 0,
      version: 0,
      balance,
      accounts: [
        {
          id: "wallet",
          kind: "character",
          entityId: "pc",
          slot: "primary",
          balance,
          revision: 1,
        },
        {
          id: "fund",
          kind: "territory",
          entityId: "land",
          slot: "primary",
          balance,
          revision: 0,
          access,
        },
      ],
      transactions: [],
      recurringExpenses: [],
      treasuries: { land: balance },
    });
  });
  const ctx = {
    selectedCharacter: undefined,
    selectedCharacterIdRef: { current: "pc" },
    setModal: vi.fn(),
    setSection: vi.fn(),
  };
  function Wallet() {
    const { treasury } = useWallet(() => ctx, "pc");
    return treasury ? (
      <Treasury controls={treasury} delegates={[guest]} busy={false} />
    ) : null;
  }
  vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<Wallet />);
  const summary = await screen.findByText(/Territory treasury/);
  expect(screen.queryByLabelText("Character")).toBeNull();
  fireEvent.click(summary);
  fireEvent.change(await screen.findByLabelText("Character"), {
    target: { value: "guest" },
  });
  fireEvent.click(screen.getByText("Grant access"));
  fireEvent.click(await screen.findByLabelText("Revoke access for Ada"));
  await waitFor(() => expect(commands).toHaveLength(2));
  expect(commands[0]).toMatchObject({
    characterId: "pc",
    treasuryAccountId: "fund",
    granteeId: "guest",
    permission: "view",
    accessRevision: 0,
  });
  expect(commands[1]).toMatchObject({ permission: "none", accessRevision: 1 });
  expect(commands[0].commandId).toBeTruthy();
  expect(commands[0].commandId).not.toBe(commands[1].commandId);
});
it("limits shared treasury controls to the granted directions", async () => {
  const { Treasury } = await import("../src/components/Treasury");
  const panel = (permission: "view" | "deposit" | "withdraw" | "both") => (
    <Treasury
      busy={false}
      controls={{
        history: {
          key: "a",
          total: 0,
          pageSize: 50,
          refresh: vi.fn(),
          load: vi.fn(),
          canReverseTransfer: vi.fn(),
        },
        accounts: [
          {
            id: "fund",
            kind: "territory",
            entityId: "land",
            slot: "primary",
            revision: 1,
            label: "",
            balance: { pp: 0, gp: 10, sp: 0, cp: 0 },
            access: { name: "Forest", permission },
          },
        ],
        transfer: vi.fn(),
        setAccess: vi.fn(),
      }}
    />
  );
  const { rerender } = render(panel("view"));
  expect(screen.queryByLabelText("Exact coins")).toBeNull();
  expect(screen.queryByText("Grant access")).toBeNull();
  for (const level of ["deposit", "withdraw", "both"] as const) {
    rerender(panel(level));
    expect(screen.getByText(/Move coins at a moneychanger/)).toBeTruthy();
    expect(screen.queryByLabelText("Exact coins")).toBeNull();
  }
});

it("reviews a campaign payment by name, confirms once and refreshes the purse", async () => {
  vi.stubEnv("VITE_DEMO_MODE", "false");
  vi.stubEnv("VITE_API_BACKEND", "d1");
  vi.stubEnv("VITE_API_URL", "http://127.0.0.1:8788");
  vi.stubEnv("VITE_DATABASE_WALLET", "true");
  vi.resetModules();
  const { appStorage } = await import("../src/app/storage");
  appStorage.setItem("pcm-session-token", "synthetic");
  const { useWallet } = await import("../src/app/useWallet");
  const { WalletView } = await import("../src/components/WalletViews");
  const code = "a".repeat(32);
  const commands: Record<string, unknown>[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_, options) => {
    const input = JSON.parse(String(options?.body));
    if (input.action === "finance.recipients") {
      expect(input.commandId).toBeUndefined();
      expect(input.query).toBe("Ad");
      return Response.json({
        ok: true,
        characterId: "pc",
        matches: [{ id: code, name: "Ada" }],
        more: false,
      });
    }
    if (input.action === "finance.transfer") commands.push(input);
    const version = commands.length + 1;
    const balance = { pp: 0, gp: commands.length ? 5 : 8, sp: 0, cp: 0 };
    return Response.json({
      ok: true,
      characterId: "pc",
      accountId: "wallet",
      page: 0,
      pageSize: 50,
      total: 0,
      version,
      balance,
      accounts: [
        {
          id: "wallet",
          kind: "character",
          entityId: "pc",
          slot: "primary",
          balance,
          revision: version + 1,
        },
      ],
      transactions: [],
      recurringExpenses: [],
      treasuries: {},
      transferId: commands.length ? "operation" : undefined,
    });
  });
  const ctx = {
    selectedCharacter: undefined,
    selectedCharacterIdRef: { current: "pc" },
    setModal: vi.fn(),
    setSection: vi.fn(),
  };
  function Wallet() {
    const w = useWallet(() => ctx, "pc");
    const t = w.treasury;
    return t?.payments ? (
      <WalletView
        treasury={t}
        purseName="Dara"
        platinum={0}
        gold={w.gold}
        silver={0}
        copper={0}
        coinWeight="0.5"
        transactions={w.transactions}
        onAction={vi.fn()}
        onSeeFullLedger={vi.fn()}
        onManageRecurringExpenses={vi.fn()}
        backupEnabled={false}
        backupBusy={w.walletBackupBusy}
        backupMessage={w.walletBackupMessage}
        backupError={w.walletBackupError}
        onBackup={vi.fn()}
        onRestore={vi.fn()}
        transferEnabled
        walletReady
        walletRecovering={w.walletRecovering}
        walletRecoveryError={w.walletRecoveryError}
        backupConflict={false}
        onRetryWallet={vi.fn()}
        restoreEnabled={false}
        onExport={vi.fn()}
        onImport={vi.fn()}
      />
    ) : null;
  }
  render(<Wallet />);
  const toggle = await screen.findByRole("button", {
    name: "Transfer to other PC",
  });
  fireEvent.click(toggle);
  const input = await screen.findByLabelText("Recipient");
  fireEvent.change(input, { target: { value: "Ad" } });
  fireEvent.click(await screen.findByRole("option", { name: /Ada/ }));
  expect(screen.queryByText(/wallet code/i)).toBeNull();
  fireEvent.change(input, { target: { value: "A" } });
  expect(
    (screen.getByText("Review transfer") as HTMLButtonElement).disabled,
  ).toBe(true);
  fireEvent.change(input, { target: { value: "Ad" } });
  await screen.findByRole("option", { name: /Ada/ });
  fireEvent.keyDown(input, { key: "ArrowDown" });
  fireEvent.keyDown(input, { key: "Enter" });
  fireEvent.change(screen.getByLabelText("GP"), { target: { value: "3" } });
  fireEvent.click(screen.getByText("Review transfer"));
  await screen.findByText("Ada");
  expect(commands).toHaveLength(0);
  fireEvent.click(screen.getByText("Confirm transfer"));
  await waitFor(() =>
    expect(screen.getByLabelText("Current balance").textContent).toContain("5"),
  );
  expect(screen.getAllByLabelText("Transfer coins")).toHaveLength(1);
  expect(commands).toHaveLength(1);
  expect(commands[0]).toMatchObject({
    accountId: "wallet",
    sourceId: "wallet",
    sourceRevision: 2,
    destinationId: code,
    destinationName: "Ada",
    coins: { pp: 0, gp: 3, sp: 0, cp: 0 },
  });
  expect(commands[0].commandId).toBeTruthy();
  expect((await screen.findByText(/Reference operatio/)).textContent).toContain(
    "Ada",
  );
  fireEvent.click(screen.getByText("Done"));
  expect(screen.queryByLabelText("Transfer coins")).toBeNull();
  fireEvent.click(
    await screen.findByRole("button", { name: "Transfer to other PC" }),
  );
  expect(screen.getAllByLabelText("Transfer coins")).toHaveLength(1);
  expect(screen.getByText(/Available ·/).textContent).toContain("5 gp");
  expect(screen.queryByText("Confirm transfer")).toBeNull();
  expect(commands).toHaveLength(1);
});

it("keeps approval distinct from payment and supports partial payments in the wallet", async () => {
  const { Obligations } = await import("../src/components/Obligations");
  const balance = { pp: 0, gp: 10, sp: 0, cp: 0 };
  const pending = {
    id: "bill",
    owed: true,
    party: "Ada",
    description: "Wagon",
    requested: balance,
    remaining: balance,
    status: "pending" as const,
    revision: 0,
    createdAt: new Date().toISOString(),
    dueDate: null,
    scheduledFor: null,
  };
  const list = vi
    .fn()
    .mockResolvedValueOnce({
      page: 0,
      more: false,
      canSchedule: true,
      items: [pending],
    })
    .mockResolvedValue({
      page: 0,
      more: false,
      canSchedule: true,
      items: [{ ...pending, status: "open", revision: 1 }],
    });
  const act = vi.fn().mockResolvedValue(true);
  const requests = { count: 1, list, act, history: vi.fn() };
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const panel = () => (
    <Obligations
      payments={{
        purse: {
          id: "purse",
          kind: "character",
          entityId: "pc",
          slot: "primary",
          label: "",
          revision: 2,
          balance,
        },
        send: vi.fn(),
        resolve: vi.fn(),
        ledger: vi.fn(),
      }}
      requests={requests}
      accounts={[]}
      recipients={[]}
      busy={false}
      error=""
    />
  );
  const view = render(panel());
  fireEvent.click(screen.getByText(/Payment requests/));
  fireEvent.click(await screen.findByText("Approve"));
  expect(act).toHaveBeenCalledWith({
    kind: "approve",
    revision: 0,
    obligationId: "bill",
  });
  view.rerender(panel());
  fireEvent.click(await screen.findByText("Pay"));
  fireEvent.change(screen.getByLabelText("GP"), { target: { value: "4" } });
  fireEvent.click(screen.getByText("Review payment"));
  expect(act).toHaveBeenLastCalledWith({
    kind: "pay",
    revision: 1,
    obligationId: "bill",
    coins: { ...balance, gp: 4 },
    party: "Ada",
    sourceId: "purse",
    sourceRevision: 2,
  });
});

it("classifies a manual entry and searches full history without changing the first page", async () => {
  vi.stubEnv("VITE_DEMO_MODE", "false");
  vi.stubEnv("VITE_API_BACKEND", "d1");
  vi.stubEnv("VITE_API_URL", "http://127.0.0.1:8788");
  vi.stubEnv("VITE_DATABASE_WALLET", "true");
  vi.resetModules();
  const { FullLedgerModal, TransactionModal } =
    await import("../src/components/WalletViews");
  const save = vi.fn();
  const form = render(
    <TransactionModal
      mode="expense"
      characterName="Ada"
      onSave={save}
      onClose={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByLabelText("Expense"), {
    target: { value: "Ferryman" },
  });
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "3" } });
  fireEvent.change(screen.getByLabelText("Category"), {
    target: { value: "travel" },
  });
  fireEvent.click(screen.getByText("Save to Ledger"));
  expect(save).toHaveBeenCalledWith(
    "Ferryman",
    3,
    "gp",
    "expense",
    "",
    undefined,
    "travel",
  );
  form.unmount();
  const row = {
    id: 1,
    label: "Recent",
    timestamp: "2026-01-01",
    kind: "income" as const,
    coins: { pp: 0, gp: 1, sp: 0, cp: 0 },
  };
  const search = vi.fn().mockResolvedValue({
    total: 1,
    transactions: [
      {
        ...row,
        label: "Old gift",
        trace: {
          origin: "manual",
          category: "gift",
          initiator: "player",
          sequence: 1,
          operationId: "linked-receipt",
          postedAt: row.timestamp,
        },
      },
    ],
  });
  render(
    <FullLedgerModal
      transactions={[row]}
      history={{
        total: 55,
        pageSize: 50,
        key: "current",
        load: vi.fn(),
        search,
        refresh: vi.fn(),
        canReverseTransfer: () => true,
      }}
      onClose={vi.fn()}
      onDelete={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByLabelText("Search ledger"), {
    target: { value: "Old" },
  });
  fireEvent.change(screen.getByLabelText("Filter by category"), {
    target: { value: "gift" },
  });
  fireEvent.click(screen.getByText("Search"));
  await screen.findByText("Old gift");
  expect(search).toHaveBeenCalledWith(0, { query: "Old", category: "gift" });
  expect(screen.queryByText("Older")).toBeNull();
  expect(screen.queryByText(/linked-receipt/)).toBeNull();
  fireEvent.click(screen.getByText("Old gift"));
  fireEvent.click(screen.getByText(/Gift.*Manual.*Player/));
  expect(await screen.findByText(/linked-receipt/)).toBeTruthy();
  fireEvent.click(screen.getByText("Clear"));
  await screen.findByText("Recent");
});

it("reviews wallets in Administration and confirms an adjustment for the displayed character only", async () => {
  vi.stubEnv("VITE_DEMO_MODE", "false");
  vi.stubEnv("VITE_API_BACKEND", "d1");
  vi.stubEnv("VITE_API_URL", "http://127.0.0.1:8788");
  vi.stubEnv("VITE_DATABASE_WALLET", "true");
  vi.resetModules();
  const { appStorage } = await import("../src/app/storage");
  appStorage.setItem("pcm-session-token", "dm");
  const { DmWallets } = await import("../src/components/DmWallets");

  const balance = { pp: 0, gp: 10, sp: 0, cp: 0 };
  const summary = {
    name: "Ada",
    characterId: "ada",
    playerName: "Lee",
    playerId: "lee",
    treasuries: [],
    openObligations: 0,
    version: 1,
    total: 1,
    balance,
    accountId: "purse",
  };
  const tx = {
    id: 1,
    transactionId: "id1",
    timestamp: "2026-08-01T00:00:00Z",
    label: "Adventure reward",
    coins: balance,
    kind: "income",
  };
  const requests: Record<string, unknown>[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_, options) => {
    const body = JSON.parse(String(options?.body));
    requests.push(body);
    if (body.action === "finance.wallets")
      return Response.json({ ok: true, wallets: [summary] });
    const posting = body.action === "finance.post";
    const version = posting ? 2 : 1;
    const next = { ...balance, gp: posting ? 13 : 10 };
    const transactions = posting
      ? [
          {
            ...tx,
            id: 2,
            transactionId: "id2",
            coins: { ...balance, gp: 3 },
            label: "DM adjustment",
          },
          tx,
        ]
      : [tx];
    return Response.json({
      ok: true,
      accountId: "purse",
      characterId: "ada",
      version,
      page: 0,
      pageSize: 50,
      total: transactions.length,
      transactions,
      balance: next,
      treasuries: {},
      accounts: [
        {
          id: "purse",
          kind: "character",
          entityId: "ada",
          balance: next,
          revision: version + 1,
          slot: "primary",
        },
      ],
      recurringExpenses: [],
    });
  });
  const change = vi.fn();
  const confirm = vi
    .spyOn(window, "confirm")
    .mockReturnValueOnce(false)
    .mockReturnValue(true);
  render(<DmWallets onChange={change} />);
  fireEvent.click(await screen.findByText("View ledger"));
  await screen.findByText("Adventure reward");
  expect(screen.queryByText("Reverse")).toBeNull();
  expect(requests.map((r) => r.action)).toEqual([
    "finance.wallets",
    "finance.history",
  ]);
  expect(requests[0].commandId).toBeUndefined();
  fireEvent.click(screen.getByLabelText("Close full ledger"));
  fireEvent.click(screen.getByText("Adjust"));
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "3" } });
  fireEvent.change(screen.getByLabelText("Reason visible to player"), {
    target: { value: "Share of treasure" },
  });
  fireEvent.click(screen.getByText("Review adjustment"));
  expect(confirm).toHaveBeenCalledWith(
    expect.stringContaining("Add 3 gp to Ada (Lee)"),
  );
  expect(requests).toHaveLength(2);
  fireEvent.click(screen.getByText("Review adjustment"));
  await screen.findByText(/Adjustment recorded for Ada/);
  expect(screen.getByText(/13 gp/)).toBeTruthy();
  expect(change).toHaveBeenCalledWith(
    expect.objectContaining({
      characterId: "ada",
      balance: { ...balance, gp: 13 },
    }),
  );
  expect(requests[2]).toMatchObject({
    action: "finance.post",
    kind: "adjust",
    amount: 3,
    coin: "gp",
    reason: "Share of treasure",
    accountId: "purse",
    version: 1,
    ownerId: "lee",
    characterId: "ada",
    commandId: expect.any(String),
  });
});
