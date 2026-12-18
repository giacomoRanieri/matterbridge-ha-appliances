import { DishwasherMode } from '@matter/types/clusters/dishwasher-mode';
import { LaundryWasherControls } from '@matter/types/clusters/laundry-washer-controls';
import { LaundryWasherMode } from '@matter/types/clusters/laundry-washer-mode';
import { OperationalState } from '@matter/types/clusters/operational-state';

export const INVALID_STATES = new Set(['unavailable', 'unknown', 'none', '']);

export function isValidHaState(value: string | undefined | null): value is string {
  if (!value) return false;
  return !INVALID_STATES.has(value.trim().toLowerCase());
}

// ============================================================================
// BOSCH DISHWASHER (homeconnect_ws)
// ============================================================================

export const BOSCH_DISHWASHER_PHASES = ['Pre Rinse', 'Main Wash', 'Final Rinse', 'Drying'] as const;

const BOSCH_PHASE_INDEX: Record<string, number> = {
  prerinse: 0,
  mainwash: 1,
  finalrinse: 2,
  drying: 3,
};

export interface BoschModeMapping {
  mode: number;
  label: string;
  haProgram: string;
  modeTags: DishwasherMode.ModeTag[];
}

export const BOSCH_SUPPORTED_MODES: BoschModeMapping[] = [
  { mode: 1, label: 'Eco 50°', haProgram: 'dishcare_dishwasher_program_eco50', modeTags: [DishwasherMode.ModeTag.Normal, DishwasherMode.ModeTag.LowEnergy] },
  { mode: 2, label: 'Auto 2', haProgram: 'dishcare_dishwasher_program_auto2', modeTags: [DishwasherMode.ModeTag.Auto] },
  { mode: 3, label: 'Intensivo 70°', haProgram: 'dishcare_dishwasher_program_intensiv70', modeTags: [DishwasherMode.ModeTag.Heavy] },
  { mode: 4, label: 'Rapido 65°', haProgram: 'dishcare_dishwasher_program_quick65', modeTags: [DishwasherMode.ModeTag.Quick] },
  { mode: 5, label: 'Rapido 45°', haProgram: 'dishcare_dishwasher_program_quick45', modeTags: [DishwasherMode.ModeTag.Quick, DishwasherMode.ModeTag.Light] },
  { mode: 6, label: 'Silenzioso', haProgram: 'dishcare_dishwasher_program_nightwash', modeTags: [DishwasherMode.ModeTag.Quiet, DishwasherMode.ModeTag.Night] },
  { mode: 7, label: 'Pre-lavaggio', haProgram: 'dishcare_dishwasher_program_prerinse', modeTags: [DishwasherMode.ModeTag.Light] },
  { mode: 8, label: 'Cura Lavastoviglie', haProgram: 'dishcare_dishwasher_program_machinecare', modeTags: [DishwasherMode.ModeTag.Max] },
];

export function getBoschMatterModes(): DishwasherMode.ModeOption[] {
  return BOSCH_SUPPORTED_MODES.map((m) => ({
    label: m.label,
    mode: m.mode,
    modeTags: m.modeTags.map((value) => ({ value })),
  }));
}

export function mapBoschOperationState(state: string | undefined): OperationalState.OperationalStateEnum {
  switch (state?.toLowerCase()) {
    case 'run':
      return OperationalState.OperationalStateEnum.Running;
    case 'pause':
      return OperationalState.OperationalStateEnum.Paused;
    case 'error':
      return OperationalState.OperationalStateEnum.Error;
    default:
      return OperationalState.OperationalStateEnum.Stopped;
  }
}

export function mapBoschPhaseIndex(phase: string | undefined): number | null {
  if (!phase) return null;
  const idx = BOSCH_PHASE_INDEX[phase.toLowerCase()];
  return idx !== undefined ? idx : null;
}

export function mapBoschProgramToMode(program: string | undefined): number {
  if (!program) return 1;
  const normalized = program.toLowerCase();
  const match = BOSCH_SUPPORTED_MODES.find((m) => m.haProgram === normalized);
  return match ? match.mode : 1;
}

export function mapBoschModeToProgram(modeId: number): string | undefined {
  return BOSCH_SUPPORTED_MODES.find((m) => m.mode === modeId)?.haProgram;
}

export function mapDurationToSeconds(rawValue: string | undefined, unit: string | undefined): number | null {
  if (!isValidHaState(rawValue)) return null;
  const num = Number.parseFloat(rawValue);
  if (!Number.isFinite(num) || num <= 0) return null;
  const normalizedUnit = (unit ?? 's').toLowerCase();
  if (normalizedUnit === 'h' || normalizedUnit === 'hr' || normalizedUnit === 'hrs') {
    return Math.round(num * 3600);
  }
  if (normalizedUnit === 'min' || normalizedUnit === 'm') {
    return Math.round(num * 60);
  }
  return Math.round(num);
}

// ============================================================================
// SAMSUNG WASHER (localthings)
// ============================================================================

export const SAMSUNG_WASHER_PHASES = [
  'Delayed Start',
  'Weight Sensing',
  'Pre-Wash',
  'Washing',
  'Rinsing',
  'Spinning',
  'Steaming',
  'Cooling',
] as const;

const SAMSUNG_PHASE_INDEX: Record<string, number> = {
  delaywash: 0,
  weightsensing: 1,
  laundrysensing: 1,
  prewash: 2,
  wash: 3,
  rinse: 4,
  spin: 5,
  steaming: 6,
  cooling: 7,
};

export interface SamsungModeMapping {
  mode: number;
  label: string;
  keywords: string[];
  modeTags: LaundryWasherMode.ModeTag[];
}

export const SAMSUNG_DEFAULT_MODES: SamsungModeMapping[] = [
  { mode: 1, label: 'Normal / Cotton', keywords: ['cotton', 'normal', 'cotone', 'daily'], modeTags: [LaundryWasherMode.ModeTag.Normal] },
  { mode: 2, label: 'Eco 40-60', keywords: ['eco', '40-60'], modeTags: [LaundryWasherMode.ModeTag.LowEnergy] },
  { mode: 3, label: 'Delicates', keywords: ['delicate', 'wool', 'silk', 'lana', 'delicati'], modeTags: [LaundryWasherMode.ModeTag.Delicate] },
  { mode: 4, label: 'Quick Wash', keywords: ['quick', 'super speed', 'rapido', '15'], modeTags: [LaundryWasherMode.ModeTag.Quick] },
  { mode: 5, label: 'Heavy / Hygiene', keywords: ['heavy', 'hygiene', 'steam', 'bedding', 'intens'], modeTags: [LaundryWasherMode.ModeTag.Heavy] },
  { mode: 6, label: 'Whites', keywords: ['white', 'bianchi'], modeTags: [LaundryWasherMode.ModeTag.Whites] },
];

export const SAMSUNG_DEFAULT_SPINS = ['No Spin', '400', '800', '1000', '1200', '1400'];
export const SAMSUNG_DEFAULT_TEMPS = ['Cold', '20°C', '30°C', '40°C', '60°C', '95°C'];
export const SAMSUNG_SUPPORTED_RINSES: LaundryWasherControls.NumberOfRinses[] = [
  LaundryWasherControls.NumberOfRinses.None,
  LaundryWasherControls.NumberOfRinses.Normal,
  LaundryWasherControls.NumberOfRinses.Extra,
  LaundryWasherControls.NumberOfRinses.Max,
];

export function getSamsungMatterModes(): LaundryWasherMode.ModeOption[] {
  return SAMSUNG_DEFAULT_MODES.map((m) => ({
    label: m.label,
    mode: m.mode,
    modeTags: m.modeTags.map((value) => ({ value })),
  }));
}

export function mapSamsungOperationalState(
  machineState: string | undefined,
  runningState: string | undefined,
  alarmCode: string | undefined,
): OperationalState.OperationalStateEnum {
  if (isValidHaState(alarmCode) && alarmCode !== '0' && alarmCode.toLowerCase() !== 'none' && alarmCode.toLowerCase() !== 'no_error') {
    return OperationalState.OperationalStateEnum.Error;
  }
  const ms = machineState?.toLowerCase();
  if (ms === 'pause' || ms === 'paused') {
    return OperationalState.OperationalStateEnum.Paused;
  }
  if (ms === 'active' || ms === 'run' || ms === 'running' || runningState?.toLowerCase() === 'on') {
    return OperationalState.OperationalStateEnum.Running;
  }
  return OperationalState.OperationalStateEnum.Stopped;
}

export function mapSamsungPhaseIndex(progress: string | undefined): number | null {
  if (!progress) return null;
  const idx = SAMSUNG_PHASE_INDEX[progress.toLowerCase()];
  return idx !== undefined ? idx : null;
}

export function mapTimestampToRemainingSeconds(isoTimestamp: string | undefined, nowMs = Date.now()): number | null {
  if (!isValidHaState(isoTimestamp)) return null;
  const targetMs = Date.parse(isoTimestamp);
  if (!Number.isFinite(targetMs)) return null;
  const diffSec = Math.round((targetMs - nowMs) / 1000);
  return diffSec > 0 ? diffSec : null;
}

export function mapSamsungCycleToMode(cycle: string | undefined): number {
  if (!isValidHaState(cycle)) return 1;
  const lower = cycle.toLowerCase();
  const match = SAMSUNG_DEFAULT_MODES.find((m) => m.keywords.some((kw) => lower.includes(kw)));
  return match ? match.mode : 1;
}

export function mapSamsungModeToHaOption(modeId: number, availableOptions: string[] = []): string | undefined {
  const mapping = SAMSUNG_DEFAULT_MODES.find((m) => m.mode === modeId);
  if (!mapping) return undefined;
  if (availableOptions.length > 0) {
    const matched = availableOptions.find((opt) => mapping.keywords.some((kw) => opt.toLowerCase().includes(kw)));
    if (matched) return matched;
  }
  return mapping.label;
}

export function mapStringOptionToIndex(value: string | undefined, options: string[]): number {
  if (!isValidHaState(value) || options.length === 0) return 0;
  const lower = value.toLowerCase();
  const exact = options.findIndex((o) => o.toLowerCase() === lower);
  if (exact >= 0) return exact;
  const digits = lower.match(/\d+/)?.[0];
  if (digits) {
    const numMatch = options.findIndex((o) => o.includes(digits));
    if (numMatch >= 0) return numMatch;
  }
  return 0;
}

export function mapSamsungRinsesToMatter(rinseValue: string | undefined): LaundryWasherControls.NumberOfRinses {
  if (!isValidHaState(rinseValue)) return LaundryWasherControls.NumberOfRinses.Normal;
  const num = Number.parseInt(rinseValue, 10);
  if (!Number.isFinite(num)) return LaundryWasherControls.NumberOfRinses.Normal;
  if (num <= 0) return LaundryWasherControls.NumberOfRinses.None;
  if (num <= 2) return LaundryWasherControls.NumberOfRinses.Normal;
  if (num === 3) return LaundryWasherControls.NumberOfRinses.Extra;
  return LaundryWasherControls.NumberOfRinses.Max;
}

export function mapMatterRinsesToHaOption(rinses: LaundryWasherControls.NumberOfRinses): string {
  switch (rinses) {
    case LaundryWasherControls.NumberOfRinses.None:
      return '0';
    case LaundryWasherControls.NumberOfRinses.Normal:
      return '2';
    case LaundryWasherControls.NumberOfRinses.Extra:
      return '3';
    case LaundryWasherControls.NumberOfRinses.Max:
      return '5';
    default:
      return '2';
  }
}
