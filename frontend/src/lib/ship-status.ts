import {
  Anchor,
  CircleStop,
  Fuel,
  Navigation,
  Route,
  Siren,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { Status } from "@/types/ship";

interface StatusMeta {
  label: string;
  icon: LucideIcon;
  text: string;
  badge: string;
}

export const STATUS_META: Record<Status, StatusMeta> = {
  [Status.NORMAL]: {
    label: "Normal",
    icon: Navigation,
    text: "text-green-400",
    badge: "border-green-500/30 bg-green-500/10",
  },
  [Status.REROUTING]: {
    label: "Rerouting",
    icon: Route,
    text: "text-blue-400",
    badge: "border-blue-500/30 bg-blue-500/10",
  },
  [Status.DISTRESSED]: {
    label: "Distressed",
    icon: Siren,
    text: "text-red-400",
    badge: "border-red-500/30 bg-red-500/10 animate-pulse",
  },
  [Status.STOPPED]: {
    label: "Stopped",
    icon: CircleStop,
    text: "text-amber-400",
    badge: "border-amber-500/30 bg-amber-500/10",
  },
  [Status.ARRIVED]: {
    label: "Arrived",
    icon: Anchor,
    text: "text-purple-400",
    badge: "border-purple-500/30 bg-purple-500/10",
  },
  [Status.STRANDED]: {
    label: "Stranded",
    icon: TriangleAlert,
    text: "text-red-400",
    badge: "border-red-500/30 bg-red-500/10",
  },
  [Status.INSUFFICIENT_FUEL]: {
    label: "Insufficient fuel",
    icon: Fuel,
    text: "text-orange-400",
    badge: "border-orange-500/30 bg-orange-500/10",
  },
  [Status.OUT_OF_FUEL]: {
    label: "Out of fuel",
    icon: Fuel,
    text: "text-red-400",
    badge: "border-red-500/30 bg-red-500/10",
  },
};
