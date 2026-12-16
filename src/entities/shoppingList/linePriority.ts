import { Priority } from '#graphql/generated/schemaTypes';

/** The app's priority ranks, low to high, each as the API names it. */
const PRIORITY_BY_RANK = [Priority.Low, Priority.Normal, Priority.High];

const RANK_OF_PRIORITY: Record<Priority, number> = {
  [Priority.Low]: 0,
  [Priority.Normal]: 1,
  [Priority.High]: 2,
  [Priority.Urgent]: 3,
};

/** A line's priority as the app ranks it: 0 low, 1 normal, 2 high, 3 urgent. */
export const rankOfPriority = (priority: Priority): number =>
  RANK_OF_PRIORITY[priority];

/** The priority a write sends for `rank`; undefined for one a write may not set. */
export const priorityOfRank = (rank: number): Priority | undefined =>
  PRIORITY_BY_RANK[rank];
