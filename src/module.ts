import { PlatformConfig, PlatformMatterbridge } from 'matterbridge';
import { AnsiLogger } from 'node-ansi-logger';
import { HaAppliancesPlatform } from './platform.js';

export default function initializePlugin(
  matterbridge: PlatformMatterbridge,
  log: AnsiLogger,
  config: PlatformConfig,
): HaAppliancesPlatform {
  return new HaAppliancesPlatform(matterbridge, log, config);
}
