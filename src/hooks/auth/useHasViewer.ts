import { useUsesWithoutAccount } from '#store/useAppStore';
import { useIsLoggedOut } from './useIsLoggedOut';

/** Someone is using the app, with an account or without: their rows can be read. */
export const useHasViewer = (): boolean => {
  const isLoggedOut = useIsLoggedOut();
  const withoutAccount = useUsesWithoutAccount();
  return withoutAccount || !isLoggedOut;
};
