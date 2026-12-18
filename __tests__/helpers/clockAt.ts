/**
 * Fakes the clock alone, at `now` (the real time when omitted): `Date` reads
 * it, while every timer, frame and microtask the code under test sets still
 * runs as it does.
 */
export const clockAt = (now?: Date) =>
  jest.useFakeTimers({
    ...(now && { now }),
    doNotFake: [
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
    ],
  });
