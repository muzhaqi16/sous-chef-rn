import { Telemetry } from '#services/telemetry';
import { runSessionTeardown } from '#store/sessionTeardown';
import {
  interruptTodayClock,
  markTodayReady,
  startTodayClock,
} from '../todayReady';

beforeEach(() => {
  jest.clearAllMocks();
});

it('times a session to Today once, under what began it', () => {
  startTodayClock('sign_in');
  markTodayReady();
  markTodayReady();

  expect(Telemetry.histogram).toHaveBeenCalledTimes(1);
  expect(Telemetry.histogram).toHaveBeenCalledWith(
    'today_ready_ms',
    expect.any(Number),
    { trigger: 'sign_in' },
  );
});

it('counts a wait the API cut off, and times nothing after it', () => {
  startTodayClock('launch');
  interruptTodayClock();
  markTodayReady();

  expect(Telemetry.increment).toHaveBeenCalledWith(
    'today_ready_interrupted_total',
    1,
    { trigger: 'launch' },
  );
  expect(Telemetry.histogram).not.toHaveBeenCalled();
});

it('drops a wait the session ended in', async () => {
  startTodayClock('sign_in');
  await runSessionTeardown();
  markTodayReady();

  expect(Telemetry.histogram).not.toHaveBeenCalled();
});
