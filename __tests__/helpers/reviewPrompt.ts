import { requirePlatform } from '#platform/install';
import { lastTroubleAt, whenToastsQuiet } from '#services/toastService';
import { useReviewPromptStore } from '#store/reviewPromptStore';

const THREE_DAYS_OF_USE = ['2026-10-20', '2026-10-24', '2026-10-28'];

/**
 * The device is due to ask for a rating: three days of use, no trouble seen,
 * and its toasts (`jest.setup.js`'s fake) quiet at once. The signed-in,
 * onboarded person is the test's seed (`anAccount`). Returns the OS prompt's
 * `request`, which the app calls once a success has settled.
 */
export function dueForReview(): jest.SpyInstance {
  for (const day of THREE_DAYS_OF_USE) {
    useReviewPromptStore.getState().recordActiveDay(day);
  }
  jest.mocked(lastTroubleAt).mockReturnValue(null);
  jest.mocked(whenToastsQuiet).mockImplementation((_quietMs, then) => {
    queueMicrotask(then);
    return () => {};
  });
  return jest.spyOn(requirePlatform('reviewPrompt'), 'request');
}
