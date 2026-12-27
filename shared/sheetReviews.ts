import { objectKeys, type Review } from "./characterSheet.ts";

export type ReviewDetails = {
  through: number;
  feedback: string;
  privateNote: string;
};
export type ReviewMessage = {
  decision: Review;
  reviewedRevision: number;
  feedback: string;
  privateNote?: string;
  at: string;
};
export type ReviewReason =
  "routine" | "rule" | "training" | "correction" | "bot";
export type ReviewEvent = {
  id: number;
  characterId: string;
  name: string;
  owner: string;
  at: string;
  area: string;
  summary: string;
  state: "pending" | "flagged" | "automatic" | "reviewed";
  reason: ReviewReason;
};
export type Inbox = {
  events: ReviewEvent[];
  latest?: ReviewEvent;
  pending: number;
  more: boolean;
  connected: boolean;
  through: number;
  sheetRevision: number;
};
export type InboxFilter = {
  before?: number;
  characterId?: string;
  history?: boolean;
};
export function checkDetails(input: ReviewDetails, decision: Review) {
  objectKeys(input, ["through", "feedback", "privateNote"]);
  if (
    !Number.isSafeInteger(input.through) ||
    input.through < 0 ||
    typeof input.feedback !== "string" ||
    input.feedback.length > 500 ||
    typeof input.privateNote !== "string" ||
    input.privateNote.length > 1000
  )
    throw Error("Check the review and note lengths.");
  if (decision === "correction" && !input.feedback.trim())
    throw Error("Tell the player what to correct.");
  return input;
}
