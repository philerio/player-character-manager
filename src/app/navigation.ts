import {
  BookOpen,
  Castle,
  Globe,
  House,
  MessagesSquare,
  Settings,
  UserRound,
  UsersRound,
  type LucideIcon,
} from "lucide-react";

import type { Section } from "./core";

export type Destination = Section | "characters" | "events";
type Link = {
  id: Destination;
  label: string;
  icon: LucideIcon;
};
const world = { id: "world", label: "World", icon: Globe } as const;
const characters = {
  id: "characters",
  label: "Characters",
  icon: UserRound,
} as const;
const events = { id: "events", label: "Events", icon: MessagesSquare } as const;
const players = {
  id: "player-management",
  label: "Players",
  icon: UsersRound,
} as const;

export const navItems: readonly Link[] = [
  world,
  characters,
  { id: "journal", label: "Journal", icon: BookOpen },
  { id: "territories", label: "Territories", icon: Castle },
  events,
  { id: "retainers", label: "Hirelings", icon: UsersRound },
];

const home = { id: "command-center", label: "DM Home", icon: House } as const;
const dmItems: readonly Link[] = [
  home,
  world,
  characters,
  players,
  events,
  { id: "administration", label: "Administration", icon: Settings },
];
const dmBar = [home, world, events, players];

export function destinations(
  permissions: {
    territories: boolean;
    retainers: boolean;
    playerManagement: boolean;
  },
  dm: boolean,
  mobile: boolean,
  hasRoster: boolean,
) {
  const items = dm ? (mobile ? dmBar : dmItems) : navItems;
  const links = items.filter(({ id }) => {
    switch (id) {
      case "territories":
        return permissions.territories;
      case "retainers":
        return permissions.retainers;
      case "player-management":
        return permissions.playerManagement;
      case "characters":
      case "world":
      case "events":
        return hasRoster;
      default:
        return true;
    }
  });
  if (!dm && permissions.playerManagement) links.push(players);
  return links;
}
