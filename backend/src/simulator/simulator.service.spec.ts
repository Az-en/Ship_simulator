import { PortsService } from '../ports/ports.service';
import { ShipRoutingService } from '../ship-routing/ship-routing.service';
import { calculateDistanceKm } from '../utils/geoMath';
import { AlertStatus, AlertType } from './alerts/alert.model';
import { AlertsService } from './alerts/alerts.service';
import { Status } from './ship/ship.model';
import { FleetSnapshot, SimulatorService } from './simulator.service';

const box = (south: number, north: number, west: number, east: number) => ({
  coordinates: [
    { lat: south, long: west },
    { lat: north, long: west },
    { lat: north, long: east },
    { lat: south, long: east },
  ],
});
const around = (lat: number, lng: number, size: number) =>
  box(lat - size, lat + size, lng - size, lng + size);
const backgroundWork = () => new Promise((resolve) => setTimeout(resolve, 100));

describe('SimulatorService', () => {
  let service: SimulatorService;
  let alerts: AlertsService;
  let snapshots: FleetSnapshot[];

  const ship = (id: string) =>
    service.getShips().find((s) => s.getId() === id)!;
  const inSnapshot = (id: string) =>
    snapshots.at(-1)!.find((s) => s.shipId === id)!;
  const alertsFor = (id: string, type: AlertType) =>
    alerts.getAllAlerts().filter((a) => a.shipId === id && a.type === type);

  beforeEach(async () => {
    const routing = new ShipRoutingService();
    const ports = new PortsService();
    alerts = new AlertsService();
    service = new SimulatorService(routing, ports, alerts);
    await Promise.all([
      routing.onModuleInit(),
      ports.onModuleInit(),
      service.onModuleInit(),
    ]);
    snapshots = [];
    service.fleetUpdate$.subscribe((s) => snapshots.push(s));
    service.startSimulation();
  });

  afterEach(() => service.stopSimulation());

  it('starts all 15 ships on a route and flags only MV-7 for fuel', () => {
    expect(service.getShips()).toHaveLength(15);
    expect(service.getShips().filter((s) => s.isStranded())).toHaveLength(0);
    expect(
      service
        .getShips()
        .filter((s) => !s.canReachDestination())
        .map((s) => s.getId()),
    ).toEqual(['MV-7']);
    expect(alertsFor('MV-7', AlertType.FUEL)).toHaveLength(1);
  });

  it('refuses to start twice', () => {
    expect(service.startSimulation()).toHaveProperty('error');
  });

  it('warns when two ships are within 2 km', () => {
    const a = ship('MV-1').getPosition();
    const b = ship('MV-2').getPosition();
    b.lat = a.lat + 0.009;
    b.long = a.long;
    service.tick();
    expect(
      alerts
        .getActiveAlerts()
        .some(
          (x) =>
            x.type === AlertType.PROXIMITY_WARNING &&
            x.shipIds?.join() === 'MV-1,MV-2' &&
            x.distance! <= 2,
        ),
    ).toBe(true);
  });

  it('reroutes around a small zone and never breaches it', async () => {
    const path = ship('MV-3').getPath()!;
    const lat = (path[8][0] + path[9][0]) / 2;
    const lng = (path[8][1] + path[9][1]) / 2;
    service.handleNewArea(around(lat, lng, 0.02));
    expect(inSnapshot('MV-3').status).toBe(Status.REROUTING);
    await backgroundWork();
    for (let i = 0; i < 1600; i++) service.tick();
    expect(ship('MV-3').isArrived()).toBe(true);
    expect(alertsFor('MV-3', AlertType.GEOFENCE_BREACH)).toHaveLength(0);
  });

  it('alerts at once and sends the escape route for a ship inside a zone', async () => {
    const { lat, long } = ship('MV-3').getPosition();
    service.handleNewArea(around(lat, long, 0.3));
    expect(alertsFor('MV-3', AlertType.GEOFENCE_BREACH)).toHaveLength(1);
    await backgroundWork();
    service.tick();
    expect(inSnapshot('MV-3')).toHaveProperty('path');

    for (let i = 0; i < 200; i++) service.tick();
    const breaches = alertsFor('MV-3', AlertType.GEOFENCE_BREACH);
    expect(breaches).toHaveLength(1);
    expect(breaches[0].status).toBe(AlertStatus.ACTIVE);
    expect(breaches[0].clearedAt).toBeDefined();
  });

  it('strands a ship whose port is covered, and frees it when the zone goes', async () => {
    const zone = service.handleNewArea(box(23.6, 24.3, 58.1, 58.95));
    await backgroundWork();
    expect(ship('MV-1').getStatus()).toBe(Status.REROUTING); // not broadcast yet
    service.tick();
    service.tick();
    expect(inSnapshot('MV-1').status).toBe(Status.STRANDED);
    expect(alertsFor('MV-1', AlertType.STRANDED)[0].status).toBe(
      AlertStatus.ACTIVE,
    );

    service.handleDeleteArea((zone as { zoneId: string }).zoneId);
    await backgroundWork();
    expect(ship('MV-1').isStranded()).toBe(false);
    expect(alertsFor('MV-1', AlertType.STRANDED)[0].status).toBe(
      AlertStatus.RESOLVED,
    );
  });

  it('gets a stranded ship moving with a new course', async () => {
    service.handleNewArea(box(23.6, 24.3, 58.1, 58.95));
    await backgroundWork();
    service.handleDirectiveNewCourse('MV-1', 'SOH-1');
    const before = { ...ship('MV-1').getPosition() };
    service.tick();
    expect(ship('MV-1').getPosition()).not.toEqual(before);
  });

  it('keeps a held ship held when a zone changes its route', async () => {
    service.handleDirectiveStop('MV-3');
    const [lat, lng] = ship('MV-3').getPath()![8];
    service.handleNewArea(around(lat, lng, 0.15));
    await backgroundWork();
    const before = { ...ship('MV-3').getPosition() };
    service.tick();
    service.tick();
    expect(inSnapshot('MV-3').status).toBe(Status.STOPPED);
    expect(ship('MV-3').getPosition()).toEqual(before);

    service.handleDirectiveResume('MV-3');
    service.tick();
    expect(ship('MV-3').getPosition()).not.toEqual(before);
  });

  describe('waypoints', () => {
    const waypoint: [number, number] = [26.4, 52.5];

    it('sails through the waypoint, then on to the original port', () => {
      const port = ship('MV-3').getPath()!.at(-1);
      service.handleDirectiveStop('MV-3');
      expect(service.handleDirectiveWaypoint('MV-3', waypoint)).toMatchObject({
        status: 'Diverted',
      });
      expect(inSnapshot('MV-3')).toMatchObject({ waypoint, speed: 16 });
      expect(ship('MV-3').getPath()).toContainEqual(waypoint);

      let closestKm = Infinity;
      for (let i = 0; i < 2000 && !ship('MV-3').isArrived(); i++) {
        service.tick();
        const { lat, long } = ship('MV-3').getPosition();
        closestKm = Math.min(
          closestKm,
          calculateDistanceKm(
            { lat, lng: long },
            { lat: waypoint[0], lng: waypoint[1] },
          ),
        );
      }
      expect(closestKm).toBeLessThan(0.5); // one tick is about 0.5 km
      expect(ship('MV-3').isArrived()).toBe(true);
      expect(ship('MV-3').getCoordinates()).toEqual(port);
      expect(ship('MV-3').getWaypoint()).toBeNull();
    });

    it('refuses points on land or inside a zone and keeps the old route', () => {
      service.handleNewArea(around(...waypoint, 0.1));
      const path = [...ship('MV-3').getPath()!];
      expect(service.handleDirectiveWaypoint('MV-3', [24, 45])).toHaveProperty(
        'error',
      );
      expect(service.handleDirectiveWaypoint('MV-3', waypoint)).toHaveProperty(
        'error',
      );
      expect(ship('MV-3').getPath()).toEqual(path);
      expect(ship('MV-3').getWaypoint()).toBeNull();
    });

    it('keeps the waypoint when a zone only blocks the way to it', async () => {
      service.handleDirectiveWaypoint('MV-3', waypoint);
      const [lat, lng] = ship('MV-3').getPath()![3];
      service.handleNewArea(around(lat, lng, 0.05));
      await backgroundWork();
      expect(ship('MV-3').getPath()).toContainEqual(waypoint);
    });

    it('drops the waypoint when a zone covers it', async () => {
      service.handleDirectiveWaypoint('MV-3', waypoint);
      service.handleNewArea(around(...waypoint, 0.1));
      await backgroundWork();
      expect(ship('MV-3').getWaypoint()).toBeNull();
      expect(ship('MV-3').isStranded()).toBe(false);
    });

    it('drops the waypoint when a new port is set', () => {
      service.handleDirectiveWaypoint('MV-3', waypoint);
      service.handleDirectiveNewCourse('MV-3', 'DOH-1');
      expect(ship('MV-3').getWaypoint()).toBeNull();
      expect(ship('MV-3').getPath()).not.toContainEqual(waypoint);
    });
  });

  it('moves a zone when it is edited', () => {
    const added = service.handleNewArea({
      id: 'z1',
      ...box(25, 25.5, 58, 58.5),
    });
    expect(added).toMatchObject({ zoneId: 'z1' });
    service.handleUpdateArea({ id: 'z1', ...box(28, 28.5, 50, 50.5) });
    expect(service.getRestrictedZones()).toHaveLength(1);
    expect(service.getRestrictedZones()[0].coordinates[0].lat).toBe(28);
  });

  it('rejects unusable zones and unknown targets', () => {
    const bowTie = [
      { lat: 25, long: 52 },
      { lat: 26, long: 53 },
      { lat: 26, long: 52 },
      { lat: 25, long: 53 },
    ];
    expect(service.handleNewArea({ coordinates: bowTie })).toHaveProperty(
      'error',
    );
    expect(
      service.handleNewArea({ coordinates: bowTie.slice(0, 2) }),
    ).toHaveProperty('error');
    expect(service.handleDeleteArea('nope')).toHaveProperty('error');
    expect(service.handleDirectiveStop('nope')).toHaveProperty('error');
    expect(service.handleDirectiveNewCourse('MV-1', 'nope')).toHaveProperty(
      'error',
    );
    expect(service.getRestrictedZones()).toHaveLength(0);
  });
});
