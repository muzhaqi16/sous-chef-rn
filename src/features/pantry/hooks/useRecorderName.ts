import { getMemberDisplayName } from '#entities/home/domain/memberName';
import { useMembersOf } from '#entities/home/homeData';
import { useCurrentHome } from '#features/pantry/hooks/useCurrentHome';
import { useTranslation } from '#i18n';
import { useUserId } from '#store/useAppStore';

/**
 * Names who recorded something in the pantry. Null in a home of one, where it
 * says nothing, and for someone who has left it.
 */
export function useRecorderName(): (userId: string) => string | null {
  const { t } = useTranslation('common');
  const viewerId = useUserId();
  const { currentHome } = useCurrentHome();
  const members = useMembersOf(currentHome?.id ?? null);

  return userId => {
    const member =
      members.length > 1
        ? members.find(held => held.userId === userId)
        : undefined;
    return member
      ? getMemberDisplayName(member, t, viewerId ?? undefined)
      : null;
  };
}
