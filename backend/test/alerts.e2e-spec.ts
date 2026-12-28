import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { io, Socket } from 'socket.io-client';
import request from 'supertest';
import { Alert } from '../src/simulator/alerts/alert.model';
import { AppModule } from './../src/app.module';

interface Ack {
  error?: string;
  success?: boolean;
  alert?: Alert;
}

describe('Fleet over WebSocket (e2e)', () => {
  let app: INestApplication<Server>;
  let command: Socket;
  let captain: Socket;

  const once = <T>(socket: Socket, event: string) =>
    new Promise<T>((resolve) => socket.once(event, resolve));
  const send = (socket: Socket, event: string, data: object = {}) =>
    socket.emitWithAck(event, data) as Promise<Ack>;
  const connect = async () => {
    const { port } = app.getHttpServer().address() as AddressInfo;
    const socket = io(`http://127.0.0.1:${port}`, { forceNew: true });
    const state = await once<{ zones: unknown[]; ships: unknown[] }>(
      socket,
      'initialState',
    );
    return { socket, state };
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    await app.listen(0, '127.0.0.1');
    command = (await connect()).socket;
    captain = (await connect()).socket;
    await send(command, 'claimRole', { role: 'COMMAND' });
    await send(captain, 'claimRole', { role: 'CAPTAIN', shipId: 'MV-1' });
  });

  afterAll(async () => {
    await send(command, 'stopSimulator');
    command.close();
    captain.close();
    await app.close();
  });

  it('has no REST routes that change state', async () => {
    const server = app.getHttpServer();
    await request(server).post('/simulator/start').expect(404);
    await request(server).post('/simulator/zones').send({}).expect(404);
    await request(server).get('/simulator/alerts').expect(200);
  });

  it('shares a zone and its breach alert with everyone', async () => {
    // MV-1 starts at [26.55, 56.2]
    const zone = {
      name: 'Blockade',
      coordinates: [
        [
          { lat: 26.4, lng: 56.05 },
          { lat: 26.7, lng: 56.05 },
          { lat: 26.7, lng: 56.35 },
          { lat: 26.4, lng: 56.35 },
        ],
      ],
    };
    expect(await send(captain, 'NewRestrictidArea', zone)).toHaveProperty(
      'error',
    );

    const zones = once<unknown[]>(captain, 'zones');
    const alert = once<Alert>(captain, 'alert');
    await send(command, 'NewRestrictidArea', zone);
    expect(await zones).toHaveLength(1);
    expect(await alert).toMatchObject({ zoneName: 'Blockade' });

    const late = await connect();
    expect(late.state.zones).toHaveLength(1);
    expect(late.state.ships).toHaveLength(15);
    late.socket.close();
  });

  it('gives both clients the same fleet update', async () => {
    const both = [once(command, 'fleetUpdate'), once(captain, 'fleetUpdate')];
    await send(command, 'startSimulator');
    const [a, b] = await Promise.all(both);
    expect(a).toEqual(b);
  });
});
