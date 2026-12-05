import { resolveReadingSystem, type ReadingSystem } from '#domain/measure';
import { useAccountRow } from '#entities/user/accountRow';
import { useUser } from '#store/useAppStore';

/**
 * The unit system amounts are shown in, from the account's row: sign-in lands
 * it, and a change of setting shows on it at once, offline too. For signed-in
 * screens; read once per screen or list and passed to rows.
 */
export function useReadingSystem(): ReadingSystem {
  const settings = useAccountRow(useUser()?.id ?? null)?.settings;
  return resolveReadingSystem(
    settings?.preferredUnitSystem,
    settings?.deviceUnitSystem,
  );
}
