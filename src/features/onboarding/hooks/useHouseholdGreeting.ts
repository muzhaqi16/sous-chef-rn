import { MembershipRole } from '#graphql/generated/schemaTypes';
import { useSelectedHomeId } from '#store/useAppStore';
import { useUpdateHomeFields } from '#features/home/hooks/useUpdateHomeFields';
import { useViewerMembership } from '#features/home/hooks/useViewerMembership';
import { useHeldHome } from '#features/home/hooks/useHeldHome';
import { useFirstName } from './useFirstName';

/**
 * Who the household question greets, and the home it names: the first name
 * given at sign-up, and the selected home, which only its owner may rename.
 * The home is null until setup has made it and the device holds it.
 */
export function useHouseholdGreeting() {
  const firstName = useFirstName();
  const homeId = useSelectedHomeId();
  const home = useHeldHome(homeId ?? null);
  const { updateHomeFields } = useUpdateHomeFields(homeId ?? '');
  const membership = useViewerMembership(homeId);

  return {
    firstName,
    homeName: home?.name ?? null,
    canRename: !!home && membership?.role === MembershipRole.Owner,
    /** True when the new name landed or is queued; `fallback` is the failure copy. */
    rename: async (name: string, fallback: string): Promise<boolean> =>
      home ? !(await updateHomeFields({ name }, home, fallback)) : false,
  };
}
