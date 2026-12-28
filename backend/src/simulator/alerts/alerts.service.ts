import { Injectable, Logger } from '@nestjs/common';
import { Subject } from 'rxjs';
import { Alert, AlertSeverity, AlertStatus, AlertType } from './alert.model';

type AlertDetails = Omit<Alert, 'id' | 'status' | 'timestamp'>;

/**
 * Every alert belongs to a condition (for example "MV-1 is inside zone-2").
 * Dispatching an ongoing condition returns its existing alert, so one that was
 * resolved by hand does not fire again until the condition ends and recurs.
 */
@Injectable()
export class AlertsService {
  private readonly logger = new Logger(AlertsService.name);

  private readonly alerts = new Map<string, Alert>();
  private readonly ongoing = new Map<string, string>(); // condition -> alert id
  private sequence = 0;

  /** Emits an alert whenever it is raised or changes state. */
  public readonly alert$ = new Subject<Alert>();

  dispatchGeofenceBreach(
    shipId: string,
    shipName: string,
    zoneId: string,
    zoneName: string,
  ): Alert {
    return this.raise(this.geofenceKey(shipId, zoneId), {
      type: AlertType.GEOFENCE_BREACH,
      severity: AlertSeverity.CRITICAL,
      message: `Geofence breach: Ship ${shipId} (${shipName}) entered restricted zone "${zoneName}"`,
      shipId,
      shipName,
      zoneId,
      zoneName,
    });
  }

  /**
   * The ship left the zone. An alert nobody has acknowledged stays active;
   * an acknowledged one is resolved.
   */
  endGeofenceBreach(shipId: string, zoneId: string): Alert | null {
    const alert = this.endCondition(this.geofenceKey(shipId, zoneId));
    if (!alert) return null;
    if (alert.status === AlertStatus.ACKNOWLEDGED) return this.resolve(alert);

    alert.clearedAt = new Date().toISOString();
    this.alert$.next(alert);
    return alert;
  }

  /** Resolves every alert about a zone that no longer exists. */
  resolveZoneAlerts(zoneId: string) {
    for (const alert of this.getActiveAlerts()) {
      if (alert.zoneId !== zoneId || !alert.shipId) continue;
      this.ongoing.delete(this.geofenceKey(alert.shipId, zoneId));
      this.resolve(alert);
    }
  }

  dispatchProximityWarning(
    ship1Id: string,
    ship2Id: string,
    distanceKm: number,
  ): Alert {
    const [s1, s2] = [ship1Id, ship2Id].sort();
    const distance = Number(distanceKm.toFixed(2));
    const alert = this.raise(this.proximityKey(s1, s2), {
      type: AlertType.PROXIMITY_WARNING,
      severity: AlertSeverity.WARNING,
      message: `Proximity warning: Ships ${s1} and ${s2} are ${distance} km apart (threshold: 2.0 km)`,
      shipId: s1,
      shipIds: [s1, s2],
      ship1Id: s1,
      ship2Id: s2,
    });
    alert.distance = distance;
    alert.distanceKm = distance;
    return alert;
  }

  resolveProximityWarning(ship1Id: string, ship2Id: string): Alert | null {
    return this.resolveCondition(this.proximityKey(ship1Id, ship2Id));
  }

  dispatchStranded(shipId: string, shipName: string, destination: string) {
    return this.raise(`stranded:${shipId}`, {
      type: AlertType.STRANDED,
      severity: AlertSeverity.CRITICAL,
      message: `Stranded: Ship ${shipId} (${shipName}) has no safe route to ${destination}`,
      shipId,
      shipName,
    });
  }

  resolveStranded(shipId: string) {
    return this.resolveCondition(`stranded:${shipId}`);
  }

  dispatchInsufficientFuel(shipId: string, shipName: string) {
    return this.raise(`low-fuel:${shipId}`, {
      type: AlertType.FUEL,
      severity: AlertSeverity.WARNING,
      message: `Insufficient fuel: Ship ${shipId} (${shipName}) cannot reach its destination on its remaining fuel`,
      shipId,
      shipName,
    });
  }

  resolveInsufficientFuel(shipId: string) {
    return this.resolveCondition(`low-fuel:${shipId}`);
  }

  dispatchOutOfFuel(shipId: string, shipName: string) {
    this.resolveInsufficientFuel(shipId);
    return this.raise(`no-fuel:${shipId}`, {
      type: AlertType.FUEL,
      severity: AlertSeverity.CRITICAL,
      message: `Out of fuel: Ship ${shipId} (${shipName}) is adrift`,
      shipId,
      shipName,
    });
  }

  acknowledgeAlert(id: string): Alert | null {
    const alert = this.alerts.get(id);
    if (!alert) return null;

    if (alert.status === AlertStatus.ACTIVE) {
      alert.status = AlertStatus.ACKNOWLEDGED;
      alert.acknowledgedAt = new Date().toISOString();
      if (alert.clearedAt) return this.resolve(alert);
      this.alert$.next(alert);
    }
    return alert;
  }

  resolveAlert(id: string): Alert | null {
    const alert = this.alerts.get(id);
    return alert ? this.resolve(alert) : null;
  }

  /** Active and acknowledged alerts. */
  getActiveAlerts(): Alert[] {
    return this.getAllAlerts().filter((a) => a.status !== AlertStatus.RESOLVED);
  }

  getAllAlerts(): Alert[] {
    return Array.from(this.alerts.values());
  }

  getAlertById(id: string): Alert | undefined {
    return this.alerts.get(id);
  }

  private geofenceKey(shipId: string, zoneId: string) {
    return `geofence:${shipId}:${zoneId}`;
  }

  private proximityKey(ship1Id: string, ship2Id: string) {
    return `proximity:${[ship1Id, ship2Id].sort().join(':')}`;
  }

  private raise(condition: string, details: AlertDetails): Alert {
    const existing = this.alerts.get(this.ongoing.get(condition) ?? '');
    if (existing) return existing;

    const alert: Alert = {
      ...details,
      id: `alert-${++this.sequence}-${Date.now()}`,
      status: AlertStatus.ACTIVE,
      timestamp: new Date().toISOString(),
    };
    this.alerts.set(alert.id, alert);
    this.ongoing.set(condition, alert.id);
    this.logger.warn(alert.message);
    this.alert$.next(alert);
    return alert;
  }

  /** Forgets the condition and returns its alert if that is still open. */
  private endCondition(condition: string): Alert | null {
    const alert = this.alerts.get(this.ongoing.get(condition) ?? '');
    this.ongoing.delete(condition);
    return alert && alert.status !== AlertStatus.RESOLVED ? alert : null;
  }

  private resolveCondition(condition: string): Alert | null {
    const alert = this.endCondition(condition);
    return alert && this.resolve(alert);
  }

  private resolve(alert: Alert): Alert {
    if (alert.status !== AlertStatus.RESOLVED) {
      alert.status = AlertStatus.RESOLVED;
      alert.resolvedAt = new Date().toISOString();
      this.alert$.next(alert);
    }
    return alert;
  }
}
