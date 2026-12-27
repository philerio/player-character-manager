export type CharacterSection =
  "wallet" | "territories" | "journal" | "retainers" | "record-status";

export type Section =
  | CharacterSection
  | "world"
  | "player-management"
  | "command-center"
  | "administration";

import {
  coinValueInCopper,
  type CoinBalances,
  type CoinType,
} from "../../shared/coins";
export { coinValueInCopper, type CoinBalances, type CoinType };

export function hashId(value: string) {
  return value.split("").reduce((hash, character) => {
    return (hash * 31 + character.charCodeAt(0)) | 0;
  }, 0);
}

let ledgerDates: Intl.DateTimeFormat | undefined;
export function formatLedgerDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  ledgerDates ??= new Intl.DateTimeFormat([], {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return ledgerDates.format(date);
}

export function formatCalendarDate(value: string) {
  const calendarDate = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (calendarDate) {
    const [, year, month, day] = calendarDate;
    return `${month}/${day}/${year}`;
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("en-US", {
        month: "2-digit",
        day: "2-digit",
        year: "numeric",
      });
}

export {
  CHARACTER_CLASSES,
  canonicalCharacterClass,
  domainTaxRateSp,
} from "../../shared/characterClasses";

/** UI-only state; campaign records stay in the API contracts. */
export type AppModal =
  | "funds"
  | "expense"
  | "purchase"
  | "character"
  | "edit-character"
  | "delete-character"
  | "ledger"
  | "journal-entry"
  | "recurring-expenses"
  | "retainer"
  | "territory"
  | null;
export type DataStatus = "demo" | "loading" | "cached" | "connected" | "error";
