import type { FeedAdapter } from '#apollo/feed/types';
import { referenceFeedOnStore } from './catalog/offline/referenceRowFeed';
import { homeFeedOnStore } from './home/offline/homeRowFeed';
import {
  mealPlanFeedOnStore,
  mealTemplateFeedOnStore,
} from './mealPlan/offline/mealPlanRowFeed';
import { pantryFeedOnStore } from './pantry/offline/pantryRowFeed';
import { userFeedOnStore } from './profile/offline/userRowFeed';
import { recipeFeedOnStore } from './recipes/offline/recipeRowFeed';
import { listFeedOnStore } from './shoppingList/offline/listRowFeed';

/**
 * Every feature's feed scope, for the feed engine (`feedRegistry`). Apart from
 * `registry.data.ts` because a feed reads the write kernel that registry feeds:
 * one module holding both would load in a cycle.
 */
export const FEATURE_FEED_ADAPTERS: readonly FeedAdapter[] = [
  // The order a pass reads them in: Today's gate, the default pantry's counts
  // (found through the home), first; reference data, which it needs none of, last.
  homeFeedOnStore,
  pantryFeedOnStore,
  listFeedOnStore,
  mealPlanFeedOnStore,
  userFeedOnStore,
  mealTemplateFeedOnStore,
  referenceFeedOnStore,
  recipeFeedOnStore,
];
