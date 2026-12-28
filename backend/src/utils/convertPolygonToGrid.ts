import {
  isPointInRing,
  LatLngTuple,
  segmentCrossesRing,
  segmentTouchesArea,
} from './geoMath';

/** Grid spacing in degrees; 0.1 is roughly 11 km. */
export const RESOLUTION = 0.1;

const NEIGHBOR_OFFSETS = [-1, 0, 1]
  .flatMap((dLat) => [-1, 0, 1].map((dLng) => [dLat, dLng]))
  .filter(([dLat, dLng]) => dLat !== 0 || dLng !== 0);

export interface GridNode {
  lat: number;
  lng: number;
  neighbors: string[]; // Keys of neighbours for O(1) lookup
}

export type NavGrid = Record<string, GridNode>;

export interface ScenarioData {
  boundingBox: { north: number; south: number; east: number; west: number };
  navigableWater: LatLngTuple[];
}

/** Bounding-box check so that most edges skip the exact geometry test. */
function isNearRing(a: LatLngTuple, b: LatLngTuple, ring: LatLngTuple[]) {
  return [0, 1].every((axis) => {
    const values = ring.map((p) => p[axis]);
    return (
      Math.max(a[axis], b[axis]) >= Math.min(...values) &&
      Math.min(a[axis], b[axis]) <= Math.max(...values)
    );
  });
}

/**
 * Builds the routing grid: nodes in navigable water and outside every zone,
 * joined to their neighbours unless the edge would cross land or a zone.
 */
export function buildNavigableGrid(
  { boundingBox, navigableWater }: ScenarioData,
  zones: LatLngTuple[][] = [],
): NavGrid {
  const grid: NavGrid = {};
  const key = (row: number, col: number) => `${row}_${col}`;
  const rows = Math.round((boundingBox.north - boundingBox.south) / RESOLUTION);
  const cols = Math.round((boundingBox.east - boundingBox.west) / RESOLUTION);

  for (let row = 0; row <= rows; row++) {
    for (let col = 0; col <= cols; col++) {
      const lat = Number((boundingBox.south + row * RESOLUTION).toFixed(4));
      const lng = Number((boundingBox.west + col * RESOLUTION).toFixed(4));
      if (
        isPointInRing([lat, lng], navigableWater) &&
        !zones.some((zone) => isPointInRing([lat, lng], zone))
      ) {
        grid[key(row, col)] = { lat, lng, neighbors: [] };
      }
    }
  }

  for (const [nodeKey, node] of Object.entries(grid)) {
    const [row, col] = nodeKey.split('_').map(Number);
    const from: LatLngTuple = [node.lat, node.lng];
    for (const [dRow, dCol] of NEIGHBOR_OFFSETS) {
      const neighborKey = key(row + dRow, col + dCol);
      const neighbor = grid[neighborKey];
      if (!neighbor) continue;
      const to: LatLngTuple = [neighbor.lat, neighbor.lng];
      const blocked =
        segmentCrossesRing(from, to, navigableWater) ||
        zones.some(
          (zone) =>
            isNearRing(from, to, zone) && segmentTouchesArea(from, to, zone),
        );
      if (!blocked) node.neighbors.push(neighborKey);
    }
  }
  return grid;
}
