import { acceptsDelivery } from "../../shared/accounts";
import {CategoryField} from "./LedgerTools";
import {TransactionRow,Transactions} from "./Transactions";
import {type Transaction} from "../app/wallet";
import "./Wallet.css";
import {PurseCoins, WalletCoin} from "./WalletCoin";
import { Obligations } from "./Obligations";
import { BusinessAccounts } from "./BusinessAccounts";
import { deferredViews } from "./deferredViews";
import {ArrowLeftRight,Landmark,Plus, ReceiptText,ScrollText,X,Upload,Wallet,ChevronRight} from "lucide-react";
import {FormEvent,useRef,useState} from "react";
import { type SheetRecurringExpense, type SheetRetainer } from "../google-sheets-api";
import { type CoinType, formatCalendarDate } from "../app/core";
import { localCalendarDate } from "../app/workbook";
import { databaseWallet } from "../app/runtime";
import { Treasury, type DelegateOption } from "./Treasury";
import type { TreasuryControls } from "../app/useDatabaseWallet";

const TransferPanel = deferredViews("transfer", () => import("./TransferPanel")).view(
  (module) => module.TransferPanel,
);

export function WalletView({
  timeLocked,
  treasury, delegates, purseName, recipients,
  platinum,
  gold,
  silver,
  copper,
  coinWeight,
  transactions,
  onAction,
  onSeeFullLedger,
  onManageRecurringExpenses,
  backupEnabled,
  backupBusy,
  backupMessage,
  backupError,
  onBackup,
  onRestore,
  transferEnabled,
  walletReady,
  walletRecovering,
  walletRecoveryError,
  backupConflict,
  onRetryWallet,
  restoreEnabled,
  onExport,
  onImport,
}: {
  treasury?: TreasuryControls;
  timeLocked?: boolean;
  delegates?: DelegateOption[];
  purseName?: string;
  recipients?: DelegateOption[];
  platinum: number;
  gold: number;
  silver: number;
  copper: number;
  coinWeight: string;
  transactions: Transaction[];
  onAction: (action: "funds" | "expense") => void;
  onSeeFullLedger: () => void;
  onManageRecurringExpenses: () => void;
  backupEnabled: boolean;
  backupBusy: "backup" | "restore" | "import" | "";
  backupMessage: string;
  backupError: string;
  onBackup: () => Promise<void>;
  onRestore: () => Promise<void>;
  transferEnabled: boolean;
  walletReady: boolean;
  walletRecovering: boolean;
  walletRecoveryError: string;
  backupConflict: boolean;
  onRetryWallet: () => void;
  restoreEnabled: boolean;
  onExport: () => void;
  onImport: (file: File) => Promise<void>;
}) {
 const [transferring,showTransfer]=useState<"pc"|"treasury">();
 const destinations=treasury?.accounts.filter(a=>acceptsDelivery(a.access)) ?? [];
 const onPerson=treasury?.payments?.purse.onPerson;
 const weight=onPerson?((onPerson.pp+onPerson.gp+onPerson.sp+onPerson.cp)/10).toFixed(1):coinWeight;
 const [ledger,view]=useState<{transaction?:number;account?:string}>();
 const walletFileInput=useRef<HTMLInputElement>(null);
 const coins={pp:platinum,gp:gold,sp:silver,cp:copper};
 const locked=timeLocked||!!backupBusy||walletRecovering;
 if(walletReady&&transferring&&treasury?.payments)return <TransferPanel key={treasury.payments.purse.id+transferring} treasuries={transferring==="treasury"?destinations:undefined} payments={treasury.payments} purseName={purseName||"Character"} busy={locked} error={backupError} close={()=>showTransfer(undefined)}/>;
 if(walletReady&&ledger!==undefined)return <Transactions initial={ledger.transaction} initialAccount={ledger.account} name={purseName} transactions={transactions} treasury={treasury} history={treasury?.history} locked={locked} error={backupError} close={()=>view(undefined)}/>;
 return <div className="wallet-page">
 <header className="wallet-title"><h1>Wallet</h1><p>{purseName}</p></header>
      {!walletReady && <section className="ornamental-card" aria-label="Wallet status">
        <h2>{walletRecovering ? "Loading wallet…" : "Wallet unavailable"}</h2>
        <p role={walletRecoveryError ? "alert" : "status"}>{walletRecoveryError || (databaseWallet ? "Reading this character’s ledger from the database." : "Recovering this character's saved wallet before enabling edits. You can also import a wallet file.")}</p>
        {!walletRecovering && <button onClick={onRetryWallet}>Retry loading wallet</button>}
</section>}
{walletReady&&<div className="wallet-home"><section className="wallet-hero" aria-label="Current balance">
 <div className="wallet-purse">
 <div><strong><Wallet size={19}/>Available Purse</strong><span>{weight} lb{onPerson?" on you":""}</span></div>
 <PurseCoins coins={coins}/>
 </div>
 <div className="wallet-actions">
 <button disabled={locked} onClick={()=>onAction("funds")}><Plus size={17}/>Add funds</button>
 <button disabled={locked} onClick={()=>onAction("expense")}><ReceiptText size={17}/>Record expense</button>
 {treasury?.payments&&<button className="wallet-solid" disabled={locked} onClick={()=>showTransfer("pc")}><ArrowLeftRight size={17}/>Transfer to other PC</button>}
 {treasury?.payments&&destinations.length>0&&<button className="wallet-solid" disabled={locked} onClick={()=>showTransfer("treasury")}><Landmark size={17}/>Transfer to treasury</button>}
 </div></section>
 <section className="wallet-recent">
 <div><h2>Recent transactions</h2><button className="wallet-link-text" onClick={()=>treasury?view({}):onSeeFullLedger()}>View all <ChevronRight size={16}/></button></div>
 {transactions.slice(0,4).map(item=><TransactionRow key={item.id} item={item} open={()=>view({transaction:item.id})}/>)}
 {!transactions.length&&<p>No transactions recorded.</p>}
 </section></div>}
 <div className="wallet-tools">
          {backupMessage && <p className="sync-success" role="status">{backupMessage}</p>}
{backupError && <p role="alert">{backupError}</p>}
      {walletReady && treasury?.payments && (
        <BusinessAccounts
          key={treasury.payments.purse.entityId}
          characterId={treasury.payments.purse.entityId}
          locked={timeLocked || !!backupBusy || walletRecovering}
        />
      )}
      {treasury?.payments?.requests && walletReady && (
        <Obligations key={`obligations:${treasury.payments.purse.id}`} payments={treasury.payments} requests={treasury.payments.requests}
          accounts={treasury.accounts} recipients={recipients || []} busy={!!backupBusy} error={backupError} />
      )}
      {treasury && walletReady && <Treasury openLedger={account=>view({account})} controls={treasury} delegates={delegates} busy={!!backupBusy} />}
      {treasury?.exportLegacy && <p role="status">A previous device wallet is available for comparison. <button onClick={treasury.exportLegacy}>Export device copy</button></p>}
<details className="wallet-records"><summary>Recurring expenses &amp; wallet tools</summary>
{treasury?.payments&&<p>Visit a moneychanger for coin storage, local transfers and withdrawals.</p>}
            <div className="ledger-heading-actions">
              <button
                className="manage-recurring-button"
                onClick={onManageRecurringExpenses}
                disabled={!walletReady}
              >
                <ReceiptText size={15} />
                <span>Manage Recurring Expenses</span>
              </button>
              {databaseWallet ? <button className="manage-recurring-button" disabled={Boolean(backupBusy)||walletRecovering} onClick={onRetryWallet}>Refresh database wallet</button> : <>
              <button
                className="manage-recurring-button"
                disabled={!backupEnabled || Boolean(backupBusy)}
                onClick={() => void onBackup().catch(() => {})}
                title="Save this local ledger as a campaign backup"
              >
                <Upload size={15} />
                <span>{backupBusy === "backup" ? "Backing up…" : backupConflict ? "Resolve Backup Conflict" : "Back Up Ledger"}</span>
              </button>
              <button
                className="manage-recurring-button"
                disabled={!restoreEnabled || Boolean(backupBusy)}
                onClick={() => void onRestore().catch(() => {})}
                title="Replace this device's local ledger with the saved campaign backup"
              >
                <ScrollText size={15} />
                <span>{backupBusy === "restore" ? "Restoring…" : "Restore Backup"}</span>
              </button>
              </>}
              <button
                className="manage-recurring-button"
                disabled={!transferEnabled || !walletReady || Boolean(backupBusy)}
                onClick={onExport}
              >
                Export Wallet
              </button>
              <button
                className="manage-recurring-button"
                disabled={!transferEnabled || Boolean(backupBusy)}
                onClick={() => walletFileInput.current?.click()}
              >
                {backupBusy === "import" ? "Importing…" : "Import Wallet"}
              </button>
              <input
                ref={walletFileInput}
                type="file"
                accept="application/json,.json"
                hidden
                aria-label="Import wallet file"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void onImport(file).catch(() => {});
                }}
              />
</div></details></div></div>;
}

export function RecurringExpensesModal({
  schedules,
  retainers,
  onCancel,
  onUpdate,
  onEditLinkedRetainer,
  onClose,
}: {
  schedules: SheetRecurringExpense[];
  retainers: SheetRetainer[];
  onCancel: (scheduleId: string) => Promise<void>;
  onUpdate: (
    scheduleId: string,
    input: {
      label: string;
      amount: number;
      coin: CoinType;
      frequency: "weekly" | "monthly" | "annually";
      startDate: string;
      note: string;
    },
  ) => Promise<void>;
  onEditLinkedRetainer: (retainer: SheetRetainer) => void;
  onClose: () => void;
}) {
  const [cancellingId, setCancellingId] = useState("");
  const [editingId, setEditingId] = useState("");
  const [savingId, setSavingId] = useState("");
  const [editError, setEditError] = useState("");
  const frequencyLabel = {
    weekly: "Weekly",
    monthly: "Monthly",
    annually: "Annually",
  };
  const amountLabel = (schedule: SheetRecurringExpense) => {
    const amounts = (["pp", "gp", "sp", "cp"] as CoinType[])
      .filter((coin) => Number(schedule[coin]) > 0)
      .map((coin) => `${Number(schedule[coin]).toLocaleString()} ${coin}`);
    return amounts.join(", ");
  };

  async function cancel(scheduleId: string) {
    setCancellingId(scheduleId);
    try {
      await onCancel(scheduleId);
    } finally {
      setCancellingId("");
    }
  }

  function editableCoin(schedule: SheetRecurringExpense): CoinType {
    return (["pp", "gp", "sp", "cp"] as CoinType[]).find(
      (coin) => Number(schedule[coin]) > 0,
    ) || "gp";
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>, scheduleId: string) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const amount = Number(data.get("amount"));
    if (!(amount > 0)) return;
    setSavingId(scheduleId);
    setEditError("");
    try {
      await onUpdate(scheduleId, {
        label: String(data.get("label") || "").trim(),
        amount,
        coin: String(data.get("coin") || "gp") as CoinType,
        frequency: String(data.get("frequency") || "monthly") as
          | "weekly"
          | "monthly"
          | "annually",
        startDate: String(data.get("startDate") || ""),
        note: String(data.get("note") || "").trim(),
      });
      setEditingId("");
    } catch (error) {
      setEditError(error instanceof Error ? error.message : "Could not update the expense.");
    } finally {
      setSavingId("");
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="modal recurring-expenses-modal ornamental-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="recurring-expenses-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button className="modal-close" onClick={onClose} aria-label="Close">
          <X />
        </button>
        <p className="eyebrow">Character wallet</p>
        <h2 id="recurring-expenses-title">Manage Recurring Expenses</h2>
        <div className="recurring-expense-list">
          {schedules.map((schedule) => (
            <div className="recurring-expense-row" key={schedule.scheduleId}>
              <div className="recurring-expense-summary">
                <strong>{schedule.label}</strong>
                <small>
                  {amountLabel(schedule)} · {frequencyLabel[schedule.frequency]} · starts{" "}
                  {formatCalendarDate(schedule.startDate)}
                </small>
                {schedule.note && <small>{schedule.note}</small>}
              </div>
              <div className="recurring-expense-actions">
                <button
                  className="edit-recurring-button"
                  disabled={cancellingId === schedule.scheduleId}
                  onClick={() => {
                    setEditError("");
                    const linkedRetainer = schedule.sourceType === "retainer"
                      ? retainers.find((retainer) => retainer.retainerId === schedule.sourceId)
                      : undefined;
                    if (linkedRetainer) {
                      onEditLinkedRetainer(linkedRetainer);
                    } else {
                      setEditingId(schedule.scheduleId);
                    }
                  }}
                >
                  Edit
                </button>
                {schedule.sourceType !== "retainer" && (
                  <button
                    className="cancel-recurring-button"
                    disabled={cancellingId === schedule.scheduleId}
                    onClick={() => void cancel(schedule.scheduleId)}
                  >
                    {cancellingId === schedule.scheduleId ? "Cancelling…" : "Cancel"}
                  </button>
                )}
              </div>
              {editingId === schedule.scheduleId && (
                <form
                  className="recurring-expense-edit-form"
                  onSubmit={(event) => void saveEdit(event, schedule.scheduleId)}
                >
                  <label>
                    Expense
                    <input name="label" defaultValue={schedule.label} required autoFocus />
                  </label>
                  <div className="coin-entry">
                    <label>
                      Amount
                      <input
                        name="amount"
                        type="number"
                        min="1"
                        step="1"
                        defaultValue={schedule[editableCoin(schedule)]}
                        required
                      />
                    </label>
                    <label>
                      Coin
                      <select name="coin" defaultValue={editableCoin(schedule)}>
                        <option value="pp">Platinum pieces (pp)</option>
                        <option value="gp">Gold pieces (gp)</option>
                        <option value="sp">Silver pieces (sp)</option>
                        <option value="cp">Copper pieces (cp)</option>
                      </select>
                    </label>
                  </div>
                  <div className="coin-entry">
                    <label>
                      Repeats
                      <select name="frequency" defaultValue={schedule.frequency}>
                        <option value="weekly">Weekly</option>
                        <option value="monthly">Monthly</option>
                        <option value="annually">Annually</option>
                      </select>
                    </label>
                    <label>
                      Schedule date
                      <input
                        name="startDate"
                        type="date"
                        defaultValue={String(schedule.startDate).slice(0, 10)}
                        required
                      />
                    </label>
                  </div>
                  <label>
                    Note
                    <input name="note" defaultValue={schedule.note || ""} maxLength={500} />
                  </label>
                  {editError && <p className="form-error">{editError}</p>}
                  <div className="recurring-edit-actions">
                    <button
                      className="secondary-action"
                      type="button"
                      onClick={() => setEditingId("")}
                    >
                      Back
                    </button>
                    <button
                      className="primary-action"
                      type="submit"
                      disabled={savingId === schedule.scheduleId}
                    >
                      {savingId === schedule.scheduleId ? "Saving…" : "Save Changes"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          ))}
          {!schedules.length && (
            <p className="empty-ledger">No active recurring expenses.</p>
          )}
        </div>
      </section>
    </div>
  );
}

export function FullLedgerModal({
  transactions: firstPage, history,
  review,
  onClose,
}: {
  history?: import("../app/useDatabaseWallet").LedgerHistory;
  transactions: Transaction[];
  review?: {name: string; summary: string;account?:string;character?:string};
  isDm?: boolean;
  onDelete?: (transaction: Transaction) => Promise<void>;
  onClose: () => void;
}) { return <div className="modal-backdrop" role="presentation" onMouseDown={onClose}><section className="modal full-ledger-modal ornamental-card" role="dialog" aria-modal="true" aria-labelledby="full-ledger-title" onMouseDown={e=>e.stopPropagation()}>
<button className="modal-close" aria-label="Close full ledger" onClick={onClose}><X size={20}/></button>
<h2 id="full-ledger-title">{review?.name??"Transactions"}</h2>
{review&&<p>{review.summary}</p>}
<Transactions name={review?.character} accountLabel={review?.account} transactions={firstPage} history={history} review={!!review}/>
</section></div>}

export function TransactionModal({
  mode,
  characterName,
  onClose,
  onSave,
}: {
  mode: "funds" | "expense";
  characterName: string;
  onClose: () => void;
  onSave: (
    label: string,
    amount: number,
    coin: CoinType,
    kind: "income" | "expense",
    note: string,
    recurrence?: {
      frequency: "weekly" | "monthly" | "annually";
      startDate: string;
    },
    category?: string,
  ) => void;
}) {
  const [unit, selectUnit] = useState<CoinType>("gp");
  const [expenseType, setExpenseType] = useState<"one-time" | "recurring">("one-time");
  const config = {
    funds: { title: "Add funds", label: "Source", placeholder: "Treasure share", kind: "income" as const },
    expense: { title: "Record expense", label: "Expense", placeholder: "Room and board", kind: "expense" as const },
  }[mode];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const label = String(data.get("label") || config.placeholder);
    const amount = Number(data.get("amount"));
    const coin = String(data.get("coin") || "gp") as CoinType;
    const note = String(data.get("note") || "").trim();
    const recurring = mode === "expense" && expenseType === "recurring";
    const frequency = String(data.get("frequency") || "monthly") as
      | "weekly"
      | "monthly"
      | "annually";
    const startDate = String(data.get("startDate") || "");
    if (amount > 0 && (!recurring || startDate)) {
      onSave(
        label,
        amount,
        coin,
        config.kind,
        note,
        recurring ? { frequency, startDate } : undefined,
        String(data.get("category") || ""),
      );
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="modal transaction-modal ornamental-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button className="modal-close" aria-label="Close" onClick={onClose}><X /></button>
        <p className="eyebrow">{characterName}</p>
        <h2 id="modal-title">{config.title}</h2>
        <form onSubmit={submit}>
          {mode === "expense" && (
            <label>
              Expense type
              <select
                name="expenseType"
                value={expenseType}
                onChange={(event) =>
                  setExpenseType(event.currentTarget.value as "one-time" | "recurring")
                }
              >
                <option value="one-time">One-time expense</option>
                <option value="recurring">Recurring expense</option>
              </select>
            </label>
          )}
          {databaseWallet && <CategoryField fallback={mode==="funds" ? "Income" : "Expense"}/>}
          <label>{config.label}<input name="label" maxLength={160} placeholder={config.placeholder} autoFocus required /></label>
          <div className="coin-entry">
            <label>Amount<input name="amount" type="number" min="1" step="1" placeholder="0" required /></label>
            <label><span className="wallet-denomination"><WalletCoin unit={unit} size={24}/>Coin</span>
              <select name="coin" value={unit} onChange={e=>selectUnit(e.target.value as CoinType)}>
                <option value="pp">Platinum pieces (pp)</option>
                <option value="gp">Gold pieces (gp)</option>
                <option value="sp">Silver pieces (sp)</option>
                <option value="cp">Copper pieces (cp)</option>
              </select>
            </label>
          </div>
          {mode === "expense" && expenseType === "recurring" && (
            <div className="coin-entry">
              <label>
                Repeats
                <select name="frequency" defaultValue="monthly">
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                  <option value="annually">Annually</option>
                </select>
              </label>
              <label>
                First deduction date
                <input
                  name="startDate"
                  type="date"
                  defaultValue={localCalendarDate()}
                  required
                />
              </label>
            </div>
          )}
          <label>
            Note
            <input
              className="transaction-note-input"
              name="note"
              placeholder="add note"
              maxLength={250}
            />
          </label>
          <button className="primary-action" type="submit">Save to Ledger</button>
        </form>
      </section>
    </div>
  );
}
