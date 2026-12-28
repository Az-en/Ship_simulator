import { FUEL_TONS_PER_NM } from '../../config';
import { Ship, ShipConfig, Status } from './ship.model';

const makeShip = (overrides: Partial<ShipConfig> = {}) =>
  new Ship({
    shipId: 'MV-T',
    name: 'Tester',
    destination: 'MCT-1',
    position: [25, 57],
    speed: 12,
    heading: 0,
    fuel: 5000,
    cargo: 'crude oil',
    ...overrides,
  });

describe('Ship', () => {
  it('covers speed x time, on any heading', () => {
    for (const target of [
      [26, 57],
      [25, 58],
    ] as [number, number][]) {
      const ship = makeShip();
      ship.setRoute([target]);
      const before = ship.remainingNm();
      ship.advance(1);
      expect(before - ship.remainingNm()).toBeCloseTo(12, 1);
    }
  });

  it.each([
    ['north', [26, 57], 0],
    ['east', [25, 58], 90],
    ['south', [24, 57], 180],
    ['west', [25, 56], 270],
  ] as [string, [number, number], number][])(
    'reports a compass heading going %s',
    (_, target, heading) => {
      const ship = makeShip();
      ship.setRoute([target]);
      ship.advance(0.1);
      expect(ship.getData().heading).toBe(heading);
    },
  );

  it('carries leftover distance past a waypoint', () => {
    const ship = makeShip();
    ship.setRoute([
      [25.05, 57],
      [26, 57],
    ]);
    ship.advance(1);
    expect(ship.getPosition().lat).toBeCloseTo(25.2, 5);
  });

  it('puts the path in one snapshot per change, unaffected by getData()', () => {
    const ship = makeShip();
    ship.setRoute([[26, 57]]);
    ship.getData();
    expect(ship.takeSnapshot()).toHaveProperty('path');
    expect(ship.takeSnapshot()).not.toHaveProperty('path');
    expect(ship.getData().path).toHaveLength(1);
  });

  it('shows REROUTING until the new route has been broadcast', () => {
    const ship = makeShip();
    ship.beginReroute();
    expect(ship.takeSnapshot().status).toBe(Status.REROUTING);
    ship.setRoute([[26, 57]]);
    expect(ship.takeSnapshot().status).toBe(Status.REROUTING);
    expect(ship.takeSnapshot().status).toBe(Status.NORMAL);
  });

  it('sails again after being stranded or arriving', () => {
    const ship = makeShip();
    ship.setRoute([]);
    expect(ship.getData()).toMatchObject({ status: Status.STRANDED, speed: 0 });

    ship.setRoute([[25.1, 57]]);
    ship.advance(1);
    expect(ship.getStatus()).toBe(Status.ARRIVED);

    ship.setRoute([[26, 57]]);
    ship.advance(1);
    expect(ship.getData()).toMatchObject({ status: Status.NORMAL, speed: 12 });
    expect(ship.getPosition().lat).toBeGreaterThan(25.2);
  });

  it('stays held when its route changes', () => {
    const ship = makeShip();
    ship.hold();
    ship.setRoute([[26, 57]]);
    ship.advance(1);
    expect(ship.getStatus()).toBe(Status.STOPPED);
    expect(ship.getPosition().lat).toBe(25);
  });

  it('flags too little fuel, keeps sailing, and stops when empty', () => {
    const ship = makeShip({ fuel: 30 * FUEL_TONS_PER_NM });
    ship.setRoute([[26, 57]]); // 60 nm
    ship.advance(1);
    expect(ship.getData()).toMatchObject({
      status: Status.INSUFFICIENT_FUEL,
      speed: 12,
      canReachDestination: false,
    });

    ship.advance(10);
    expect(ship.getData()).toMatchObject({
      status: Status.OUT_OF_FUEL,
      speed: 0,
      fuel: 0,
    });
    expect(ship.getPosition().lat).toBeCloseTo(25.5, 5);
  });
});
