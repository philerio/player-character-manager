import type { LedgerFilter } from "../../shared/ledger";
import type {
  ObligationList,
  ObligationHistory,
} from "../../shared/obligations";
import { useEffect, useMemo, useState, useRef } from "react";
import { getSessionToken, postSheetAction } from "../google-sheets-api";
import { type CoinType, formatLedgerDate } from "./core";
import { readLegacyWallet, type Transaction } from "./wallet";
import { downloadWalletTransfer, readWalletTransfer } from "./walletTransfer";
import type { useLegacyWallet } from "./useLegacyWallet";
import {
  permitsTransfer,
  type AccountSummary,
  type PaymentRecipient,
  type TransferRequest,
  type GrantPermission,
  type TreasuryAccess,
} from "../../shared/accounts";
import type { WalletBook } from "../../shared/campaign";
export type { WalletBook } from "../../shared/campaign";
import type {
  AccessChange,
  ObligationChange,
  WalletChange,
} from "../../shared/apiTypes";
type Change =
  | WalletChange
  | { access: AccessChange }
  | { obligation: ObligationChange }
  | { transfer: TransferRequest };

function sendWalletChange(
  target: Pick<WalletBook, "characterId" | "accountId" | "version">,
  change: Change,
) {
  if ("access" in change)
    return postSheetAction("finance.access", { ...change.access, ...target });
  if ("obligation" in change)
    return postSheetAction("finance.obligation", {
      ...change.obligation,
      ...target,
    });
  if ("transfer" in change)
    return postSheetAction("finance.transfer", {
      ...change.transfer,
      ...target,
    });
  return postSheetAction("finance.post", { ...change, ...target });
}

type Wallet = ReturnType<typeof useLegacyWallet>;
function display(t: Transaction) {
  return { ...t, timestamp: formatLedgerDate(t.timestamp) || t.timestamp };
}
export type LedgerHistory = {
  correct?: (
    change: import("../../shared/apiTypes").WalletCorrection,
  ) => Promise<boolean>;
  key: string;
  total: number;
  pageSize: number;
  load: (page: number) => Promise<Transaction[]>;
  search?: (
    page: number,
    filter: LedgerFilter,
  ) => Promise<{ total: number; transactions: Transaction[] }>;
  refresh: () => void;
  canReverseTransfer: (tx: Transaction) => boolean;
};
export type TreasuryPage = {
  total: number;
  pageSize: number;
  transactions: Transaction[];
};
export type Requests = {
  count: number;
  list: (page: number, closed: boolean) => Promise<ObligationList>;
  history: (obligationId: string, page: number) => Promise<ObligationHistory>;
  act: (change: ObligationChange) => Promise<boolean>;
};
export type Payments = {
  requests?: Requests;
  purse: AccountSummary;
  resolve: (
    target: { code: string } | { recipientCharacterId: string },
  ) => Promise<PaymentRecipient>;
  send: (request: TransferRequest) => Promise<string>;
  ledger: (
    treasuryAccountId: string,
    revision: number,
    page: number,
    filter?: LedgerFilter,
  ) => Promise<TreasuryPage>;
};
export type TreasuryControls = {
  acceptAdjustment?: (result: WalletBook) => void;
  payments?: Payments;
  history: LedgerHistory;
  accounts: (AccountSummary & { access: TreasuryAccess })[];
  setAccess: (
    treasuryAccountId: string,
    accessRevision: number,
    granteeId: string,
    permission: GrantPermission,
  ) => Promise<void>;
  transfer: (
    kind: "deposit" | "withdraw",
    territoryId: string,
    label: string,
    amount: number,
    coin: CoinType,
  ) => Promise<void>;
  exportLegacy?: () => void;
};
const ignore = () => {};
export function useDatabaseWallet(
  getContext: Parameters<typeof useLegacyWallet>[0],
  id = "",
  collect = true,
): Wallet & { treasury?: TreasuryControls } {
  const session = getSessionToken();
  const [snapshot, setSnapshot] = useState<{
    session: string;
    book: WalletBook;
  }>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [retry, refresh] = useState(0);
  const [failure, setFailure] = useState("");
  const generation = useRef(0);
  const inFlight = useRef(false);
  const writes = useRef(0);
  const book =
    snapshot?.session === session && snapshot.book.characterId === id
      ? snapshot.book
      : undefined;
  const reload = () => refresh((x) => x + 1);
  const legacy = useRef<ReturnType<typeof readLegacyWallet>>(null);
  useEffect(() => {
    const token = ++generation.current;
    inFlight.current = false;
    setSaving(false);
    setSnapshot(undefined);
    setFailure("");
    setError("");
    if (!id || !session) return;
    legacy.current = readLegacyWallet(id);
    const current = () =>
      generation.current === token &&
      session === getSessionToken() &&
      id === getContext().selectedCharacterIdRef.current;
    let reading = false;
    async function read(event?: Event) {
      const notice = event?.type === "pcm-wallet-changed";
      if (notice && (event as CustomEvent).detail !== id) return;
      if (reading || inFlight.current || !current()) return;
      reading = true;
      const before = writes.current;
      setLoading(true);
      try {
        const result =
          notice || event?.type === "pcm-travel-changed"
            ? await postSheetAction("finance.snapshot", { characterId: id })
            : await postSheetAction("finance.open", {
                collect,
                characterId: id,
              });
        if (current() && !inFlight.current && before === writes.current)
          setSnapshot((prev) =>
            prev?.session === session &&
            prev.book.characterId === id &&
            prev.book.version > result.version
              ? prev
              : { session, book: result },
          );
        if (current() && before === writes.current) setFailure("");
      } catch (e) {
        if (current() && !inFlight.current && before === writes.current) {
          setSnapshot(undefined);
          setFailure(e instanceof Error ? e.message : "Wallet unavailable.");
        }
      } finally {
        reading = false;
        if (current()) setLoading(false);
      }
    }
    void read();
    window.addEventListener("focus", read);
    window.addEventListener("pcm-wallet-changed", read);
    window.addEventListener("pcm-travel-changed", read);
    window.addEventListener("online", read);
    return () => {
      generation.current++;
      window.removeEventListener("focus", read);
      window.removeEventListener("pcm-wallet-changed", read);
      window.removeEventListener("pcm-travel-changed", read);
      window.removeEventListener("online", read);
    };
  }, [id, session, retry, collect]);
  async function post(
    change: Change,
    close = false,
    confirmed?: (id: string) => void,
    saved?: () => void,
  ) {
    const ctx = getContext();
    if (
      inFlight.current ||
      !book ||
      ctx.selectedCharacterIdRef.current !== id ||
      getSessionToken() !== session
    )
      return;
    const token = generation.current;
    const current = () =>
      token === generation.current &&
      ctx.selectedCharacterIdRef.current === id &&
      session === getSessionToken();
    writes.current++;
    inFlight.current = true;
    setSaving(true);
    setError("");
    try {
      const target = {
        characterId: id,
        accountId: book.accountId,
        version: book.version,
      };
      const result = await sendWalletChange(target, change);
      if (!current()) return;
      setSnapshot({ session, book: result });
      saved?.();
      if (result.transferId) confirmed?.(result.transferId);
      if (result.obligationId) confirmed?.(result.obligationId);
      if (close) {
        ctx.setModal(null);
        ctx.setSection("wallet");
      }
    } catch (e) {
      if (!current()) return;
      const message =
        e instanceof Error ? e.message : "Unable to confirm wallet change.";
      setError(
        "access" in change || "obligation" in change
          ? message
          : message + " Check the database ledger before retrying.",
      );
      ctx.setModal(null);
      try {
        const latest = await postSheetAction("finance.snapshot", {
          accountId: book.accountId,
          characterId: id,
        });
        if (current()) setSnapshot({ session, book: latest });
      } catch {
        if (current()) {
          setSnapshot(undefined);
          setFailure(
            "Could not verify the current wallet. Reconnect and refresh.",
          );
        }
      }
    } finally {
      if (current()) {
        inFlight.current = false;
        setSaving(false);
      }
    }
  }
  async function fetchPage(page: number, filter?: LedgerFilter) {
    const token = generation.current;
    const current = () =>
      token === generation.current &&
      getSessionToken() === session &&
      getContext().selectedCharacterIdRef.current === id;
    if (!book || !current()) throw Error("Wallet unavailable.");
    if (!page && !filter) return book;
    const result = await postSheetAction("finance.history", {
      characterId: id,
      accountId: book.accountId,
      version: book.version,
      page,
      filter,
    });
    if (
      !current() ||
      result.accountId !== book.accountId ||
      result.version !== book.version ||
      (!filter && result.total !== book.total) ||
      result.page !== page ||
      result.pageSize !== book.pageSize
    )
      throw Error("Wallet changed. Refresh and try again.");
    return result;
  }
  const old = legacy.current?.characterId === id ? legacy.current : null;
  const transactions = useMemo(
    () => book?.transactions.map(display) ?? [],
    [book?.transactions],
  );
  // Older controllers still populate local drafts. These setters intentionally
  // cannot replace a database response with a cached bootstrap or local draft.
  const walletLoadedCharacterIdRef = useRef("");
  walletLoadedCharacterIdRef.current = book ? id : "";
  return {
    walletLoadedCharacterIdRef,
    setPlatinum: ignore,
    setGold: ignore,
    setSilver: ignore,
    setCopper: ignore,
    setTransactions: ignore,
    setRecurringExpenses: ignore,
    platinum: book?.balance.pp ?? 0,
    gold: book?.balance.gp ?? 0,
    silver: book?.balance.sp ?? 0,
    copper: book?.balance.cp ?? 0,
    transactions,
    recurringExpenses: book?.recurringExpenses ?? [],
    walletRecovering: loading,
    walletRecoveryError: failure,
    walletBackupConflict: false,
    retryWalletRecovery: reload,
    walletBackupBusy: saving ? "backup" : "",
    setWalletBackupBusy: ignore,
    walletBackupMessage: saving
      ? "Saving to database…"
      : book?.recurringWaiting
        ? "More recurring expenses are due. Refresh the wallet to continue before scheduled debt payments."
        : book?.obligationWaiting
          ? "A scheduled obligation is waiting. Check your balance and payment requests."
          : book?.unpaid
            ? "A scheduled payment is waiting for funds."
            : "",
    walletBackupError: error,
    setWalletBackupError: setError,
    setWalletBackupMessage: ignore,
    backUpCurrentWallet: async () => reload(),
    restoreCurrentWalletBackup: async () => reload(),
    applySystemWalletTransactionLocally: () => reload(),
    recordTransaction: (label, amount, coin, kind, note, schedule, category) =>
      post(
        schedule
          ? {
              kind: "schedule",
              label,
              amount,
              coin,
              note,
              ...schedule,
              category,
            }
          : { kind, label, amount, coin, note, category },
        true,
      ),
    recordPurchase: (item, quantity, note) =>
      post(
        {
          kind: "purchase",
          itemId: item.id,
          quantity,
          amount: item.amount * quantity,
          coin: item.coin,
          note,
        },
        true,
      ),
    deleteWalletTransaction: (t) => post({ kind: "reverse", id: t.id }),
    cancelSchedule: (scheduleId) => post({ kind: "cancel", scheduleId }),
    updateSchedule: (scheduleId, input) =>
      post({ kind: "schedule", scheduleId, ...input }),
    exportCurrentWallet: async () => {
      if (!book) return;
      const token = generation.current;
      try {
        setError("");
        const transactions: Transaction[] = [];
        for (let page = 0; page * book.pageSize < book.total; page++) {
          const rows = (await fetchPage(page)).transactions;
          for (const { runningBalance, reversed, ...tx } of rows)
            transactions.push(tx);
        }
        if (
          token === generation.current &&
          getSessionToken() === session &&
          getContext().selectedCharacterIdRef.current === id
        )
          downloadWalletTransfer({
            characterId: id,
            transactions,
            recurringExpenses: book.recurringExpenses,
          });
      } catch (e) {
        if (token === generation.current)
          setError(e instanceof Error ? e.message : "Wallet export failed.");
      }
    },
    importWalletFile: async (file) => {
      if (!book) return;
      try {
        if (
          book.version !== 0 ||
          book.transactions.length ||
          book.recurringExpenses.length
        )
          throw Error(
            "Imports require an empty database wallet. Export both ledgers for comparison.",
          );

        const wallet = readWalletTransfer(JSON.parse(await file.text()), id);
        if (
          getContext().selectedCharacterIdRef.current === id &&
          window.confirm(
            "Import " +
              wallet.transactions.length +
              " entries and " +
              wallet.recurringExpenses.length +
              " schedules into this empty database wallet?",
          )
        )
          await post({ kind: "import", ...wallet });
      } catch (e) {
        setError(e instanceof Error ? e.message : "Invalid wallet file.");
      }
    },
    treasury: book
      ? {
          // A second finance.open would run schedules for a DM-owned purse.
          // Use the confirmed posting response if this is still the same wallet.
          acceptAdjustment: (result) => {
            if (
              getSessionToken() !== session ||
              getContext().selectedCharacterIdRef.current !== id ||
              result.characterId !== id ||
              result.accountId !== book.accountId ||
              result.page !== 0
            )
              return;
            setSnapshot((previous) =>
              previous?.session === session &&
              previous.book.accountId === result.accountId &&
              previous.book.version < result.version
                ? { session, book: result }
                : previous,
            );
          },
          payments: {
            requests: {
              count: book.openObligations ?? 0,
              list: (page, closed) =>
                postSheetAction("finance.obligations", {
                  characterId: id,
                  page,
                  closed,
                }),
              history: (obligationId, page) =>
                postSheetAction("finance.obligations", {
                  characterId: id,
                  obligationId,
                  page,
                }),
              act: async (change) => {
                let success = false;
                await post({ obligation: change }, false, () => {
                  success = true;
                });
                return success;
              },
            },
            purse: book.accounts.find((a) => a.id === book.accountId)!,
            resolve: async (target) =>
              (
                await postSheetAction("finance.recipient", {
                  characterId: id,
                  ...target,
                })
              ).recipient,
            send: async (request) => {
              let receipt = "";
              await post({ transfer: request }, false, (value) => {
                receipt = value;
              });
              return receipt;
            },
            ledger: (treasuryAccountId, revision, page, filter) =>
              postSheetAction("finance.treasuryHistory", {
                characterId: id,
                treasuryAccountId,
                filter,
                revision,
                page,
              }),
          },
          history: {
            correct: async (change) => {
              let done = false;
              await post(change, false, undefined, () => {
                done = true;
              });
              return done;
            },
            key: book.accountId + ":" + book.version,
            total: book.total,
            pageSize: book.pageSize,
            load: async (page) =>
              (await fetchPage(page)).transactions.map(display),
            search: async (page, filter) => {
              const result = await fetchPage(page, filter);
              return {
                total: result.total,
                transactions: result.transactions.map(display),
              };
            },
            refresh: reload,
            canReverseTransfer: (tx) =>
              !tx.treasuryId ||
              permitsTransfer(
                book.accounts.find(
                  (a) => a.kind === "territory" && a.entityId === tx.treasuryId,
                )?.access?.permission,
                tx.kind === "income" ? "deposit" : "withdraw",
              ),
          },
          accounts: book.accounts.filter(
            (a): a is AccountSummary & { access: TreasuryAccess } =>
              a.kind === "territory" && !!a.access,
          ),
          setAccess: (
            treasuryAccountId,
            accessRevision,
            granteeId,
            permission,
          ) =>
            post({
              access: {
                treasuryAccountId,
                accessRevision,
                granteeId,
                permission,
              },
            }),
          transfer: (kind, territoryId, label, amount, coin) =>
            post({
              kind,
              territoryId,
              label,
              amount,
              coin,
              counterpartyId: book.accounts?.find(
                (a) => a.kind === "territory" && a.entityId === territoryId,
              )?.id,
            }),
          exportLegacy:
            old && (old.transactions.length || old.recurringExpenses.length)
              ? () => downloadWalletTransfer(old)
              : undefined,
        }
      : undefined,
  };
}
