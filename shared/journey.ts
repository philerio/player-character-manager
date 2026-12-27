import type { Place } from "./presence";
import type { RouteRequest } from "./routePlan";

export type Itinerary = Pick<
  RouteRequest,
  "target" | "knownSite" | "via" | "wait"
> & { prefer: boolean };
export type WalkCommand =
  | (RouteRequest & {
      operation: "start" | "propose";
      prefer: boolean;
      signature: string;
    })
  | {
      characterId: string;
      expectedVersion: number;
      operation: "pause" | "resume" | "end";
      expectedStop?: string;
      revision: number;
    };

export type WalkStatus = {
  encounter?: string;
  position?: string;
  voyage?: import("./water").Voyage;
  transport?: boolean;
  revision: number;
  state: "walking" | "paused" | "arrived";
  path: string[];
  roads: number[];
  started: number;
  asOf: number;
  arrival?: number;
  covered: number;
  miles: number;
  next?: string;
  lodging: {
    night: number;
    location: string;
    lodging: "inn" | "camp";
    meal?: "inn" | "standard" | "iron" | "missed" | "shared" | "pending";
    cost?: number;
    feed?: "inn" | "gear" | "pack" | "wagon" | "shared" | "pending" | "missed";
    feedCost?: number;
  }[];
  nights: number;
  remaining?: Itinerary;
};
