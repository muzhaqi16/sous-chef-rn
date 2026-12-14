import { useAccount } from '#entities/account/accountData';

/** The signed-in account's default home, or null with none or no account. */
export function useDefaultHomeId(): string | null {
  return useAccount().account?.defaultHomeId ?? null;
}
