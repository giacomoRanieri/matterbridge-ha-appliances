import { describe, expect, it } from 'vitest';
import { LaundryWasherControls } from '@matter/types/clusters/laundry-washer-controls';
import { OperationalState } from '@matter/types/clusters/operational-state';
import {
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
} from '../src/mappers.js';

describe('isValidHaState', () => {
  it('rejects unavailable, unknown, none, empty', () => {
    expect(isValidHaState(undefined)).toBe(false);
    expect(isValidHaState(null)).toBe(false);
    expect(isValidHaState('')).toBe(false);
    expect(isValidHaState('unavailable')).toBe(false);
    expect(isValidHaState('unknown')).toBe(false);
    expect(isValidHaState('none')).toBe(false);
  });

  it('accepts valid states', () => {
    expect(isValidHaState('ready')).toBe(true);
    expect(isValidHaState('42')).toBe(true);
  });
});

describe('Bosch Dishwasher (homeconnect_ws) mappers', () => {
  it('maps operation states', () => {
    expect(mapBoschOperationState('run')).toBe(OperationalState.OperationalStateEnum.Running);
    expect(mapBoschOperationState('pause')).toBe(OperationalState.OperationalStateEnum.Paused);
    expect(mapBoschOperationState('error')).toBe(OperationalState.OperationalStateEnum.Error);
    expect(mapBoschOperationState('ready')).toBe(OperationalState.OperationalStateEnum.Stopped);
    expect(mapBoschOperationState('inactive')).toBe(OperationalState.OperationalStateEnum.Stopped);
    expect(mapBoschOperationState('finished')).toBe(OperationalState.OperationalStateEnum.Stopped);
    expect(mapBoschOperationState(undefined)).toBe(OperationalState.OperationalStateEnum.Stopped);
  });

  it('maps program phases', () => {
    expect(mapBoschPhaseIndex('prerinse')).toBe(0);
    expect(mapBoschPhaseIndex('mainwash')).toBe(1);
    expect(mapBoschPhaseIndex('finalrinse')).toBe(2);
    expect(mapBoschPhaseIndex('drying')).toBe(3);
    expect(mapBoschPhaseIndex('none')).toBeNull();
    expect(mapBoschPhaseIndex(undefined)).toBeNull();
  });

  it('maps programs <-> Matter modes bidirectionally', () => {
    const modes = getBoschMatterModes();
    expect(modes.length).toBeGreaterThanOrEqual(7);
    expect(mapBoschProgramToMode('dishcare_dishwasher_program_eco50')).toBe(1);
    expect(mapBoschProgramToMode('dishcare_dishwasher_program_intensiv70')).toBe(3);
    expect(mapBoschProgramToMode('unknown_prog')).toBe(1);

    expect(mapBoschModeToProgram(1)).toBe('dishcare_dishwasher_program_eco50');
    expect(mapBoschModeToProgram(4)).toBe('dishcare_dishwasher_program_quick65');
    expect(mapBoschModeToProgram(999)).toBeUndefined();
  });

  it('converts remaining duration to seconds across h/min/s', () => {
    expect(mapDurationToSeconds('1.5', 'h')).toBe(5400);
    expect(mapDurationToSeconds('45', 'min')).toBe(2700);
    expect(mapDurationToSeconds('120', 's')).toBe(120);
    expect(mapDurationToSeconds('0', 's')).toBeNull();
    expect(mapDurationToSeconds('unavailable', 'h')).toBeNull();
  });
});

describe('Samsung Washer (localthings) mappers', () => {
  it('maps operational state from machineState, running, and alarmCode', () => {
    expect(mapSamsungOperationalState('active', 'on', '0')).toBe(OperationalState.OperationalStateEnum.Running);
    expect(mapSamsungOperationalState('idle', 'on', undefined)).toBe(OperationalState.OperationalStateEnum.Running);
    expect(mapSamsungOperationalState('pause', 'off', undefined)).toBe(OperationalState.OperationalStateEnum.Paused);
    expect(mapSamsungOperationalState('idle', 'off', undefined)).toBe(OperationalState.OperationalStateEnum.Stopped);
    expect(mapSamsungOperationalState('active', 'on', '4C')).toBe(OperationalState.OperationalStateEnum.Error);
  });

  it('maps progress phases (lowercase localthings values)', () => {
    expect(mapSamsungPhaseIndex('weightsensing')).toBe(1);
    expect(mapSamsungPhaseIndex('wash')).toBe(3);
    expect(mapSamsungPhaseIndex('rinse')).toBe(4);
    expect(mapSamsungPhaseIndex('spin')).toBe(5);
    expect(mapSamsungPhaseIndex('idle')).toBeNull();
    expect(mapSamsungPhaseIndex('finish')).toBeNull();
  });

  it('calculates remaining seconds from ISO completion timestamp', () => {
    const now = Date.parse('2026-12-19T10:00:00.000Z');
    expect(mapTimestampToRemainingSeconds('2026-12-19T10:30:00.000Z', now)).toBe(1800);
    expect(mapTimestampToRemainingSeconds('2026-12-19T09:50:00.000Z', now)).toBeNull();
    expect(mapTimestampToRemainingSeconds('unavailable', now)).toBeNull();
  });

  it('maps cycles <-> Matter modes', () => {
    const modes = getSamsungMatterModes();
    expect(modes.length).toBeGreaterThanOrEqual(5);
    expect(mapSamsungCycleToMode('Eco 40-60')).toBe(2);
    expect(mapSamsungCycleToMode('Delicati')).toBe(3);
    expect(mapSamsungCycleToMode('Quick 15')).toBe(4);
    expect(mapSamsungModeToHaOption(2, ['Cotton', 'Eco 40-60', 'Delicates'])).toBe('Eco 40-60');
  });

  it('maps spin speeds, temperatures, and rinse counts', () => {
    expect(mapStringOptionToIndex('1200', ['No Spin', '400', '800', '1000', '1200', '1400'])).toBe(4);
    expect(mapStringOptionToIndex('40°C', ['Cold', '20°C', '30°C', '40°C', '60°C', '95°C'])).toBe(3);
    expect(mapSamsungRinsesToMatter('0')).toBe(LaundryWasherControls.NumberOfRinses.None);
    expect(mapSamsungRinsesToMatter('2')).toBe(LaundryWasherControls.NumberOfRinses.Normal);
    expect(mapSamsungRinsesToMatter('3')).toBe(LaundryWasherControls.NumberOfRinses.Extra);
    expect(mapSamsungRinsesToMatter('5')).toBe(LaundryWasherControls.NumberOfRinses.Max);
    expect(mapMatterRinsesToHaOption(LaundryWasherControls.NumberOfRinses.Extra)).toBe('3');
  });
});
