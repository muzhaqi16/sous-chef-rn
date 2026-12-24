import React from 'react';
import { useIsFocused } from '@react-navigation/native';
import { useCurrentPantry } from '#features/pantry/hooks/useCurrentPantry';
import { useDeferredRender } from '#hooks/performance/useDeferredRender';
import { useExpiryPushAsk } from '../screens/useExpiryPushAsk';

const CurrentPantryAsk: React.FC = () => {
  const { pantry } = useCurrentPantry();
  useExpiryPushAsk({ pantryId: pantry?.id, isFocused: useIsFocused() });
  return null;
};

/**
 * The pantry tab's one ask to turn notifications on (`useExpiryPushAsk`); it
 * draws nothing. It starts with the tab's deferred content, not before it.
 */
export const ExpiryPushAsk: React.FC = () =>
  useDeferredRender() ? <CurrentPantryAsk /> : null;
