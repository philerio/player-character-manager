import { coinValueInCopper } from "./coins";

// Round the combined transport bill once per order, independently of distance.
export const transportSpPerThousand = 5;
// The extra food goes into household reserves over twelve monthly closes.
export const reserveForShortfall = (units: number) => Math.round(units / 10);
export const foodTransportCp = (units: number) =>
  Math.ceil((units * transportSpPerThousand * coinValueInCopper.sp) / 1000);

export type Load = [
  dispatch: number,
  arrival: number,
  quantity: number,
  capacity: number,
];
export type FoodDelivery = {
  agreement?: string;
  householdPurchase?: boolean;
  reserveUnits?: number;
  supplier: string;
  hub: string;
  good: "grain" | "pastureFood";
  via: string;
  miles: number;
  days: number;
  daily?: number;
  first: string;
  last: string;
  amount: number;
  unitCp: number;
  foodCp: number;
  freightCp: number;
};
export type ImportEstimate = {
  closing?: number;
  fundedUnits?: number;
  committedExports?: number;
  uncovered?: number;
  target?: number;
  backup?: {
    quote: string;
    accepted?: boolean;
    units: number;
    reserveUnits?: number;
    costCp: number;
    missing: number;
    closing: number;
    firstShort?: string;
  };
  start: string;
  end: string;
  gap: number;
  missing: number;
  firstShort?: string;
  foodCp: number;
  freightCp: number;
  deliveries: FoodDelivery[];
};
export type FreightForecast = {
  before?: ImportEstimate;
  year: ImportEstimate;
  orchard?: OrchardComparison;
};

export const fruitTravelDays = 3;
export type CropYear = {
  supported: number;
  gap: number;
  missing: number;
  foodCp: number;
  freightCp: number;
  singleSupplier?: string;
  farmSalesCp: number;
  fruitSalesCp: number;
  salesFreightCp: number;
  fruitLb: number;
  eatenLb: number;
  soldLb: number;
  leftoverLb: number;
  buyers: number;
  mainBuyer?: string;
  netCp: number;
};

export type OrchardComparison = {
  cell?: string;
  area: number;
  plantingCp: number;
  demand: number;
  supplied: number;
  available: number;
  current: CropYear;
  farm: CropYear;
  stages: Record<import("./capacity").OrchardPolicy, CropYear[]>;
};
