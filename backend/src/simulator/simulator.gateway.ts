import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { SIM_TIME_SCALE } from '../config';
import { AlertsService } from './alerts/alerts.service';
import { RoleService } from './roles/role.service';
import { RestrictidAreaType, SimulatorService } from './simulator.service';

const COMMAND_ONLY = { error: 'Only Command can do this' };

@WebSocketGateway({ cors: true })
export class SimulatorGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server: Server;
  private readonly logger = new Logger(SimulatorGateway.name);

  constructor(
    private readonly simulatorService: SimulatorService,
    private readonly alertsService: AlertsService,
    private readonly roleService: RoleService,
  ) {
    this.simulatorService.fleetUpdate$.subscribe((fleet) =>
      this.server?.emit('fleetUpdate', fleet),
    );
    this.simulatorService.zones$.subscribe((zones) =>
      this.server?.emit('zones', zones),
    );
    this.simulatorService.running$.subscribe((running) =>
      this.server?.emit('simulatorState', { running }),
    );
    this.alertsService.alert$.subscribe((alert) => {
      this.server?.emit('alert', alert);
      this.server?.emit('alerts', this.alertsService.getActiveAlerts());
    });
  }

  // ─── Connections and roles ─────────────────────────────────

  /** Sends the full current state, so late joiners match everyone else. */
  handleConnection(client: Socket) {
    this.logger.log(`Client connected: ${client.id}`);
    client.emit('initialState', {
      ships: this.simulatorService.getShips().map((ship) => ship.getData()),
      zones: this.simulatorService.getRestrictedZones(),
      alerts: this.alertsService.getActiveAlerts(),
      roleState: this.roleService.getRoleState(),
      running: this.simulatorService.isRunning(),
      timeScale: SIM_TIME_SCALE,
    });
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`Client disconnected: ${client.id}`);
    this.roleService.releaseRole(client.id);
    this.broadcastRoles();
  }

  @SubscribeMessage('getRoleState')
  handleGetRoleState() {
    return this.roleService.getRoleState();
  }

  @SubscribeMessage('claimRole')
  handleClaimRole(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { role: 'COMMAND' | 'CAPTAIN'; shipId?: string },
  ) {
    let result: { success: boolean; error?: string };
    if (data?.role === 'COMMAND') {
      result = this.roleService.claimCommand(client.id);
    } else if (
      data?.role === 'CAPTAIN' &&
      data.shipId &&
      this.simulatorService.hasShip(data.shipId)
    ) {
      result = this.roleService.claimCaptain(client.id, data.shipId);
    } else {
      result = { success: false, error: 'Invalid role or ship' };
    }

    if (result.success) this.broadcastRoles();
    return result;
  }

  @SubscribeMessage('releaseRole')
  handleReleaseRole(@ConnectedSocket() client: Socket) {
    this.roleService.releaseRole(client.id);
    this.broadcastRoles();
    return { success: true };
  }

  private broadcastRoles() {
    this.server?.emit('roleState', this.roleService.getRoleState());
  }

  private isCommand(client: Socket) {
    return this.roleService.getSessionRole(client.id)?.role === 'COMMAND';
  }

  // ─── Simulator controls ────────────────────────────────────

  @SubscribeMessage('startSimulator')
  handleStartSim(@ConnectedSocket() client: Socket) {
    if (!this.isCommand(client)) return COMMAND_ONLY;
    return this.simulatorService.startSimulation();
  }

  @SubscribeMessage('stopSimulator')
  handleStopSim(@ConnectedSocket() client: Socket) {
    if (!this.isCommand(client)) return COMMAND_ONLY;
    return this.simulatorService.stopSimulation();
  }

  // ─── Restricted zones ──────────────────────────────────────

  @SubscribeMessage('NewRestrictidArea')
  handleNewArea(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: RestrictidAreaType,
  ) {
    if (!this.isCommand(client)) return COMMAND_ONLY;
    if (!data?.coordinates) return { error: 'No Polygon was sent' };
    return this.simulatorService.handleNewArea(data);
  }

  @SubscribeMessage('UpdateRestrictedArea')
  handleUpdateArea(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: RestrictidAreaType,
  ) {
    if (!this.isCommand(client)) return COMMAND_ONLY;
    if (!data?.id || !data.coordinates) {
      return { error: 'id and coordinates are required' };
    }
    return this.simulatorService.handleUpdateArea(data);
  }

  @SubscribeMessage('DeleteRestrictedArea')
  handleDeleteArea(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { id: string },
  ) {
    if (!this.isCommand(client)) return COMMAND_ONLY;
    if (!data?.id) return { error: 'id is required' };
    return this.simulatorService.handleDeleteArea(data.id);
  }

  // ─── Alerts ────────────────────────────────────────────────

  @SubscribeMessage('getAlerts')
  handleGetAlerts() {
    return { alerts: this.alertsService.getActiveAlerts() };
  }

  @SubscribeMessage('acknowledgeAlert')
  handleAcknowledgeAlert(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { alertId: string },
  ) {
    const error = this.checkAlertAccess(client, data?.alertId);
    if (error) return { error };
    const alert = this.alertsService.acknowledgeAlert(data.alertId);
    return { status: 'Acknowledged', alert };
  }

  @SubscribeMessage('resolveAlert')
  handleResolveAlert(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { alertId: string },
  ) {
    const error = this.checkAlertAccess(client, data?.alertId);
    if (error) return { error };
    const alert = this.alertsService.resolveAlert(data.alertId);
    return { status: 'Resolved', alert };
  }

  /** Command may handle any alert, a captain only those about their ship. */
  private checkAlertAccess(client: Socket, alertId?: string): string | null {
    if (!alertId) return 'alertId is required';
    const session = this.roleService.getSessionRole(client.id);
    if (!session) return 'Claim a role first';

    const alert = this.alertsService.getAlertById(alertId);
    if (!alert) return 'Alert not found';
    if (session.role === 'COMMAND') return null;

    const shipIds = alert.shipIds ?? [alert.shipId];
    return shipIds.includes(session.shipId)
      ? null
      : 'Captains can only handle alerts for their own ship';
  }

  // ─── Directives ────────────────────────────────────────────

  @SubscribeMessage('DirectiveStop')
  handleDirectiveStop(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { shipId: string },
  ) {
    if (!this.isCommand(client)) return COMMAND_ONLY;
    if (!data?.shipId) return { error: 'shipId is required' };
    return this.simulatorService.handleDirectiveStop(data.shipId);
  }

  @SubscribeMessage('DirectiveNewCourse')
  handleDirectiveNewCourse(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    data: { shipId: string; portId?: string; destination?: string },
  ) {
    if (!this.isCommand(client)) return COMMAND_ONLY;
    const portId = data?.portId || data?.destination;
    if (!data?.shipId || !portId) {
      return { error: 'shipId and portId are required' };
    }
    return this.simulatorService.handleDirectiveNewCourse(data.shipId, portId);
  }

  @SubscribeMessage('DirectiveWaypoint')
  handleDirectiveWaypoint(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { shipId: string; lat: number; lng: number },
  ) {
    if (!this.isCommand(client)) return COMMAND_ONLY;
    if (
      !data?.shipId ||
      !Number.isFinite(data.lat) ||
      !Number.isFinite(data.lng)
    ) {
      return { error: 'shipId and numeric lat and lng are required' };
    }
    return this.simulatorService.handleDirectiveWaypoint(data.shipId, [
      data.lat,
      data.lng,
    ]);
  }

  @SubscribeMessage('DirectiveResume')
  handleDirectiveResume(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { shipId: string },
  ) {
    if (!this.isCommand(client)) return COMMAND_ONLY;
    if (!data?.shipId) return { error: 'shipId is required' };
    return this.simulatorService.handleDirectiveResume(data.shipId);
  }
}
