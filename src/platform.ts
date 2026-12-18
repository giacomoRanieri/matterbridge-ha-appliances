import { MatterbridgeDynamicPlatform, PlatformConfig, PlatformMatterbridge } from 'matterbridge';
import { AnsiLogger, LogLevel } from 'node-ansi-logger';
import { registerDishwasherDevice, registerLaundryWasherDevice } from './appliances.js';
import { HaWebSocketClient } from './haClient.js';
import { HaAppliancesConfig } from './types.js';

export class HaAppliancesPlatform extends MatterbridgeDynamicPlatform {
  private haClient: HaWebSocketClient | null = null;

  constructor(matterbridge: PlatformMatterbridge, log: AnsiLogger, config: PlatformConfig) {
    super(matterbridge, log, config);
    this.log.info('Initializing platform: HaAppliancesPlatform');
  }

  override async onStart(reason?: string): Promise<void> {
    this.log.info(`onStart called with reason: ${reason ?? 'none'}`);
    await this.ready;
    await this.clearSelect();

    const cfg = this.config as unknown as HaAppliancesConfig;
    if (!cfg.haUrl || !cfg.haToken) {
      this.log.error('Missing haUrl or haToken in matterbridge-ha-appliances configuration. Please configure them in the Matterbridge UI.');
      return;
    }

    this.haClient = new HaWebSocketClient(cfg.haUrl, cfg.haToken, this.log, {
      rejectUnauthorized: cfg.rejectUnauthorized ?? false,
      baseReconnectMs: cfg.reconnectIntervalMs ?? 5000,
    });

    await this.haClient.connect();

    if (cfg.dishwasher?.enabled !== false && cfg.dishwasher) {
      await registerDishwasherDevice(this, this.haClient, cfg.dishwasher, this.log);
      this.log.info(`Registered Dishwasher: ${cfg.dishwasher.name}`);
    }

    if (cfg.laundryWasher?.enabled !== false && cfg.laundryWasher) {
      await registerLaundryWasherDevice(this, this.haClient, cfg.laundryWasher, this.log);
      this.log.info(`Registered LaundryWasher: ${cfg.laundryWasher.name}`);
    }
  }

  override async onConfigure(): Promise<void> {
    await super.onConfigure();
    this.log.info('onConfigure called for HaAppliancesPlatform');
  }

  override async onChangeLoggerLevel(logLevel: LogLevel): Promise<void> {
    this.log.info(`onChangeLoggerLevel called with: ${logLevel}`);
  }

  override async onShutdown(reason?: string): Promise<void> {
    await super.onShutdown(reason);
    this.log.info(`onShutdown called with reason: ${reason ?? 'none'}`);
    if (this.haClient) {
      this.haClient.disconnect();
      this.haClient = null;
    }
    if (this.config.unregisterOnShutdown === true) {
      await this.unregisterAllDevices();
    }
  }
}
