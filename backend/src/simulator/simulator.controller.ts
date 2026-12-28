import { Controller, Get, Query } from '@nestjs/common';
import { AlertsService } from './alerts/alerts.service';
import { SimulatorService } from './simulator.service';

/** Read-only: changes go through the gateway, which checks roles. */
@Controller('simulator')
export class SimulatorController {
  constructor(
    private readonly simulatorService: SimulatorService,
    private readonly alertsService: AlertsService,
  ) {}

  @Get('alerts')
  getAlerts(@Query('all') all?: string) {
    if (all === 'true' || all === '1') {
      return this.alertsService.getAllAlerts();
    }
    return this.alertsService.getActiveAlerts();
  }

  @Get('zones')
  getRestrictedZones() {
    return this.simulatorService.getRestrictedZones();
  }
}
