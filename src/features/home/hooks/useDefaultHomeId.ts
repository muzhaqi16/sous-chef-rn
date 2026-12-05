import { useAccountRow } from '#entities/user/accountRow';
import { useUserId } from '#store/useAppStore';

/** The signed-in account's default home, or null with none or no account. */
export function useDefaultHomeId(): string | null {
  return useAccountRow(useUserId() ?? null)?.defaultHomeId ?? null;
}
