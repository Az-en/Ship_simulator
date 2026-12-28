import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { readFile } from 'fs/promises';
import { join } from 'path';
import { Subject } from 'rxjs';
import { SIM_TIME_SCALE } from '../config';
import { PortsService } from '../ports/ports.service';
import { ShipRoutingService } from '../ship-routing/ship-routing.service';
import {
  calculateDistanceKm,
  createSafetyBuffer,
  isPointInRing,
  isPointInZone,
  LatLngTuple,
  parseZoneCoordinates,
} from '../utils/geoMath';
import { RestrictedZone } from './alerts/alert.model';
import { AlertsService } from './alerts/alerts.service';
import { Postition, Ship, ShipConfig } from './ship/ship.model';

const TICK_MS = 1000;
const TICK_HOURS = (TICK_MS / 3_600_000) * SIM_TIME_SCALE;
const PROXIMITY_THRESHOLD_KM = 2.0;
const ZONE_BUFFER_KM = 0.2;

export class RestrictidAreaType {
  id?: string;
  name?: string;
  coordinates: Postition[] | Postition[][];
}

export type FleetSnapshot = ReturnType<Ship['takeSnapshot']>[];

@Injectable()
export class SimulatorService implements OnModuleInit {
  private readonly logger = new Logger(SimulatorService.name);
  private ships: Ship[] = [];
  private restrictedZones: RestrictedZone[] = [];
  private zoneSequence = 0;

  private timeoutId: NodeJS.Timeout | null = null;
  private expectedNextTick = 0;
  private hasInitialRoutes = false;

  public readonly fleetUpdate$ = new Subject<FleetSnapshot>();
  public readonly zones$ = new Subject<RestrictedZone[]>();
  public readonly running$ = new Subject<boolean>();

  constructor(
    private readonly routingService: ShipRoutingService,
    private readonly portService: PortsService,
    private readonly alertsService: AlertsService,
  ) {}

  async onModuleInit() {
    await this.loadShipsFromJson();
  }

  async loadShipsFromJson() {
    const filePath = join(__dirname, '..', '..', 'data', 'fleet.json');
    const { fleet } = JSON.parse(await readFile(filePath, 'utf-8')) as {
      fleet: ShipConfig[];
    };
    this.ships = fleet.map((config) => new Ship(config));
    this.logger.log(`Loaded ${this.ships.length} ships from fleet.json`);
  }

  getShips(): Ship[] {
    return this.ships;
  }

  hasShip(shipId: string): boolean {
    return this.ships.some((ship) => ship.getId() === shipId);
  }

  getRestrictedZones(): RestrictedZone[] {
    return this.restrictedZones;
  }

  isRunning(): boolean {
    return this.timeoutId !== null;
  }

  startSimulation() {
    if (this.isRunning()) {
      return { error: 'Simulation has already been started' };
    }
    if (!this.hasInitialRoutes) {
      this.ships.forEach((ship) => this.assignRoute(ship));
      this.hasInitialRoutes = true;
      this.broadcastFleet();
    }

    this.expectedNextTick = Date.now() + TICK_MS;
    this.timeoutId = setTimeout(() => this.runGameLoop(), TICK_MS);
    this.running$.next(true);
    return { status: 'Started' };
  }

  stopSimulation() {
    if (this.timeoutId) clearTimeout(this.timeoutId);
    this.timeoutId = null;
    this.running$.next(false);
    this.logger.log('Simulation stopped.');
    return { status: 'Stopped' };
  }

  private runGameLoop() {
    const drift = Date.now() - this.expectedNextTick;
    this.tick();
    this.expectedNextTick += TICK_MS;
    this.timeoutId = setTimeout(
      () => this.runGameLoop(),
      Math.max(0, TICK_MS - drift),
    );
  }

  /** One simulation step: move ships, check alerts, broadcast the fleet. */
  public tick() {
    for (const ship of this.ships) {
      ship.advance(TICK_HOURS);
      if (ship.isOutOfFuel() && !ship.isArrived()) {
        this.alertsService.dispatchOutOfFuel(ship.getId(), ship.getName());
      }
      this.checkGeofences(ship);
    }
    this.checkProximity();
    this.broadcastFleet();
  }

  private checkGeofences(ship: Ship) {
    for (const zone of this.restrictedZones) {
      if (isPointInZone(ship.getPosition(), zone.coordinates)) {
        this.alertsService.dispatchGeofenceBreach(
          ship.getId(),
          ship.getName(),
          zone.id,
          zone.name,
        );
      } else {
        this.alertsService.endGeofenceBreach(ship.getId(), zone.id);
      }
    }
  }

  private checkProximity() {
    this.ships.forEach((shipA, i) => {
      for (const shipB of this.ships.slice(i + 1)) {
        const distance = calculateDistanceKm(
          shipA.getPosition(),
          shipB.getPosition(),
        );
        const bothInPort = shipA.isArrived() && shipB.isArrived();
        if (distance <= PROXIMITY_THRESHOLD_KM && !bothInPort) {
          this.alertsService.dispatchProximityWarning(
            shipA.getId(),
            shipB.getId(),
            distance,
          );
        } else {
          this.alertsService.resolveProximityWarning(
            shipA.getId(),
            shipB.getId(),
          );
        }
      }
    });
  }

  private broadcastFleet() {
    this.fleetUpdate$.next(this.ships.map((ship) => ship.takeSnapshot()));
  }

  // ─── Restricted zones ──────────────────────────────────────

  handleNewArea(data: RestrictidAreaType) {
    const sequence = ++this.zoneSequence;
    const zone = this.buildZone(
      data.id || `zone-${Date.now()}-${sequence}`,
      data.name || data.id || `Restricted-Zone-${sequence}`,
      data.coordinates,
    );
    if ('error' in zone) return zone;
    if (this.restrictedZones.some((z) => z.id === zone.id)) {
      return { error: `Zone ${zone.id} already exists` };
    }

    this.applyZones([...this.restrictedZones, zone], zone);
    return { status: 'Zone added', zoneId: zone.id, zoneName: zone.name };
  }

  handleUpdateArea(data: RestrictidAreaType) {
    const current = this.restrictedZones.find((z) => z.id === data.id);
    if (!current) return { error: `Zone ${data.id} not found` };

    const zone = this.buildZone(
      current.id,
      data.name || current.name,
      data.coordinates,
    );
    if ('error' in zone) return zone;

    this.applyZones(
      this.restrictedZones.map((z) => (z.id === zone.id ? zone : z)),
      zone,
    );
    return { status: 'Zone updated', zoneId: zone.id, zoneName: zone.name };
  }

  handleDeleteArea(zoneId: string) {
    if (!this.restrictedZones.some((z) => z.id === zoneId)) {
      return { error: `Zone ${zoneId} not found` };
    }
    this.applyZones(this.restrictedZones.filter((z) => z.id !== zoneId));
    this.alertsService.resolveZoneAlerts(zoneId);
    return { status: 'Zone deleted', zoneId };
  }

  private buildZone(
    id: string,
    name: string,
    rawCoordinates: unknown,
  ): RestrictedZone | { error: string } {
    try {
      const coordinates = parseZoneCoordinates(rawCoordinates);
      return {
        id,
        name,
        coordinates,
        bufferedCoordinates: createSafetyBuffer(coordinates, ZONE_BUFFER_KM),
        createdAt: new Date().toISOString(),
      };
    } catch (err) {
      return { error: err instanceof Error ? err.message : 'Invalid zone' };
    }
  }

  /** Swaps in a new set of zones and reroutes the ships that it affects. */
  private applyZones(zones: RestrictedZone[], changed?: RestrictedZone) {
    this.restrictedZones = zones;
    this.routingService.setZones(zones.map((z) => z.bufferedCoordinates));
    this.zones$.next(zones);
    this.ships.forEach((ship) => this.checkGeofences(ship));

    const affected = this.ships.filter((ship) => {
      const path = ship.getPath();
      if (!path || ship.isArrived() || ship.isOutOfFuel()) return false;
      if (ship.isStranded()) return true;
      if (!changed) return false;
      const position = ship.getCoordinates();
      const area = changed.bufferedCoordinates;
      return (
        isPointInRing(position, area) ||
        !this.routingService.isPathClear(position, path, area)
      );
    });
    if (affected.length === 0) return;

    affected.forEach((ship) => ship.beginReroute());
    this.broadcastFleet();
    void this.rerouteInBackground(affected);
  }

  /** Reroutes ships one at a time so the event loop stays responsive. */
  private async rerouteInBackground(ships: Ship[]) {
    for (const ship of ships) {
      await new Promise((resolve) => setImmediate(resolve));
      this.assignRoute(ship);
    }
  }

  /** Path to the ship's port, by way of `waypoint` if given. Empty if none. */
  private planRoute(ship: Ship, waypoint: LatLngTuple | null): LatLngTuple[] {
    const start = ship.getCoordinates();
    const port = this.portService.getPortCoordinates(ship.getDestination());
    if (!waypoint) return this.routingService.calculatePath(start, port);

    const toWaypoint = this.routingService.calculatePath(start, waypoint);
    if (toWaypoint.length === 0) return [];
    const toPort = this.routingService.calculatePath(waypoint, port);
    return toPort.length === 0 ? [] : [...toWaypoint, ...toPort];
  }

  /** Computes and adopts a route to the ship's current destination. */
  private assignRoute(ship: Ship) {
    const id = ship.getId();
    const destination = ship.getDestination();
    let path = this.planRoute(ship, ship.getWaypoint());
    if (path.length === 0 && ship.getWaypoint()) {
      // A new zone cut off the waypoint, so head straight for the port
      ship.setWaypoint(null);
      path = this.planRoute(ship, null);
    }
    ship.setRoute(path);

    if (ship.isStranded()) {
      this.alertsService.dispatchStranded(id, ship.getName(), destination);
    } else {
      this.alertsService.resolveStranded(id);
    }
    if (ship.canReachDestination()) {
      this.alertsService.resolveInsufficientFuel(id);
    } else if (!ship.isOutOfFuel()) {
      this.alertsService.dispatchInsufficientFuel(id, ship.getName());
    }
  }

  // ─── Directives ────────────────────────────────────────────

  /** Hold position. */
  handleDirectiveStop(shipId: string) {
    return this.withShip(shipId, (ship) => {
      ship.hold();
      return { status: 'Stopped', shipId };
    });
  }

  /** Sail to a different port. This also releases a hold. */
  handleDirectiveNewCourse(shipId: string, portId: string) {
    return this.withShip(shipId, (ship) => {
      try {
        this.portService.getPortCoordinates(portId);
      } catch {
        return { error: `Port ${portId} not found` };
      }
      ship.setDestination(portId);
      ship.setWaypoint(null);
      ship.resume();
      ship.beginReroute();
      this.assignRoute(ship);
      return {
        status: 'Course updated',
        shipId,
        destination: portId,
        pathLength: ship.getPath()?.length ?? 0,
      };
    });
  }

  /**
   * Sail by way of a point at sea, then continue to the current port. This
   * also releases a hold. An unreachable point leaves the ship unchanged.
   */
  handleDirectiveWaypoint(shipId: string, waypoint: LatLngTuple) {
    return this.withShip(shipId, (ship) => {
      if (!this.routingService.isNavigable(waypoint)) {
        return { error: 'The waypoint must be in navigable water' };
      }
      if (this.planRoute(ship, waypoint).length === 0) {
        return { error: 'There is no safe route through that waypoint' };
      }
      ship.setWaypoint(waypoint);
      ship.resume();
      ship.beginReroute();
      this.assignRoute(ship);
      return { status: 'Diverted', shipId, waypoint };
    });
  }

  /** Release a hold. */
  handleDirectiveResume(shipId: string) {
    return this.withShip(shipId, (ship) => {
      ship.resume();
      return { status: 'Normal', shipId };
    });
  }

  private withShip<T>(
    shipId: string,
    action: (ship: Ship) => T,
  ): T | { error: string } {
    const ship = this.ships.find((s) => s.getId() === shipId);
    if (!ship) return { error: `Ship with ID ${shipId} not found` };
    const result = action(ship);
    this.logger.log(`[DIRECTIVE] ${JSON.stringify(result)}`);
    this.broadcastFleet();
    return result;
  }
}
