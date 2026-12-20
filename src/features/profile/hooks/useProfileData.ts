import { useAccount } from '#entities/account/accountData';
import { useAccountUser } from '#store/useAppStore';

/** The signed-in person's profile, from the account's row, and their email. */
export const useProfileData = () => {
  const email = useAccountUser()?.email ?? null;
  const { account, loading, refetch } = useAccount();
  return { email, profile: account?.profile ?? null, loading, refetch };
};
