import type { FeatureManifest } from '../types';
import { PantryStack } from '#navigation/stacks/PantryStack';

export const pantryFeature: FeatureManifest = {
  id: 'pantry',
  tab: {
    screenName: 'Pantry',
    titleKey: 'labels.pantry',
    order: 10,
    icon: 'home',
    mainScreen: 'PantryMain',
    stack: PantryStack,
  },
};
