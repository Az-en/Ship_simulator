import { FUEL_TONS_PER_NM } from '../../config';
import { compassHeading, LatLngTuple, legNm } from '../../utils/geoMath';

export enum Status {
  NORMAL = 'normal',
  REROUTING = 'REROUTING',
  DISTRESSED = 'DISTRESSED',
  STOPPED = 'STOPPED',
  ARRIVED = 'ARRIVED',
  STRANDED = 'STRANDED',
  INSUFFICIENT_FUEL = 'INSUFFICIENT_FUEL',
  OUT_OF_FUEL = 'OUT_OF_FUEL',
}

export interface Postition {
  lat: number;
  long: number;
  lng?: number;
}

export interface ShipConfig {
  shipId: string;
  name: string;
  destination: string;
  position: LatLngTuple;
  speed: number;
  heading: number;
  fuel: number;
  cargo: string;
}

export class Ship {
  readonly #shipId: string;
  readonly #name: string;
  readonly #cargo: string;
  readonly #cruiseSpeed: number;
  readonly #fuelCapacity: number;
  #destination: string;
  #waypoint: LatLngTuple | null = null; // visited before the destination
  #position: Postition;
  #heading: number;
  #fuel: number;

  #path: LatLngTuple[] | null = null;
  #hasPathChanged = false;

  // Independent conditions; getStatus() decides which one is shown
  #held = false;
  #arrived = false;
  #stranded = false;
  #rerouting = false;
  #awaitingRoute = false;
  #canReachDestination = true;

  constructor(config: ShipConfig) {
    this.#shipId = config.shipId;
    this.#name = config.name;
    this.#cargo = config.cargo;
    this.#cruiseSpeed = config.speed;
    this.#fuelCapacity = config.fuel;
    this.#destination = config.destination;
    this.#position = { lat: config.position[0], long: config.position[1] };
    this.#heading = config.heading;
    this.#fuel = config.fuel;
  }

  /** Full state, including the remaining path. Safe to call at any time. */
  getData() {
    return {
      shipId: this.#shipId,
      name: this.#name,
      destination: this.#destination,
      waypoint: this.#waypoint,
      position: { ...this.#position },
      speed: this.isUnderway() ? this.#cruiseSpeed : 0,
      heading: this.#heading,
      fuel: Number(this.#fuel.toFixed(2)),
      fuelCapacity: this.#fuelCapacity,
      canReachDestination: this.#canReachDestination,
      cargo: this.#cargo,
      status: this.getStatus(),
      hasArrived: this.#arrived,
      path: this.#path && [...this.#path],
    };
  }

  /**
   * State for a broadcast to every client. `path` is included only when it
   * changed since the last broadcast, so call this once per broadcast.
   */
  takeSnapshot() {
    const { path, ...data } = this.getData();
    const snapshot = this.#hasPathChanged ? { ...data, path } : data;
    this.#hasPathChanged = false;
    if (!this.#awaitingRoute) this.#rerouting = false;
    return snapshot;
  }

  getId() {
    return this.#shipId;
  }
  getName() {
    return this.#name;
  }
  getPosition() {
    return this.#position;
  }
  getCoordinates(): LatLngTuple {
    return [this.#position.lat, this.#position.long];
  }
  getPath() {
    return this.#path;
  }
  getDestination() {
    return this.#destination;
  }
  setDestination(destination: string) {
    this.#destination = destination;
  }
  getWaypoint() {
    return this.#waypoint;
  }
  setWaypoint(waypoint: LatLngTuple | null) {
    this.#waypoint = waypoint;
  }

  getStatus(): Status {
    if (this.#arrived) return Status.ARRIVED;
    if (this.#fuel <= 0) return Status.OUT_OF_FUEL;
    if (this.#rerouting) return Status.REROUTING;
    if (this.#stranded) return Status.STRANDED;
    if (this.#held) return Status.STOPPED;
    if (!this.#canReachDestination) return Status.INSUFFICIENT_FUEL;
    return Status.NORMAL;
  }

  isArrived() {
    return this.#arrived;
  }
  isStranded() {
    return this.#stranded;
  }
  isOutOfFuel() {
    return this.#fuel <= 0;
  }
  canReachDestination() {
    return this.#canReachDestination;
  }

  hold() {
    this.#held = true;
  }
  resume() {
    this.#held = false;
  }

  /** Marks the ship as rerouting until its new route has been broadcast. */
  beginReroute() {
    this.#rerouting = true;
    this.#awaitingRoute = true;
  }

  /** Adopts a route. An empty route means the destination is unreachable. */
  setRoute(path: LatLngTuple[]) {
    this.#path = [...path];
    this.#hasPathChanged = true;
    this.#awaitingRoute = false;
    this.#arrived = false;
    this.#stranded = path.length === 0;
    this.#canReachDestination =
      this.#stranded || this.remainingNm() * FUEL_TONS_PER_NM <= this.#fuel;
  }

  remainingNm(): number {
    const points = [this.getCoordinates(), ...(this.#path ?? [])];
    return points
      .slice(1)
      .reduce((total, point, i) => total + legNm(points[i], point), 0);
  }

  /** Sails along the path for the given simulated time. */
  advance(hours: number) {
    if (!this.isUnderway() || !this.#path) return;

    let distance = this.#cruiseSpeed * hours;
    while (distance > 0 && this.#path.length > 0 && this.#fuel > 0) {
      const from = this.getCoordinates();
      const target = this.#path[0];
      const leg = legNm(from, target);
      const step = Math.min(distance, leg, this.#fuel / FUEL_TONS_PER_NM);

      if (leg > 0) {
        const ratio = step / leg;
        this.#heading = compassHeading(from, target);
        this.#position.lat += (target[0] - from[0]) * ratio;
        this.#position.long += (target[1] - from[1]) * ratio;
      }
      this.#fuel = Math.max(0, this.#fuel - step * FUEL_TONS_PER_NM);
      if (this.#fuel < 1e-6) this.#fuel = 0;
      distance -= step;

      if (step >= leg) {
        this.#position.lat = target[0];
        this.#position.long = target[1];
        this.#path.shift();
        if (
          target[0] === this.#waypoint?.[0] &&
          target[1] === this.#waypoint[1]
        ) {
          this.#waypoint = null;
        }
      }
    }

    if (this.#path.length === 0) this.#arrived = true;
  }

  private isUnderway() {
    return !(this.#held || this.#arrived || this.#stranded || this.#fuel <= 0);
  }
}
