import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocketServer } from 'ws';
import { HaLogger, HaWebSocketClient } from '../src/haClient.js';

const noopLog: HaLogger = {
  info: () => {},
  warn: () => {},
  error: () => {},
  debug: () => {},
};

describe('HaWebSocketClient', () => {
  let wss: WebSocketServer | null = null;

  afterEach(async () => {
    if (wss) {
      await new Promise<void>((resolve) => wss!.close(() => resolve()));
      wss = null;
    }
  });

  it('authenticates, loads initial states, subscribes to state_changed, and calls services', async () => {
    wss = new WebSocketServer({ port: 0 });
    const address = wss.address() as { port: number };
    const receivedCalls: Array<Record<string, unknown>> = [];

    wss.on('connection', (socket) => {
      socket.send(JSON.stringify({ type: 'auth_required', ha_version: '2026.1.0' }));
      socket.on('message', (raw) => {
        const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
        if (msg.type === 'auth') {
          expect(msg.access_token).toBe('test-token');
          socket.send(JSON.stringify({ type: 'auth_ok' }));
        } else if (msg.type === 'get_states') {
          socket.send(
            JSON.stringify({
              id: msg.id,
              type: 'result',
              success: true,
              result: [
                {
                  entity_id: 'sensor.dishwasher_operation_state',
                  state: 'ready',
                  attributes: {},
                },
              ],
            }),
          );
        } else if (msg.type === 'subscribe_events') {
          socket.send(JSON.stringify({ id: msg.id, type: 'result', success: true, result: null }));
          setTimeout(() => {
            socket.send(
              JSON.stringify({
                type: 'event',
                event: {
                  event_type: 'state_changed',
                  data: {
                    entity_id: 'sensor.dishwasher_operation_state',
                    new_state: {
                      entity_id: 'sensor.dishwasher_operation_state',
                      state: 'run',
                      attributes: {},
                    },
                  },
                },
              }),
            );
          }, 20);
        } else if (msg.type === 'call_service') {
          receivedCalls.push(msg);
          socket.send(JSON.stringify({ id: msg.id, type: 'result', success: true, result: {} }));
        }
      });
    });

    const client = new HaWebSocketClient(`ws://127.0.0.1:${address.port}`, 'test-token', noopLog);
    const stateChangedPromise = new Promise<string>((resolve) => {
      (client as EventEmitter).once('stateChanged', (entityId: string, newState: { state: string }) => {
        resolve(`${entityId}=${newState.state}`);
      });
    });

    await client.connect();
    expect(client.getState('sensor.dishwasher_operation_state')?.state).toBe('ready');

    const changed = await stateChangedPromise;
    expect(changed).toBe('sensor.dishwasher_operation_state=run');

    await client.callService('button', 'press', {}, { entity_id: 'button.dishwasher_start' });
    expect(receivedCalls).toHaveLength(1);
    expect(receivedCalls[0].domain).toBe('button');
    expect(receivedCalls[0].service).toBe('press');

    client.disconnect();
  });

  it('rejects on auth_invalid', async () => {
    wss = new WebSocketServer({ port: 0 });
    const address = wss.address() as { port: number };
    const errSpy = vi.fn();

    wss.on('connection', (socket) => {
      socket.send(JSON.stringify({ type: 'auth_required' }));
      socket.on('message', () => {
        socket.send(JSON.stringify({ type: 'auth_invalid', message: 'Invalid access token' }));
      });
    });

    const client = new HaWebSocketClient(`ws://127.0.0.1:${address.port}`, 'bad-token', {
      ...noopLog,
      error: errSpy,
    });

    await expect(client.connect()).rejects.toThrow(/authentication failed/i);
    expect(errSpy).toHaveBeenCalled();
    client.disconnect();
  });
});
