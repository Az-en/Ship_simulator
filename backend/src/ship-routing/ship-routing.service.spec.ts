import { readFileSync } from 'fs';
import { join } from 'path';
import {
  createSafetyBuffer,
  isPointInRing,
  LatLngTuple,
  segmentCrossesRing,
} from '../utils/geoMath';
import { ShipRoutingService } from './ship-routing.service';

const scenario = JSON.parse(
  readFileSync(join(__dirname, '../../data/fleet.json'), 'utf-8'),
) as {
  navigableWater: LatLngTuple[];
  ports: { id: string; position: LatLngTuple }[];
  fleet: { shipId: string; position: LatLngTuple; destination: string }[];
};
const port = (id: string) => scenario.ports.find((p) => p.id === id)!.position;

/** A buffered box, as the simulator would pass it. */
const box = (south: number, north: number, west: number, east: number) =>
  createSafetyBuffer([
    { lat: south, lng: west },
    { lat: north, lng: west },
    { lat: north, lng: east },
    { lat: south, lng: east },
  ]);

describe('ShipRoutingService', () => {
  let service: ShipRoutingService;

  beforeEach(async () => {
    service = new ShipRoutingService();
    await service.onModuleInit();
  });

  it.each(scenario.fleet)(
    'routes $shipId to its port without leaving the water',
    ({ position, destination }) => {
      const path = service.calculatePath(position, port(destination));
      expect(path.at(-1)).toEqual(port(destination));

      const points = [position, ...path];
      points.slice(1).forEach((point, i) => {
        expect(
          segmentCrossesRing(points[i], point, scenario.navigableWater),
        ).toBe(false);
      });
    },
  );

  it('connects every pair of ports', () => {
    for (const from of scenario.ports) {
      for (const to of scenario.ports) {
        expect(
          service.calculatePath(from.position, to.position).length,
        ).toBeGreaterThan(0);
      }
    }
  });

  it('avoids a zone small enough to fit between grid nodes', () => {
    const start: LatLngTuple = [25.7, 53.0];
    const path = service.calculatePath(start, port('MCT-1'));
    const lat = (path[8][0] + path[9][0]) / 2;
    const lng = (path[8][1] + path[9][1]) / 2;
    const zone = box(lat - 0.02, lat + 0.02, lng - 0.02, lng + 0.02);
    expect(service.isPathClear(start, path, zone)).toBe(false);

    service.setZones([zone]);
    const detour = service.calculatePath(start, port('MCT-1'));
    expect(detour.length).toBeGreaterThan(0);
    expect(service.isPathClear(start, detour, zone)).toBe(true);
  });

  it('finds no path to a port covered by a zone', () => {
    service.setZones([box(23.6, 24.3, 58.1, 58.95)]);
    expect(service.calculatePath([26.55, 56.2], port('MCT-1'))).toEqual([]);
  });

  it('leads a ship out of a zone without going back in', () => {
    const start: LatLngTuple = [25.7, 53.0];
    const zone = box(25.4, 26.0, 52.7, 53.3);
    service.setZones([zone]);

    const path = service.calculatePath(start, port('MCT-1'));
    const inside = path.map((point) => isPointInRing(point, zone));
    const exit = inside.indexOf(false);
    expect(path.at(-1)).toEqual(port('MCT-1'));
    expect(service.isPathClear(path[exit], path.slice(exit + 1), zone)).toBe(
      true,
    );
  });

  it('restores the full grid when zones are removed', () => {
    const before = service.getNodeCount();
    service.setZones([box(25, 26, 52, 53)]);
    expect(service.getNodeCount()).toBeLessThan(before);
    service.setZones([]);
    expect(service.getNodeCount()).toBe(before);
  });
});
