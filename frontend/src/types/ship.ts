// Mirrors the backend enum, except NORMAL, which the backend sends in lowercase.
// fleetStore uppercases every status on receipt.
export enum Status {
  NORMAL = "NORMAL",
  REROUTING = "REROUTING",
  DISTRESSED = "DISTRESSED",
  STOPPED = "STOPPED",
  ARRIVED = "ARRIVED",
  STRANDED = "STRANDED",
  INSUFFICIENT_FUEL = "INSUFFICIENT_FUEL",
  OUT_OF_FUEL = "OUT_OF_FUEL",
}

// What the backend sends over the WebSocket
export interface BackendShipPayload {
  shipId: string;
  name: string;
  destination: string;
  waypoint: [number, number] | null; // visited before the destination
  position: { lat: number; long: number };
  speed: number;
  heading: number;
  fuel: number; // tons
  fuelCapacity: number; // tons at the start of the voyage
  canReachDestination: boolean;
  cargo: string;
  status: string;
  hasArrived: boolean;
  path?: [number, number][] | null; // Only sent when it changed
}

// What the stores and components use
export interface ShipConfig extends Omit<
  BackendShipPayload,
  "position" | "status"
> {
  position: [number, number]; // Leaflet format
  status: Status;
}
