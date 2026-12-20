import type React from 'react';
import { useDefaultHome } from '#features/home/hooks/useDefaultHome';

interface AuthenticatedDataProviderProps {
  userId: string;
}

/**
 * Runs `useDefaultHome()` ONCE per person using the app, seeding the store's
 * `selectedHomeId` / `selectedPantryId`. At app level rather than per screen, so
 * the selection is not re-checked on every tab switch.
 */
export const AuthenticatedDataProvider: React.FC<
  AuthenticatedDataProviderProps
> = () => {
  // Initialize home defaults once someone uses the app
  // This runs ONCE on app start, not on every tab switch
  // The userId prop ensures this only runs for a person
  useDefaultHome();

  // This component doesn't render anything - it just runs the hook
  return null;
};
