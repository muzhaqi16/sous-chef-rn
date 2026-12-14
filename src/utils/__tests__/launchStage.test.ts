import { requirePlatform } from '#platform/install';
import { emitHistogram } from '#utils/emitHistogram';
import { launchStage, resetLaunchStages } from '#utils/launchStage';

// Jest runs no dynamic `import()`, so the telemetry the emitter loads lazily
// never arrives here; the emit itself is the contract.
jest.mock('#utils/emitHistogram');

const environment = requirePlatform('environment');
const start = globalThis as { __APP_START_TIMESTAMP?: number };

const stagesSent = () =>
  jest
    .mocked(emitHistogram)
    .mock.calls.filter(([name]) => name === 'app_launch_stage_ms');

beforeEach(() => {
  resetLaunchStages();
  jest.mocked(emitHistogram).mockClear();
  start.__APP_START_TIMESTAMP = Date.now() - 250;
});

afterEach(() => {
  delete environment.MEASURE_LIST_TIMINGS;
  jest.restoreAllMocks();
});

it('reports a stage from the app’s start, once per launch', () => {
  launchStage('restore_start');
  launchStage('restore_start');

  expect(stagesSent()).toHaveLength(1);
  const [[, ms, labels] = []] = stagesSent();
  expect(ms).toBeGreaterThanOrEqual(250);
  expect(labels).toEqual({ stage: 'restore_start' });
});

it('reports each stage of a launch', () => {
  launchStage('storage_open');
  launchStage('restore_start');
  launchStage('restore_end');
  launchStage('held_data_ready');

  expect(stagesSent().map(([, , labels]) => labels?.stage)).toEqual([
    'storage_open',
    'restore_start',
    'restore_end',
    'held_data_ready',
  ]);
});

it('reports nothing without the app’s start', () => {
  delete start.__APP_START_TIMESTAMP;

  launchStage('storage_open');

  expect(stagesSent()).toEqual([]);
});

it('logs the stage in a measuring build', () => {
  environment.MEASURE_LIST_TIMINGS = 'true';
  const warned = jest.spyOn(console, 'warn').mockImplementation();

  launchStage('held_data_ready');

  expect(warned).toHaveBeenCalledWith(
    expect.stringMatching(/^\[measure\] launch:held_data_ready \d+ms$/),
  );
});
