import { databaseWallet } from "./runtime";
import { useDatabaseWallet } from "./useDatabaseWallet";

// Resolve the hook once before mounting. Never switch implementations mid-session.
export const useWallet: typeof useDatabaseWallet = databaseWallet
  ? useDatabaseWallet
  : (await import("./useLegacyWallet")).useLegacyWallet;
