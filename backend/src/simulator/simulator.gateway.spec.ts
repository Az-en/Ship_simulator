import { Socket } from 'socket.io';
import { PortsService } from '../ports/ports.service';
import { ShipRoutingService } from '../ship-routing/ship-routing.service';
import { AlertsService } from './alerts/alerts.service';
import { RoleService } from './roles/role.service';
import { SimulatorGateway } from './simulator.gateway';
import { SimulatorService } from './simulator.service';

const makeClient = (id: string) =>
  ({ id, emit: jest.fn() }) as unknown as Socket;
const zone = {
  coordinates: [
    { lat: 28, long: 50 },
    { lat: 28.3, long: 50 },
    { lat: 28.3, long: 50.3 },
  ],
};

describe('SimulatorGateway', () => {
  let gateway: SimulatorGateway;
  let simulator: SimulatorService;
  let alerts: AlertsService;
  const command = makeClient('command');
  const captain = makeClient('captain');
  const viewer = makeClient('viewer');

  beforeEach(async () => {
    const routing = new ShipRoutingService();
    const ports = new PortsService();
    alerts = new AlertsService();
    simulator = new SimulatorService(routing, ports, alerts);
    await Promise.all([
      routing.onModuleInit(),
      ports.onModuleInit(),
      simulator.onModuleInit(),
    ]);
    gateway = new SimulatorGateway(simulator, alerts, new RoleService());
    gateway.handleClaimRole(command, { role: 'COMMAND' });
    gateway.handleClaimRole(captain, { role: 'CAPTAIN', shipId: 'MV-2' });
  });

  afterEach(() => simulator.stopSimulation());

  it('refuses Command actions from captains and viewers', () => {
    for (const client of [captain, viewer]) {
      const results = [
        gateway.handleStartSim(client),
        gateway.handleStopSim(client),
        gateway.handleNewArea(client, zone),
        gateway.handleUpdateArea(client, { id: 'z', ...zone }),
        gateway.handleDeleteArea(client, { id: 'z' }),
        gateway.handleDirectiveStop(client, { shipId: 'MV-2' }),
        gateway.handleDirectiveResume(client, { shipId: 'MV-2' }),
        gateway.handleDirectiveNewCourse(client, {
          shipId: 'MV-2',
          portId: 'MCT-1',
        }),
        gateway.handleDirectiveWaypoint(client, {
          shipId: 'MV-2',
          lat: 25.5,
          lng: 53,
        }),
      ];
      results.forEach((r) =>
        expect(r).toEqual({ error: 'Only Command can do this' }),
      );
    }
    expect(simulator.isRunning()).toBe(false);
    expect(simulator.getRestrictedZones()).toHaveLength(0);
  });

  it('lets Command run the simulator, zones and directives', () => {
    expect(gateway.handleStartSim(command)).toEqual({ status: 'Started' });
    expect(gateway.handleNewArea(command, zone)).toMatchObject({
      status: 'Zone added',
    });
    expect(
      gateway.handleDirectiveStop(command, { shipId: 'MV-9' }),
    ).toMatchObject({ status: 'Stopped' });
  });

  it('rejects a waypoint without numeric coordinates', () => {
    const data = { shipId: 'MV-3', lat: '25.5', lng: 53 };
    expect(
      gateway.handleDirectiveWaypoint(command, data as never),
    ).toHaveProperty('error');
  });

  it('limits captains to alerts about their own ship', () => {
    const own = alerts.dispatchProximityWarning('MV-1', 'MV-2', 1);
    const other = alerts.dispatchGeofenceBreach('MV-5', 'Emerald', 'z', 'Z');
    expect(
      gateway.handleAcknowledgeAlert(captain, { alertId: own.id }),
    ).toMatchObject({ status: 'Acknowledged' });
    expect(
      gateway.handleResolveAlert(captain, { alertId: other.id }),
    ).toHaveProperty('error');
    expect(
      gateway.handleResolveAlert(viewer, { alertId: own.id }),
    ).toHaveProperty('error');
    expect(
      gateway.handleResolveAlert(command, { alertId: other.id }),
    ).toMatchObject({ status: 'Resolved' });
  });

  it('rejects a captain claim for an unknown ship', () => {
    expect(
      gateway.handleClaimRole(viewer, { role: 'CAPTAIN', shipId: 'MV-99' }),
    ).toMatchObject({ success: false });
  });

  it('sends the full state, with paths and zones, to a late joiner', () => {
    gateway.handleStartSim(command);
    gateway.handleNewArea(command, zone);
    simulator.tick();

    const late = makeClient('late');
    gateway.handleConnection(late);
    const [event, state] = (late.emit as jest.Mock).mock.calls[0] as [
      string,
      { ships: { path: unknown[] }[]; zones: unknown[]; running: boolean },
    ];
    expect(event).toBe('initialState');
    expect(state.ships).toHaveLength(15);
    expect(state.ships.every((s) => s.path.length > 0)).toBe(true);
    expect(state.zones).toHaveLength(1);
    expect(state.running).toBe(true);
  });
});
