import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { readFile } from 'fs/promises';
import { join } from 'path';
import {
  buildNavigableGrid,
  NavGrid,
  ScenarioData,
} from '../utils/convertPolygonToGrid';
import {
  isPointInRing,
  LatLngTuple,
  legNm,
  segmentCrossesRing,
  segmentTouchesArea,
} from '../utils/geoMath';

/** How far (in degrees) a ship or port may be from the grid nodes it joins. */
const LINK_RADIUS = 0.2;

/** Makes a ship inside a zone favour a short way out over a short voyage. */
const ESCAPE_COST = 5;

interface SearchState {
  cost: Map<string, number>;
  cameFrom: Map<string, string>;
}

@Injectable()
export class ShipRoutingService implements OnModuleInit {
  private readonly logger = new Logger(ShipRoutingService.name);

  private scenario: ScenarioData;
  private baseGrid: NavGrid = {}; // ignores zones; used to leave a zone
  private navGrid: NavGrid = {};
  private zones: LatLngTuple[][] = [];

  async onModuleInit() {
    const filePath = join(__dirname, '..', '..', 'data', 'fleet.json');
    this.scenario = JSON.parse(
      await readFile(filePath, 'utf-8'),
    ) as ScenarioData;
    this.baseGrid = buildNavigableGrid(this.scenario);
    this.navGrid = this.baseGrid;
    this.logger.log(
      `A* Routing Engine loaded with ${this.getNodeCount()} navigable nodes.`,
    );
  }

  getNodeCount(): number {
    return Object.keys(this.navGrid).length;
  }

  /** Replaces the restricted zones (buffered [lat, lng] rings) to avoid. */
  setZones(zones: LatLngTuple[][]) {
    this.zones = zones;
    this.navGrid =
      zones.length === 0
        ? this.baseGrid
        : buildNavigableGrid(this.scenario, zones);
  }

  isNavigable(point: LatLngTuple): boolean {
    return isPointInRing(point, this.scenario.navigableWater);
  }

  /**
   * Returns waypoints ending exactly at `end`, or an empty list if `end`
   * cannot be reached without entering a zone. A start inside a zone is
   * allowed: the path leaves that zone and never goes back in.
   */
  calculatePath(start: LatLngTuple, end: LatLngTuple): LatLngTuple[] {
    if (this.zones.some((zone) => isPointInRing(end, zone))) return [];

    // Close enough to sail straight in
    if (legNm(start, end) <= 6 && this.isClear(start, end, this.zones)) {
      return [end];
    }

    const goals = this.linkedNodes(end, this.navGrid, this.zones);
    if (goals.size === 0) return [];

    const state = this.seedSearch(start);
    const open = new Set(state.cost.keys());
    const closed = new Set<string>();
    let bestGoal: string | null = null;
    let bestTotal = Infinity;

    while (open.size > 0) {
      const current = this.cheapest(
        open,
        (key) => state.cost.get(key)! + legNm(this.point(key), end),
      );
      open.delete(current);
      closed.add(current);

      const cost = state.cost.get(current)!;
      if (cost + legNm(this.point(current), end) >= bestTotal) break;

      const lastLeg = goals.get(current);
      if (lastLeg !== undefined && cost + lastLeg < bestTotal) {
        bestTotal = cost + lastLeg;
        bestGoal = current;
      }

      for (const neighbor of this.navGrid[current].neighbors) {
        if (closed.has(neighbor)) continue;
        if (this.relax(state, current, neighbor)) open.add(neighbor);
      }
    }

    if (bestGoal === null) {
      this.logger.warn(
        `No valid path from [${start.join()}] to [${end.join()}]`,
      );
      return [];
    }

    const path: LatLngTuple[] = [end];
    let key: string | undefined = bestGoal;
    while (key !== undefined) {
      path.unshift(this.point(key));
      key = state.cameFrom.get(key);
    }
    return path;
  }

  /** True if sailing from `position` along `path` stays out of `zone`. */
  isPathClear(
    position: LatLngTuple,
    path: LatLngTuple[],
    zone: LatLngTuple[],
  ): boolean {
    const points = [position, ...path];
    return points
      .slice(1)
      .every((point, i) => !segmentTouchesArea(points[i], point, zone));
  }

  /** Where the main search starts, including any steps needed to exit a zone. */
  private seedSearch(start: LatLngTuple): SearchState {
    const occupied = this.zones.filter((zone) => isPointInRing(start, zone));
    const others = this.zones.filter((zone) => !occupied.includes(zone));
    if (occupied.length === 0) {
      return {
        cost: this.linkedNodes(start, this.navGrid, this.zones),
        cameFrom: new Map(),
      };
    }

    // Spread outwards through the occupied zones only, stopping at each exit
    const state: SearchState = {
      cost: this.linkedNodes(start, this.baseGrid, others),
      cameFrom: new Map(),
    };
    const open = new Set(state.cost.keys());
    const closed = new Set<string>();
    const exits = new Map<string, number>();
    while (open.size > 0) {
      const current = this.cheapest(open, (key) => state.cost.get(key)!);
      open.delete(current);
      closed.add(current);
      if (this.navGrid[current]) {
        exits.set(current, state.cost.get(current)! * ESCAPE_COST);
        continue;
      }
      for (const neighbor of this.baseGrid[current].neighbors) {
        if (closed.has(neighbor)) continue;
        const from = this.point(current);
        const to = this.point(neighbor);
        if (others.some((zone) => segmentTouchesArea(from, to, zone))) continue;
        if (this.relax(state, current, neighbor)) open.add(neighbor);
      }
    }
    return { cost: exits, cameFrom: state.cameFrom };
  }

  private relax({ cost, cameFrom }: SearchState, from: string, to: string) {
    const total = cost.get(from)! + legNm(this.point(from), this.point(to));
    if (total >= (cost.get(to) ?? Infinity)) return false;
    cost.set(to, total);
    cameFrom.set(to, from);
    return true;
  }

  /** Nearby nodes with an unobstructed line to `point`, with their distance. */
  private linkedNodes(
    point: LatLngTuple,
    grid: NavGrid,
    zones: LatLngTuple[][],
  ): Map<string, number> {
    const links = new Map<string, number>();
    for (const [key, node] of Object.entries(grid)) {
      if (
        Math.abs(node.lat - point[0]) <= LINK_RADIUS &&
        Math.abs(node.lng - point[1]) <= LINK_RADIUS &&
        this.isClear(point, [node.lat, node.lng], zones)
      ) {
        links.set(key, legNm(point, [node.lat, node.lng]));
      }
    }
    return links;
  }

  private isClear(a: LatLngTuple, b: LatLngTuple, zones: LatLngTuple[][]) {
    return (
      !segmentCrossesRing(a, b, this.scenario.navigableWater) &&
      !zones.some((zone) => segmentTouchesArea(a, b, zone))
    );
  }

  private point(key: string): LatLngTuple {
    const node = this.baseGrid[key];
    return [node.lat, node.lng];
  }

  private cheapest(keys: Set<string>, score: (key: string) => number): string {
    let best = '';
    let bestScore = Infinity;
    for (const key of keys) {
      const value = score(key);
      if (value < bestScore || best === '') {
        best = key;
        bestScore = value;
      }
    }
    return best;
  }
}
