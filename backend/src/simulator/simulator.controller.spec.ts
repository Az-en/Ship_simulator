import { Test, TestingModule } from '@nestjs/testing';
import { SimulatorController } from './simulator.controller';
import { SimulatorService } from './simulator.service';
import { AlertsService } from './alerts/alerts.service';
import { AlertStatus, AlertType, AlertSeverity } from './alerts/alert.model';

describe('SimulatorController', () => {
  let controller: SimulatorController;

  const mockSimulatorService = {
    getRestrictedZones: jest.fn().mockReturnValue([]),
  };

  const mockAlertsService = {
    getActiveAlerts: jest.fn().mockReturnValue([
      {
        id: 'alert-1',
        type: AlertType.GEOFENCE_BREACH,
        severity: AlertSeverity.CRITICAL,
        status: AlertStatus.ACTIVE,
        shipId: 'MV-1',
        zoneName: 'Test Zone',
        timestamp: new Date().toISOString(),
      },
    ]),
    getAllAlerts: jest.fn().mockReturnValue([]),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [SimulatorController],
      providers: [
        { provide: SimulatorService, useValue: mockSimulatorService },
        { provide: AlertsService, useValue: mockAlertsService },
      ],
    }).compile();

    controller = module.get<SimulatorController>(SimulatorController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('should return active alerts on GET /simulator/alerts', () => {
    const alerts = controller.getAlerts();
    expect(alerts).toBeDefined();
    expect(alerts.length).toBe(1);
    expect(alerts[0].shipId).toBe('MV-1');
  });
});
