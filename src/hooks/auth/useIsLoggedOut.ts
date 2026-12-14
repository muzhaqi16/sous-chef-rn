import { useHoldsSessionTokens, useUser } from '#store/useAppStore';

export const useIsLoggedOut = () => {
  const user = useUser();
  const holdsTokens = useHoldsSessionTokens();
  return !user && !holdsTokens;
};
