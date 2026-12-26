import type React from 'react';
import { useGoneOffer } from '#features/pantry/hooks/useGoneOffer';

/** `useGoneOffer` for the shopping list, which imports no later feature. */
export const GoneOffer: React.FC<{
  children: (offer: ReturnType<typeof useGoneOffer>) => React.ReactNode;
}> = ({ children }) => children(useGoneOffer());
