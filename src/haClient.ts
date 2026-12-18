import { EventEmitter } from 'node:events';
import WebSocket from 'ws';

export interface HaState {
  entity_id: string;
  state: string;
  attributes: Record<string, unknown>;
  last_changed?: string;
  last_updated?: string;
}

export interface HaLogger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
  debug(message: string): void;
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Minimal, resilient Home Assistant WebSocket API client.
 * Maintains a local state cache and auto-reconnects with exponential backoff.
 */
export class HaWebSocketClient extends EventEmitter {
  private ws: WebSocket | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingRequest>();
  private states = new Map<string, HaState>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private stopped = false;

  constructor(
    private readonly url: string,
    private readonly token: string,
    private readonly log: HaLogger,
    private readonly options: { rejectUnauthorized?: boolean; baseReconnectMs?: number } = {},
  ) {
    super();
  }

  getState(entityId: string): HaState | undefined {
    return this.states.get(entityId);
  }

  getAllStates(): Map<string, HaState> {
    return this.states;
  }

  async connect(): Promise<void> {
    this.stopped = false;
    return this.openSocket();
  }

  disconnect(): void {
    this.stopped = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.rejectAllPending(new Error('Client disconnected'));
    if (this.ws) {
      this.ws.removeAllListeners();
      this.ws.close();
      this.ws = null;
    }
  }

  async callService(
    domain: string,
    service: string,
    serviceData: Record<string, unknown> = {},
    target?: { entity_id?: string | string[] },
  ): Promise<unknown> {
    const payload: Record<string, unknown> = {
      type: 'call_service',
      domain,
      service,
      service_data: serviceData,
    };
    if (target) {
      payload.target = target;
    }
    return this.sendRequest(payload);
  }

  private toWsUrl(rawUrl: string): string {
    const trimmed = rawUrl.replace(/\/+$/, '');
    if (trimmed.endsWith('/api/websocket')) return trimmed;
    if (trimmed.startsWith('http://')) return `ws://${trimmed.slice(7)}/api/websocket`;
    if (trimmed.startsWith('https://')) return `wss://${trimmed.slice(8)}/api/websocket`;
    return `${trimmed}/api/websocket`;
  }

  private openSocket(): Promise<void> {
    return new Promise((resolve, reject) => {
      const wsUrl = this.toWsUrl(this.url);
      this.log.info(`Connecting to Home Assistant WebSocket at ${wsUrl}`);

      const ws = new WebSocket(wsUrl, {
        rejectUnauthorized: this.options.rejectUnauthorized ?? false,
      });
      this.ws = ws;
      let settled = false;

      ws.on('message', async (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
          const type = msg.type as string | undefined;

          if (type === 'auth_required') {
            ws.send(JSON.stringify({ type: 'auth', access_token: this.token }));
            return;
          }

          if (type === 'auth_ok') {
            this.reconnectAttempts = 0;
            this.log.info('Authenticated with Home Assistant WebSocket');
            try {
              await this.bootstrapStates();
              if (!settled) {
                settled = true;
                resolve();
              }
              this.emit('connected');
            } catch (err) {
              if (!settled) {
                settled = true;
                reject(err);
              }
            }
            return;
          }

          if (type === 'auth_invalid') {
            const err = new Error(`Home Assistant authentication failed: ${String(msg.message ?? 'invalid token')}`);
            this.log.error(err.message);
            this.stopped = true;
            ws.close();
            if (!settled) {
              settled = true;
              reject(err);
            }
            return;
          }

          if (type === 'result' && typeof msg.id === 'number') {
            const req = this.pending.get(msg.id);
            if (req) {
              this.pending.delete(msg.id);
              clearTimeout(req.timer);
              if (msg.success) {
                req.resolve(msg.result);
              } else {
                req.reject(new Error(JSON.stringify(msg.error ?? 'HA command failed')));
              }
            }
            return;
          }

          if (type === 'event') {
            const event = msg.event as Record<string, unknown> | undefined;
            if (event?.event_type === 'state_changed') {
              const data = event.data as { entity_id?: string; new_state?: HaState | null; old_state?: HaState | null } | undefined;
              if (data?.entity_id && data.new_state) {
                this.states.set(data.entity_id, data.new_state);
                this.emit('stateChanged', data.entity_id, data.new_state, data.old_state ?? null);
              }
            }
          }
        } catch (err) {
          this.log.error(`Error handling HA WebSocket message: ${(err as Error).message}`);
        }
      });

      ws.on('error', (err) => {
        this.log.error(`Home Assistant WebSocket error: ${err.message}`);
        if (!settled) {
          settled = true;
          reject(err);
        }
      });

      ws.on('close', () => {
        this.ws = null;
        this.rejectAllPending(new Error('WebSocket closed'));
        this.emit('disconnected');
        if (!this.stopped) {
          this.scheduleReconnect();
        }
      });
    });
  }

  private async bootstrapStates(): Promise<void> {
    const result = (await this.sendRequest({ type: 'get_states' })) as HaState[] | undefined;
    if (Array.isArray(result)) {
      this.states.clear();
      for (const state of result) {
        if (state?.entity_id) {
          this.states.set(state.entity_id, state);
        }
      }
      this.log.info(`Loaded ${this.states.size} Home Assistant entity states`);
    }
    await this.sendRequest({ type: 'subscribe_events', event_type: 'state_changed' });
    this.log.debug('Subscribed to Home Assistant state_changed events');
  }

  private sendRequest(payload: Record<string, unknown>, timeoutMs = 10000): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error('Home Assistant WebSocket is not connected'));
        return;
      }
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Home Assistant request ${id} timed out`));
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, ...payload }));
    });
  }

  private rejectAllPending(err: Error): void {
    for (const [id, req] of this.pending.entries()) {
      clearTimeout(req.timer);
      req.reject(err);
      this.pending.delete(id);
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || this.stopped) return;
    const baseMs = this.options.baseReconnectMs ?? 5000;
    const delayMs = Math.min(baseMs * 2 ** Math.min(this.reconnectAttempts, 5), 60000);
    this.reconnectAttempts++;
    this.log.warn(`Reconnecting to Home Assistant in ${Math.round(delayMs / 1000)}s...`);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket().catch((err) => {
        this.log.error(`Reconnect attempt failed: ${(err as Error).message}`);
      });
    }, delayMs);
  }
}
