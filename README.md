# matterbridge-ha-appliances

Matterbridge dynamic platform plugin to expose **Home Assistant** local appliances—specifically **Bosch (`homeconnect_ws`)** and **Samsung (`localthings`)**—as native **Matter 1.2+ `Dishwasher` (`0x0075`)** and **`LaundryWasher` (`0x0073`)** devices for Google Home, Apple Home, and Amazon Alexa.

## Features

- **100% Local**: Connects directly to Home Assistant's WebSocket API (`ws://127.0.0.1:8123/api/websocket`) with automatic exponential-backoff reconnection.
- **Native Matter 1.2+ Dishwasher (`Dishwasher`)**:
  - `OnOff` (power switch)
  - `OperationalState` (`Running`, `Paused`, `Stopped`, `Error`, `countdownTime` in seconds, `phaseList` / `currentPhase`, and `operationCompletion` event)
  - `DishwasherMode` (Eco 50°, Auto 2, Intensivo 70°, Rapido 65°, Rapido 45°, Silenzioso, Pre-lavaggio, Cura Lavastoviglie)
  - `DishwasherAlarm` (`doorError`, `inflowError` via AquaStop)
  - Matter → HA commands: `on`, `off`, `OperationalState.start`, `OperationalState.stop`, `DishwasherMode.changeToMode`
- **Native Matter 1.2+ Laundry Washer (`LaundryWasher`)**:
  - `OnOff` (power state)
  - `OperationalState` (`Running`, `Paused`, `Stopped`, `Error`, `countdownTime` computed from `completion_time` / `estimated_finish`, `phaseList` / `currentPhase`, `operationCompletion` event)
  - `LaundryWasherMode` (Normal/Cotton, Eco 40-60, Delicates, Quick Wash, Heavy/Hygiene, Whites)
  - `LaundryWasherControls` (`spinSpeeds`, `spinSpeedCurrent`, `numberOfRinses`, `supportedRinses`)
  - `TemperatureControl` (`selectedTemperatureLevel`, `supportedTemperatureLevels`)
  - Matter → HA commands: `OperationalState.start/pause/resume/stop`, `LaundryWasherMode.changeToMode`, `TemperatureControl.setTemperature`, `LaundryWasherControls` attribute updates

## Installation in Matterbridge

### Option A: Install from GitHub (via `npm`)
Inside your Matterbridge container/host:
```bash
npm install -g https://github.com/giacomoRanieri/matterbridge-ha-appliances.git
```
Or build locally and install from the directory:
```bash
git clone https://github.com/giacomoRanieri/matterbridge-ha-appliances.git
cd matterbridge-ha-appliances
npm install
npm run build
npm install -g .
```
Then add `matterbridge-ha-appliances` from the Matterbridge UI (or `matterbridge -add matterbridge-ha-appliances`), set `haUrl` and `haToken` (a Home Assistant Long-Lived Access Token), and restart Matterbridge.

## Configuration

The default `matterbridge-ha-appliances.config.json` provides generic placeholder entity IDs for `homeconnect_ws` (Bosch Dishwasher) and `localthings` (Samsung Laundry Washer). Enable each appliance and set your actual Home Assistant `entity_id`s via the Matterbridge UI schema (`matterbridge-ha-appliances.schema.json`).

## Development & Tests

```bash
npm install
npm test
npm run build
```

## Known Limitations

- **Physical Remote Start / Smart Control**: Bosch (`RemoteStart`) and Samsung (`Smart Control`) require physical confirmation on the appliance door before remote `Start` commands are accepted.
- **Consumables (Salt / Rinse Aid / Detergent)**: Matter 1.2 `DishwasherAlarm` covers hardware faults (door, inflow, drain), not salt/rinse-aid/detergent levels.
- **Google Home UI**: Google Home renders Matter 1.2 `OperationalState` and basic modes/controls, while detailed per-program options remain in Home Assistant.
