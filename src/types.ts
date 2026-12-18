export interface DishwasherEntityConfig {
  name: string;
  serial: string;
  enabled: boolean;
  powerSwitchEntity: string;
  operationStateEntity: string;
  activeProgramEntity: string;
  selectedProgramEntity: string;
  remainingTimeEntity: string;
  programPhaseEntity?: string;
  doorEntity?: string;
  aquastopEntity?: string;
  startButtonEntity?: string;
  abortButtonEntity?: string;
}

export interface LaundryWasherEntityConfig {
  name: string;
  serial: string;
  enabled: boolean;
  powerBinarySensorEntity: string;
  runningBinarySensorEntity?: string;
  machineStateEntity: string;
  progressEntity: string;
  completionTimeEntity: string;
  estimatedFinishEntity?: string;
  cycleSelectEntity?: string;
  temperatureSelectEntity?: string;
  spinSpeedSelectEntity?: string;
  rinseCyclesSelectEntity?: string;
  alarmCodeEntity?: string;
  startButtonEntity?: string;
  pauseButtonEntity?: string;
  stopButtonEntity?: string;
}

export interface HaAppliancesConfig {
  name: string;
  type: string;
  version: string;
  haUrl: string;
  haToken: string;
  rejectUnauthorized?: boolean;
  reconnectIntervalMs?: number;
  dishwasher?: DishwasherEntityConfig;
  laundryWasher?: LaundryWasherEntityConfig;
  debug?: boolean;
  unregisterOnShutdown?: boolean;
}
