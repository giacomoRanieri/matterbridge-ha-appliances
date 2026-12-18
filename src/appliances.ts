import { MatterbridgeEndpoint, MatterbridgePlatform } from 'matterbridge';
import { Dishwasher, LaundryWasher } from 'matterbridge/devices';
import { OperationalState } from '@matter/types/clusters/operational-state';
import { AnsiLogger } from 'node-ansi-logger';
import { HaState, HaWebSocketClient } from './haClient.js';
import {
  BOSCH_DISHWASHER_PHASES,
  SAMSUNG_DEFAULT_SPINS,
  SAMSUNG_DEFAULT_TEMPS,
  SAMSUNG_SUPPORTED_RINSES,
  SAMSUNG_WASHER_PHASES,
  getBoschMatterModes,
  getSamsungMatterModes,
  isValidHaState,
  mapBoschModeToProgram,
  mapBoschOperationState,
  mapBoschPhaseIndex,
  mapBoschProgramToMode,
  mapDurationToSeconds,
  mapMatterRinsesToHaOption,
  mapSamsungCycleToMode,
  mapSamsungModeToHaOption,
  mapSamsungOperationalState,
  mapSamsungPhaseIndex,
  mapSamsungRinsesToMatter,
  mapStringOptionToIndex,
  mapTimestampToRemainingSeconds,
} from './mappers.js';
import { DishwasherEntityConfig, LaundryWasherEntityConfig } from './types.js';

async function safeSetAttribute(
  endpoint: MatterbridgeEndpoint,
  cluster: string,
  attribute: string,
  value: string | number | bigint | boolean | object | null,
  log: AnsiLogger,
): Promise<void> {
  try {
    await endpoint.setAttribute(cluster, attribute, value, log);
  } catch (err) {
    log.debug(`setAttribute(${cluster}.${attribute}) skipped: ${(err as Error).message}`);
  }
}

async function safeTriggerCompletion(endpoint: MatterbridgeEndpoint, log: AnsiLogger): Promise<void> {
  try {
    await endpoint.triggerEvent(
      'operationalState',
      'operationCompletion',
      {
        completionErrorCode: OperationalState.ErrorState.NoError,
        totalOperationalTime: null,
        pausedTime: null,
      },
      log,
    );
  } catch (err) {
    log.debug(`triggerEvent(operationalState.operationCompletion) skipped: ${(err as Error).message}`);
  }
}

/**
 * Registers and synchronizes the Bosch Dishwasher (homeconnect_ws) with Matter.
 */
export async function registerDishwasherDevice(
  platform: MatterbridgePlatform,
  ha: HaWebSocketClient,
  cfg: DishwasherEntityConfig,
  log: AnsiLogger,
): Promise<Dishwasher> {
  const supportedModes = getBoschMatterModes();
  const initialOpState = mapBoschOperationState(ha.getState(cfg.operationStateEntity)?.state);
  const initialMode = mapBoschProgramToMode(ha.getState(cfg.activeProgramEntity)?.state);

  const device = new Dishwasher(cfg.name, cfg.serial, {
    currentMode: initialMode,
    supportedModes,
    selectedTemperatureLevel: 1,
    supportedTemperatureLevels: ['Eco 50°', 'Auto', '65°C', '70°C'],
    operationalState: initialOpState,
  });

  device.createDefaultOperationalStateClusterServer(
    initialOpState,
    undefined,
    undefined,
    [...BOSCH_DISHWASHER_PHASES],
    null,
  );

  await platform.registerDevice(device);

  // Matter -> Home Assistant command handlers
  device.addCommandHandler('on', async () => {
    log.info(`[${cfg.name}] Matter On -> HA switch.turn_on (${cfg.powerSwitchEntity})`);
    await ha.callService('switch', 'turn_on', {}, { entity_id: cfg.powerSwitchEntity });
  });

  device.addCommandHandler('off', async () => {
    log.info(`[${cfg.name}] Matter Off -> HA switch.turn_off (${cfg.powerSwitchEntity})`);
    await ha.callService('switch', 'turn_off', {}, { entity_id: cfg.powerSwitchEntity });
  });

  device.addCommandHandler('OperationalState.start', async () => {
    if (!cfg.startButtonEntity) {
      log.warn(`[${cfg.name}] Start requested via Matter, but no startButtonEntity configured`);
      return;
    }
    log.info(`[${cfg.name}] Matter Start -> HA button.press (${cfg.startButtonEntity})`);
    await ha.callService('button', 'press', {}, { entity_id: cfg.startButtonEntity });
  });

  device.addCommandHandler('OperationalState.stop', async () => {
    if (!cfg.abortButtonEntity) {
      log.warn(`[${cfg.name}] Stop requested via Matter, but no abortButtonEntity configured`);
      return;
    }
    log.info(`[${cfg.name}] Matter Stop -> HA button.press (${cfg.abortButtonEntity})`);
    await ha.callService('button', 'press', {}, { entity_id: cfg.abortButtonEntity });
  });

  device.addCommandHandler('DishwasherMode.changeToMode', async ({ request }) => {
    const haProgram = mapBoschModeToProgram(request.newMode);
    if (!haProgram) {
      log.warn(`[${cfg.name}] Unsupported DishwasherMode ${request.newMode}`);
      return;
    }
    log.info(`[${cfg.name}] Matter DishwasherMode ${request.newMode} -> HA select.select_option (${haProgram})`);
    await ha.callService('select', 'select_option', { option: haProgram }, { entity_id: cfg.selectedProgramEntity });
  });

  let lastOpState = initialOpState;

  const syncFromHa = async (): Promise<void> => {
    const power = ha.getState(cfg.powerSwitchEntity)?.state;
    if (isValidHaState(power)) {
      await safeSetAttribute(device, 'onOff', 'onOff', power === 'on', log);
    }

    const opRaw = ha.getState(cfg.operationStateEntity)?.state;
    const opState = mapBoschOperationState(opRaw);
    if (
      (lastOpState === OperationalState.OperationalStateEnum.Running ||
        lastOpState === OperationalState.OperationalStateEnum.Paused) &&
      opState === OperationalState.OperationalStateEnum.Stopped
    ) {
      await safeTriggerCompletion(device, log);
    }
    lastOpState = opState;
    await safeSetAttribute(device, 'operationalState', 'operationalState', opState, log);

    const activeProg = ha.getState(cfg.activeProgramEntity)?.state;
    const selectedProg = ha.getState(cfg.selectedProgramEntity)?.state;
    const effectiveProg = isValidHaState(activeProg) ? activeProg : selectedProg;
    if (isValidHaState(effectiveProg)) {
      await safeSetAttribute(device, 'dishwasherMode', 'currentMode', mapBoschProgramToMode(effectiveProg), log);
    }

    if (cfg.programPhaseEntity) {
      const phaseIdx = mapBoschPhaseIndex(ha.getState(cfg.programPhaseEntity)?.state);
      await safeSetAttribute(device, 'operationalState', 'currentPhase', phaseIdx, log);
    }

    const remState = ha.getState(cfg.remainingTimeEntity);
    const remSec =
      opState === OperationalState.OperationalStateEnum.Running ||
      opState === OperationalState.OperationalStateEnum.Paused
        ? mapDurationToSeconds(
            remState?.state,
            remState?.attributes?.unit_of_measurement as string | undefined,
          )
        : null;
    await safeSetAttribute(device, 'operationalState', 'countdownTime', remSec, log);

    const doorOpen = cfg.doorEntity ? ha.getState(cfg.doorEntity)?.state === 'on' : false;
    const aquastop = cfg.aquastopEntity ? ha.getState(cfg.aquastopEntity)?.state === 'on' : false;
    await safeSetAttribute(
      device,
      'dishwasherAlarm',
      'state',
      {
        inflowError: aquastop,
        drainError: false,
        doorError: doorOpen,
        tempTooLow: false,
        tempTooHigh: false,
        waterLevelError: false,
      },
      log,
    );
  };

  await syncFromHa();

  const watchedEntities = new Set(
    [
      cfg.powerSwitchEntity,
      cfg.operationStateEntity,
      cfg.activeProgramEntity,
      cfg.selectedProgramEntity,
      cfg.remainingTimeEntity,
      cfg.programPhaseEntity,
      cfg.doorEntity,
      cfg.aquastopEntity,
    ].filter((e): e is string => Boolean(e)),
  );

  ha.on('stateChanged', (entityId: string, _newState: HaState) => {
    if (watchedEntities.has(entityId)) {
      syncFromHa().catch((err) => log.error(`[${cfg.name}] Sync error: ${(err as Error).message}`));
    }
  });

  ha.on('connected', () => {
    syncFromHa().catch((err) => log.error(`[${cfg.name}] Reconnect sync error: ${(err as Error).message}`));
  });

  return device;
}

/**
 * Registers and synchronizes the Samsung Laundry Washer (localthings) with Matter.
 */
export async function registerLaundryWasherDevice(
  platform: MatterbridgePlatform,
  ha: HaWebSocketClient,
  cfg: LaundryWasherEntityConfig,
  log: AnsiLogger,
): Promise<LaundryWasher> {
  const supportedModes = getSamsungMatterModes();
  const spinOptionsRaw = ha.getState(cfg.spinSpeedSelectEntity ?? '')?.attributes?.options;
  const spinSpeeds = Array.isArray(spinOptionsRaw) && spinOptionsRaw.length > 0 ? spinOptionsRaw.map(String) : SAMSUNG_DEFAULT_SPINS;

  const tempOptionsRaw = ha.getState(cfg.temperatureSelectEntity ?? '')?.attributes?.options;
  const tempLevels = Array.isArray(tempOptionsRaw) && tempOptionsRaw.length > 0 ? tempOptionsRaw.map(String) : SAMSUNG_DEFAULT_TEMPS;

  const initialOpState = mapSamsungOperationalState(
    ha.getState(cfg.machineStateEntity)?.state,
    cfg.runningBinarySensorEntity ? ha.getState(cfg.runningBinarySensorEntity)?.state : undefined,
    cfg.alarmCodeEntity ? ha.getState(cfg.alarmCodeEntity)?.state : undefined,
  );

  const device = new LaundryWasher(cfg.name, cfg.serial, {
    currentMode: mapSamsungCycleToMode(ha.getState(cfg.cycleSelectEntity ?? '')?.state),
    supportedModes,
    spinSpeedCurrent: mapStringOptionToIndex(ha.getState(cfg.spinSpeedSelectEntity ?? '')?.state, spinSpeeds),
    spinSpeeds,
    numberOfRinses: mapSamsungRinsesToMatter(ha.getState(cfg.rinseCyclesSelectEntity ?? '')?.state),
    supportedRinses: SAMSUNG_SUPPORTED_RINSES,
    selectedTemperatureLevel: mapStringOptionToIndex(ha.getState(cfg.temperatureSelectEntity ?? '')?.state, tempLevels),
    supportedTemperatureLevels: tempLevels,
    operationalState: initialOpState,
  });

  device.createDefaultOperationalStateClusterServer(
    initialOpState,
    undefined,
    undefined,
    [...SAMSUNG_WASHER_PHASES],
    null,
  );

  await platform.registerDevice(device);

  // Matter -> Home Assistant command handlers
  device.addCommandHandler('OperationalState.start', async () => {
    if (!cfg.startButtonEntity) return;
    log.info(`[${cfg.name}] Matter Start -> HA button.press (${cfg.startButtonEntity})`);
    await ha.callService('button', 'press', {}, { entity_id: cfg.startButtonEntity });
  });

  device.addCommandHandler('OperationalState.resume', async () => {
    if (!cfg.startButtonEntity) return;
    log.info(`[${cfg.name}] Matter Resume -> HA button.press (${cfg.startButtonEntity})`);
    await ha.callService('button', 'press', {}, { entity_id: cfg.startButtonEntity });
  });

  device.addCommandHandler('OperationalState.pause', async () => {
    if (!cfg.pauseButtonEntity) return;
    log.info(`[${cfg.name}] Matter Pause -> HA button.press (${cfg.pauseButtonEntity})`);
    await ha.callService('button', 'press', {}, { entity_id: cfg.pauseButtonEntity });
  });

  device.addCommandHandler('OperationalState.stop', async () => {
    if (!cfg.stopButtonEntity) return;
    log.info(`[${cfg.name}] Matter Stop -> HA button.press (${cfg.stopButtonEntity})`);
    await ha.callService('button', 'press', {}, { entity_id: cfg.stopButtonEntity });
  });

  device.addCommandHandler('LaundryWasherMode.changeToMode', async ({ request }) => {
    if (!cfg.cycleSelectEntity) return;
    const rawOpts = ha.getState(cfg.cycleSelectEntity)?.attributes?.options;
    const opts = Array.isArray(rawOpts) ? rawOpts.map(String) : [];
    const option = mapSamsungModeToHaOption(request.newMode, opts);
    if (!option) return;
    log.info(`[${cfg.name}] Matter LaundryWasherMode ${request.newMode} -> HA select.select_option (${option})`);
    await ha.callService('select', 'select_option', { option }, { entity_id: cfg.cycleSelectEntity });
  });

  device.addCommandHandler('TemperatureControl.setTemperature', async ({ request }) => {
    if (!cfg.temperatureSelectEntity || request.targetTemperatureLevel === undefined) return;
    const option = tempLevels[request.targetTemperatureLevel];
    if (!option) return;
    log.info(`[${cfg.name}] Matter Temperature level ${request.targetTemperatureLevel} -> HA select.select_option (${option})`);
    await ha.callService('select', 'select_option', { option }, { entity_id: cfg.temperatureSelectEntity });
  });

  // Also react to Matter attribute writes on LaundryWasherControls (spinSpeedCurrent / numberOfRinses)
  let suppressHaEcho = false;
  device.subscribeAttribute('laundryWasherControls', 'spinSpeedCurrent', (newValue) => {
    if (suppressHaEcho || !cfg.spinSpeedSelectEntity || typeof newValue !== 'number') return;
    const option = spinSpeeds[newValue];
    if (option) {
      log.info(`[${cfg.name}] Matter spinSpeedCurrent=${newValue} -> HA select.select_option (${option})`);
      ha.callService('select', 'select_option', { option }, { entity_id: cfg.spinSpeedSelectEntity }).catch((err) =>
        log.error(`[${cfg.name}] Failed to set spin speed: ${(err as Error).message}`),
      );
    }
  });

  device.subscribeAttribute('laundryWasherControls', 'numberOfRinses', (newValue) => {
    if (suppressHaEcho || !cfg.rinseCyclesSelectEntity || newValue === undefined) return;
    const option = mapMatterRinsesToHaOption(newValue);
    log.info(`[${cfg.name}] Matter numberOfRinses=${newValue} -> HA select.select_option (${option})`);
    ha.callService('select', 'select_option', { option }, { entity_id: cfg.rinseCyclesSelectEntity }).catch((err) =>
      log.error(`[${cfg.name}] Failed to set rinse cycles: ${(err as Error).message}`),
    );
  });

  let lastOpState = initialOpState;

  const syncFromHa = async (): Promise<void> => {
    const power = ha.getState(cfg.powerBinarySensorEntity)?.state;
    if (isValidHaState(power)) {
      await safeSetAttribute(device, 'onOff', 'onOff', power === 'on', log);
    }

    const opState = mapSamsungOperationalState(
      ha.getState(cfg.machineStateEntity)?.state,
      cfg.runningBinarySensorEntity ? ha.getState(cfg.runningBinarySensorEntity)?.state : undefined,
      cfg.alarmCodeEntity ? ha.getState(cfg.alarmCodeEntity)?.state : undefined,
    );

    if (
      (lastOpState === OperationalState.OperationalStateEnum.Running ||
        lastOpState === OperationalState.OperationalStateEnum.Paused) &&
      opState === OperationalState.OperationalStateEnum.Stopped
    ) {
      await safeTriggerCompletion(device, log);
    }
    lastOpState = opState;
    await safeSetAttribute(device, 'operationalState', 'operationalState', opState, log);

    const progress = ha.getState(cfg.progressEntity)?.state;
    await safeSetAttribute(device, 'operationalState', 'currentPhase', mapSamsungPhaseIndex(progress), log);

    const completionTs = ha.getState(cfg.completionTimeEntity)?.state;
    const estimatedTs = cfg.estimatedFinishEntity ? ha.getState(cfg.estimatedFinishEntity)?.state : undefined;
    const remSec =
      opState === OperationalState.OperationalStateEnum.Running ||
      opState === OperationalState.OperationalStateEnum.Paused
        ? mapTimestampToRemainingSeconds(isValidHaState(completionTs) ? completionTs : estimatedTs)
        : null;
    await safeSetAttribute(device, 'operationalState', 'countdownTime', remSec, log);

    suppressHaEcho = true;
    try {
      if (cfg.cycleSelectEntity) {
        const cycle = ha.getState(cfg.cycleSelectEntity)?.state;
        if (isValidHaState(cycle)) {
          await safeSetAttribute(device, 'laundryWasherMode', 'currentMode', mapSamsungCycleToMode(cycle), log);
        }
      }
      if (cfg.temperatureSelectEntity) {
        const temp = ha.getState(cfg.temperatureSelectEntity)?.state;
        if (isValidHaState(temp)) {
          await safeSetAttribute(
            device,
            'temperatureControl',
            'selectedTemperatureLevel',
            mapStringOptionToIndex(temp, tempLevels),
            log,
          );
        }
      }
      if (cfg.spinSpeedSelectEntity) {
        const spin = ha.getState(cfg.spinSpeedSelectEntity)?.state;
        if (isValidHaState(spin)) {
          await safeSetAttribute(
            device,
            'laundryWasherControls',
            'spinSpeedCurrent',
            mapStringOptionToIndex(spin, spinSpeeds),
            log,
          );
        }
      }
      if (cfg.rinseCyclesSelectEntity) {
        const rinse = ha.getState(cfg.rinseCyclesSelectEntity)?.state;
        if (isValidHaState(rinse)) {
          await safeSetAttribute(
            device,
            'laundryWasherControls',
            'numberOfRinses',
            mapSamsungRinsesToMatter(rinse),
            log,
          );
        }
      }
    } finally {
      suppressHaEcho = false;
    }
  };

  await syncFromHa();

  const watchedEntities = new Set(
    [
      cfg.powerBinarySensorEntity,
      cfg.runningBinarySensorEntity,
      cfg.machineStateEntity,
      cfg.progressEntity,
      cfg.completionTimeEntity,
      cfg.estimatedFinishEntity,
      cfg.cycleSelectEntity,
      cfg.temperatureSelectEntity,
      cfg.spinSpeedSelectEntity,
      cfg.rinseCyclesSelectEntity,
      cfg.alarmCodeEntity,
    ].filter((e): e is string => Boolean(e)),
  );

  ha.on('stateChanged', (entityId: string) => {
    if (watchedEntities.has(entityId)) {
      syncFromHa().catch((err) => log.error(`[${cfg.name}] Sync error: ${(err as Error).message}`));
    }
  });

  ha.on('connected', () => {
    syncFromHa().catch((err) => log.error(`[${cfg.name}] Reconnect sync error: ${(err as Error).message}`));
  });

  return device;
}
