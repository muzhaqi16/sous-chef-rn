import { useAccount } from '#hooks/settings/useAccount';
import { useUser } from '#store/useAppStore';

/** The signed-in person's profile, from the account's row. */
export const useProfileData = () => {
  const user = useUser();
  const { account, loading, refetch } = useAccount();
  return { user, profile: account?.profile ?? null, loading, refetch };
};
