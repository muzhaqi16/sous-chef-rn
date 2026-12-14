/** The share of a list's items bought, as the API states it: a percentage, 0 for an empty list. */
export const completionRateOf = (completed: number, total: number): number =>
  total > 0 ? (completed / total) * 100 : 0;
