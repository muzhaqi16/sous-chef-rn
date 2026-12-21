import { useHoldsSessionTokens, useAccountUser } from '#store/useAppStore';

export const useIsLoggedOut = () => {
  const user = useAccountUser();
  const holdsTokens = useHoldsSessionTokens();
  return !user && !holdsTokens;
};
