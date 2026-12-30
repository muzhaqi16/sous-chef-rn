import { useTranslation } from '#i18n';
import type { MembershipRole } from '#entities/home/domain/home';
import type { RestrictionSeverity } from '#entities/account/domain/dietaryRestriction';
import { restrictionLabel } from '#domain/dietary';
import { useDataState } from '#hooks/app/useDataState';
import { useCatalogName } from '#hooks/data/useCatalogName';
import { useHomeDietaryNeedsRead } from './useHomeDietaryNeedsRead';

/**
 * What a need asks of the cook: a food avoided at its severity, a diet
 * followed, a goal aimed at.
 */
export type NeedGroup =
  | 'allergicTo'
  | 'intolerantTo'
  | 'avoids'
  | 'follows'
  | 'goals';

/** Strictest first: the order a cook reads them. */
const GROUP_ORDER: readonly NeedGroup[] = [
  'allergicTo',
  'intolerantTo',
  'avoids',
  'follows',
  'goals',
];

export interface DietaryNeed {
  id: string;
  /** Worded to show. */
  label: string;
  severity: RestrictionSeverity;
}

/** One member who shares with the home, and what the home sees of them. */
export interface MemberDietaryNeeds {
  membershipId: string;
  userId: string;
  role: MembershipRole;
  displayName: string | null;
  /** Only the groups the member holds, in `GROUP_ORDER`. */
  groups: { group: NeedGroup; needs: DietaryNeed[] }[];
}

function groupOf(restriction: {
  diet: unknown;
  healthGoal: unknown;
  severity: RestrictionSeverity;
}): NeedGroup {
  if (restriction.diet) return 'follows';
  if (restriction.healthGoal) return 'goals';
  switch (restriction.severity) {
    case 'ALLERGY':
      return 'allergicTo';
    case 'INTOLERANCE':
      return 'intolerantTo';
    case 'PREFERENCE':
    case 'GOAL':
      return 'avoids';
  }
}

/**
 * What a home's members cannot or will not eat, from the home's row: the feed
 * restates it when a member leaves or stops sharing.
 */
export function useHomeDietaryNeeds(homeId: string) {
  const { t } = useTranslation('home');
  const nameOf = useCatalogName();
  const { needs: shared, loading, refetch } = useHomeDietaryNeedsRead(homeId);

  // A member shows once their row lands, with the name it holds now.
  const members: MemberDietaryNeeds[] = (shared ?? []).flatMap(
    ({ membership, restrictions }) =>
      membership
        ? [
            {
              membershipId: membership.id,
              userId: membership.userId,
              role: membership.role,
              displayName: membership.displayName,
              groups: GROUP_ORDER.map(group => ({
                group,
                needs: restrictions
                  .filter(restriction => groupOf(restriction) === group)
                  .map(({ id, severity, item, ...kind }) => ({
                    id,
                    label: restrictionLabel(
                      { ...kind, item: item && { name: nameOf(item) } },
                      t,
                    ),
                    severity,
                  })),
              })).filter(({ needs }) => needs.length > 0),
            },
          ]
        : [],
  );

  const state = useDataState({
    loading,
    hasResult: shared !== undefined,
    isEmpty: members.length === 0,
  });

  return {
    members,
    state,
    retry: refetch,
  };
}
