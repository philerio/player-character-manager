export type RosterState = "active" | "archived" | "deleted";
export type ManagedPC = {
  id: string;
  name: string;
  version: number;
  archived: boolean;
  commitment: string;
  deleteBlock: string;
  transferBlock: string;
};
export type ManagedOwner = {
  id: string;
  name: string;
  state: RosterState;
  characters: ManagedPC[];
};
export type RosterReport = { generation: number; owners: ManagedOwner[] };
export type Disposition = "archive" | "restore" | "delete" | "reassign";
export type RosterChoice = {
  id: string;
  version: number;
  action: Disposition;
  to?: string;
};
export type RosterChange = {
  playerId: string;
  generation: number;
  operation: "archive" | "delete" | "restore" | "characters";
  changes: RosterChoice[];
  reason: string;
  confirmation: string;
  commandId: string;
};
