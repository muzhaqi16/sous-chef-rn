import { Telemetry } from '#services/telemetry';
import { registerSessionTeardown } from '#store/sessionTeardown';

/** What began the wait: a sign-in answered, or a launch with a session stored. */
export type TodayReadyTrigger = 'sign_in' | 'launch';

let clock: { trigger: TodayReadyTrigger; startedAt: number } | null = null;

/**
 * A session that lands straight on Today begins. Not one that stops for the
 * person first (verification, onboarding, a prompt): that wait is theirs.
 */
export function startTodayClock(trigger: TodayReadyTrigger): void {
  clock = { trigger, startedAt: performance.now() };
}

/** Today is drawn with its data held: `today_ready_ms`, once per session. */
export function markTodayReady(): void {
  if (!clock) return;
  Telemetry.histogram('today_ready_ms', performance.now() - clock.startedAt, {
    trigger: clock.trigger,
  });
  clock = null;
}

/** The API went away before Today held its data: counted, never timed. */
export function interruptTodayClock(): void {
  if (!clock) return;
  Telemetry.increment('today_ready_interrupted_total', 1, {
    trigger: clock.trigger,
  });
  clock = null;
}

registerSessionTeardown('today-ready-clock', () => {
  clock = null;
});
