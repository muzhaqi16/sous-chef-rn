import type { ReviewPacing } from '#domain/reviewPrompt';
import { useReviewPromptStore } from './reviewPromptStore';

// How this device has been asked for a rating OUTSIDE React, by name. Each
// reads when called, never as a module loads.

/** The days of use and the last request, which pace the next one. */
export const reviewPacing = (): ReviewPacing => {
  const { activeDays, lastRequestedAt, lastRequestedVersion } =
    useReviewPromptStore.getState();
  return { activeDays, lastRequestedAt, lastRequestedVersion };
};

/** Records a request for a rating, made at `at` by app version `version`. */
export const recordReviewRequest = (at: number, version: string): void => {
  useReviewPromptStore.getState().recordRequest(at, version);
};

/** Counts `day` as a day of use; a day counts once. */
export const recordActiveDay = (day: string): void => {
  useReviewPromptStore.getState().recordActiveDay(day);
};
