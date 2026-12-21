/**
 * How asking the server again went: `error` is what kept it from answering,
 * absent once it answered. An Apollo `refetch()` resolves to one as it is.
 */
export interface RefreshOutcome {
  readonly error?: unknown;
}

/** Several asked together, as one: it settles with the last, with the first failure. */
export async function refreshedTogether(
  asked: readonly Promise<RefreshOutcome | null>[],
): Promise<RefreshOutcome> {
  const answers = await Promise.allSettled(asked);
  const errors = answers.map((answer): unknown =>
    answer.status === 'rejected' ? answer.reason : answer.value?.error,
  );
  return { error: errors.find(error => error !== undefined) };
}
