import { requirePlatform } from '#platform/install';
import {
  endSpansAtPaint,
  markDuration,
  markMetric,
  markSinceStart,
  sampleFrames,
  startSpan,
} from '#utils/measureMarks';

/** A measuring build logs its marks; any other build logs nothing. */

const environment = requirePlatform('environment');
const nextFrame = () =>
  new Promise<void>(resolve => {
    requestAnimationFrame(() => resolve());
  });

let warned: jest.SpyInstance;

beforeEach(() => {
  warned = jest.spyOn(console, 'warn').mockImplementation();
  (globalThis as { __APP_START_TIMESTAMP?: number }).__APP_START_TIMESTAMP =
    Date.now() - 250;
});

afterEach(() => {
  delete environment.MEASURE_LIST_TIMINGS;
  jest.restoreAllMocks();
});

const measured = () =>
  warned.mock.calls
    .map(([line]: unknown[]) => String(line))
    .filter(line => line.startsWith('[measure]'));

describe('a measuring build', () => {
  beforeEach(() => {
    environment.MEASURE_LIST_TIMINGS = 'true';
  });

  it('marks a launch milestone once, from the bundle start', () => {
    markSinceStart('heldListsReady:test');
    markSinceStart('heldListsReady:test');

    expect(measured()).toEqual([
      expect.stringMatching(/^\[measure\] heldListsReady:test \d+ms$/),
    ]);
  });

  it('reports a duration and a frame sample', async () => {
    markDuration('rowsRestored 3 pending', 4.25);
    sampleFrames('scrollFrames', 0);
    while (measured().length < 2) await nextFrame();

    expect(measured()).toEqual([
      '[measure] rowsRestored 3 pending 4.3ms',
      expect.stringMatching(
        /^\[measure\] scrollFrames \d+(\.\d)?fps longest \d+\.\dms$/,
      ),
    ]);
  });

  it('reports a metric with its labels', () => {
    markMetric('feed_snapshot_total', 1, { kind: 'RECIPE' });

    expect(measured()).toEqual([
      '[measure] feed_snapshot_total{kind=RECIPE} 1.0',
    ]);
  });

  it('ends a tick span at the frame after its line shows', async () => {
    startSpan('bought:line-1');

    endSpansAtPaint('tickToPaint', 'bought', [{ id: 'line-2' }]);
    endSpansAtPaint('tickToPaint', 'bought', [{ id: 'line-1' }]);
    await nextFrame();

    expect(measured()).toEqual([
      expect.stringMatching(/^\[measure\] tickToPaint \d+\.\dms$/),
    ]);
  });
});

it('logs nothing without the measuring value', async () => {
  markSinceStart('heldListsReady:unmeasured');
  markDuration('rowsRestored 1 pending', 1);
  sampleFrames('scrollFrames', 0);
  startSpan('bought:line-1');
  endSpansAtPaint('tickToPaint', 'bought', [{ id: 'line-1' }]);
  await nextFrame();

  expect(measured()).toEqual([]);
});
