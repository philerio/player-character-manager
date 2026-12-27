import type { Place } from "./presence";

export type RouteRequest = {
  boarding?: import("./water").Boarding;
  characterId: string;
  expectedVersion: number;
  target: Place;
  knownSite?: string;
  via: string[];
  wait?: string[];
};
export const maxWaypoints = 12;
export type Lodging = "inn" | "possible" | "camp";
export type Night = {
  // Consecutive nights on the same half of a long leg share a marker.
  edge: number;
  fraction: number;
  count: number;
  lodging: Lodging;
  hex: string;
};
export type Walk = {
  overnightCp?: number;
  goodMealCp?: number;
  stableCp?: number;
  grainDays?: number;
  rationDays?: number;
  drivers?: {
    name: string;
    state: "requested" | "needed" | "approved";
    shareSp?: number;
    wagon?: boolean;
  }[];
  signature?: string;
  endpoint?: {
    label: string;
    arrival: number;
    miles: number;
    waiting: boolean;
  };
  path: string[];
  roads: number[];
  crossings: { edge: number; label: string }[];
  miles: number;
  days: number;
  arrival: number;
  stays: Night[];
};
export type RoutePreview = {
  water?: import("./water").Forecast;
  march?: import("./party").MarchSummary;
  characterId: string;
  version: number;
  asOf: number;
  scale: "region" | "local";
  issue?: string;
  notice?: string;
  departure?: number;
  movement?: string;
  fastest?: Walk;
  kingsroad?: Walk;
};
