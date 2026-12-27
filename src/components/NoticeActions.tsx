import { useEffect, useRef, useState } from "react";
import type {
  NoticeStatus,
  NoticeQuery,
  MailIdentity,
} from "../../shared/mail";
import type { CharacterSheet } from "../../shared/characterSheet";
import type { WalletBook } from "../../shared/campaign";
import type { AccountSummary, TreasuryAccess } from "../../shared/accounts";
import type { ObligationChange } from "../../shared/apiTypes";
import { captureSession, checkCharacter } from "../app/services/campaign";
import { reviewSheet } from "../app/services/characterSheet";
import { errorMessage } from "../app/errors";
import { postSheetAction, readCharacterSheet } from "../google-sheets-api";
import { deferredViews } from "./deferredViews";
import "./NoticeActions.css";

const Training = deferredViews(
  "training",
  () => import("./TrainingPanel"),
).view((m) => m.TrainingPanel);
const Review = deferredViews(
  "sheet review",
  () => import("./SheetReview"),
).view((m) => m.ReviewPanel);
const Bill = deferredViews(
  "payment controls",
  () => import("./ObligationDetails"),
).view((m) => m.ObligationItem);
const courses = {
  pending: "Awaiting DM approval",
  active: "In training",
  completed: "Training completed",
  canceled: "Training canceled",
  withdrawn: "Request withdrawn",
  declined: "Training declined",
};
const debts = {
  pending: "Payment requested",
  open: "Balance outstanding",
  rejected: "Request declined",
  cancelled: "Request withdrawn",
  released: "Balance forgiven",
  settled: "Paid in full",
};
type Props = NoticeQuery & {
  identity: MailIdentity;
  dm: boolean;
  refresh: number;
  refreshAll: () => void;
};
type Detail = {
  status: NoticeStatus;
  sheet?: CharacterSheet;
  wallet?: WalletBook;
};

async function loadNotice({
  messageId,
  threadId,
  identity,
  dm,
}: Props): Promise<Detail> {
  const session = captureSession();
  const { status } = await postSheetAction("mail.notice", {
    messageId,
    threadId,
  });
  session.check();
  if (status.kind === "info") return { status };
  const { characterId } = status;
  const student =
    identity.voice === "character" && identity.characterId === characterId;
  const master = identity.voice === "dm" && dm;
  if (
    !(status.kind === "review"
      ? master
      : status.kind === "training"
        ? master || student
        : student)
  )
    throw Error("This action is unavailable for this recipient.");
  const bill =
    status.kind === "training" || status.kind === "bill"
      ? status.bill
      : undefined;
  const needWallet =
    student && bill && (bill.status === "open" || bill.status === "pending");
  const needSheet =
    status.kind === "review" ||
    status.kind === "xp" ||
    (status.kind === "training" &&
      (status.state === "pending" ||
        status.state === "active" ||
        (master && bill?.status === "open")));
  const [wallet, sheet] = await Promise.all([
    needWallet
      ? postSheetAction("finance.snapshot", { characterId })
      : undefined,
    needSheet ? readCharacterSheet(characterId, true) : undefined,
  ]);
  session.check();
  if (sheet) checkCharacter(characterId, sheet);
  if (wallet) checkCharacter(characterId, wallet);
  return { status, wallet, sheet };
}

export function NoticeActions(props: Props) {
  const { messageId, threadId, identity, refresh, refreshAll } = props;
  const [detail, set] = useState<Detail>();
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [result, tell] = useState("");
  const [retry, reload] = useState(0);
  const lock = useRef(false);
  const generation = useRef(0);
  useEffect(() => {
    const token = ++generation.current;
    const session = captureSession();
    void loadNotice(props).then(
      (value) => {
        if (token === generation.current && session.current()) {
          set(value);
          fail("");
        }
      },
      (e) => {
        if (token === generation.current && session.current()) {
          set(undefined);
          fail(errorMessage(e, "Could not check this notice."));
        }
      },
    );
    return () => {
      generation.current++;
    };
  }, [messageId, threadId, identity.voice, props.dm, refresh, retry]);
  function refreshStatus(message = "") {
    generation.current++;
    set(undefined);
    fail("");
    tell(message);
    reload((n) => n + 1);
  }
  function changed(characterId: string, message: string) {
    window.dispatchEvent(
      new CustomEvent("pcm-wallet-changed", { detail: characterId }),
    );
    refreshStatus(message);
    refreshAll();
  }
  async function save(
    write: () => Promise<void>,
    message: string,
    walletId?: string,
  ) {
    if (lock.current) return false;
    lock.current = true;
    wait(true);
    const session = captureSession();
    try {
      await write();
      session.check();
      if (walletId) changed(walletId, message);
      else {
        refreshStatus(message);
        refreshAll();
      }
      return true;
    } catch (e) {
      if (session.current()) {
        generation.current++;
        set(undefined);
        tell("");
        fail(errorMessage(e, "Check the saved record before trying again."));
      }
      return false;
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  const { status, sheet, wallet } = detail ?? {};
  if (status?.kind === "info" && !status.label) return null;
  const master = identity.voice === "dm";
  const bill =
    status?.kind === "bill" || status?.kind === "training"
      ? status.bill
      : undefined;
  const purse = wallet?.accounts.find((a) => a.id === wallet.accountId);
  const pay = async (change: ObligationChange) => {
    if (
      !wallet ||
      !bill ||
      change.kind === "request" ||
      change.obligationId !== bill.id ||
      change.revision !== bill.revision
    )
      return false;
    const { characterId, version, accountId } = wallet;
    return save(
      async () => {
        const saved = await postSheetAction("finance.obligation", {
          characterId,
          version,
          accountId,
          ...change,
        });
        checkCharacter(characterId, saved);
        if (saved.obligationId !== bill.id)
          throw Error("Check the payment record.");
      },
      change.kind === "pay"
        ? "Payment recorded."
        : change.kind === "approve"
          ? "Request accepted. No coins moved."
          : "Decision saved.",
      characterId,
    );
  };
  return (
    <section className="notice-current" aria-label="Current status">
      <div className="notice-heading">
        <strong>Current status</strong>
        <button type="button" disabled={busy} onClick={() => refreshStatus()}>
          Refresh status
        </button>
      </div>
      {(result || busy) && <p role="status">{busy ? "Saving…" : result}</p>}
      {error ? (
        <p role="alert">{error}</p>
      ) : !status ? (
        <p role="status">Checking the record…</p>
      ) : (
        <>
          {status.kind === "info" && <p>{status.label}</p>}
          {status.kind === "training" && (
            <p>
              <b>{courses[status.state]}</b>
              {status.day && " · Completion " + status.day}
              {master && sheet && " · " + sheet.name}
            </p>
          )}
          {sheet && status.kind === "review" && (
            <Review
              key={status.through}
              sheet={sheet}
              dm={master}
              editing={false}
              disabled={busy}
              noticeThrough={status.through}
              save={(decision, details) =>
                save(async () => {
                  await reviewSheet(sheet, decision, details);
                }, "Review saved.")
              }
            />
          )}
          {sheet && (status.kind === "xp" || status.kind === "training") && (
            <Training
              key={
                sheet.revision +
                ":" +
                (status.kind === "xp"
                  ? "xp"
                  : status.state + ":" + bill?.revision)
              }
              sheet={sheet}
              dm={master}
              disabled={busy}
              focus={
                status.kind === "xp"
                  ? { kind: "xp" }
                  : { kind: "course", id: status.courseId, billId: bill?.id }
              }
              reload={() => changed(sheet.characterId, "Training updated.")}
            />
          )}
          {bill && !wallet && !(master && sheet && bill.status === "open") && (
            <p>
              {bill.training ? "Training fee · " : ""}
              {debts[bill.status]}
            </p>
          )}
          {wallet && bill && purse && (
            <div className="obligations notice-bill">
              <Bill
                key={bill.id + ":" + bill.revision + ":" + wallet.version}
                inlineConfirm
                item={bill}
                canSchedule={bill.owed}
                busy={busy}
                requests={{
                  act: pay,
                  history: (obligationId, page) =>
                    postSheetAction("finance.obligations", {
                      characterId: wallet.characterId,
                      obligationId,
                      page,
                    }),
                }}
                payments={{ purse }}
                accounts={wallet.accounts.filter(
                  (a): a is AccountSummary & { access: TreasuryAccess } =>
                    a.kind === "territory" && !!a.access,
                )}
              />
            </div>
          )}
          {wallet && !purse && (
            <p role="alert">
              Wallet unavailable. Refresh status before continuing.
            </p>
          )}
        </>
      )}
    </section>
  );
}
