import { feedEngine } from '#apollo/feed/feedEngine';
import { useAccountRow } from '#entities/user/accountRow';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useUser } from '#store/useAppStore';

const catchUp = async () => {
  feedEngine.catchUp();
};

/**
 * The signed-in account's row, live. A screen waits for it only while the API
 * is reachable and the device does not hold it yet; sign-in lands it.
 */
export function useAccount() {
  const account = useAccountRow(useUser()?.id ?? null);
  const offline = useIsApiUnavailable();
  return { account, loading: !account && !offline, refetch: catchUp };
}
