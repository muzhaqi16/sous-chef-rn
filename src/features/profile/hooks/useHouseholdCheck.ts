import {
  householdCheckOf,
  toHouseholdAlert,
  type HouseholdAlert,
  type HouseholdCheck,
} from '#domain/dietary';
import { useHomeMembers } from '#features/home/hooks/useHomeMembers';
import { useTranslation } from '#i18n';
import { useIsApiUnavailable, useUser } from '#store/useAppStore';
import { useRestrictionsInPlay } from './useRestrictionsInPlay';

type AlertFromServer = Parameters<typeof toHouseholdAlert>[0];

/**
 * How every screen reads the household's dietary alerts for a home: the
 * server's worded for the person looking, and what an answer, or none, means.
 */
export function useHouseholdCheck(homeId: string | null | undefined) {
  const { t } = useTranslation('common');
  const currentUserId = useUser()?.id;
  const members = useHomeMembers(homeId);
  const offline = useIsApiUnavailable();
  const restrictionsInPlay = useRestrictionsInPlay(homeId);

  return {
    /** Unsure counts as yes: only a known absence of restrictions is no. */
    restrictionsApply: restrictionsInPlay !== false,
    wordAlerts: (alerts: readonly AlertFromServer[]): HouseholdAlert[] =>
      alerts.map(alert => toHouseholdAlert(alert, members, t, currentUserId)),
    checkOf: (read: {
      answered: boolean;
      failed: boolean;
      loading: boolean;
    }): HouseholdCheck =>
      householdCheckOf({ ...read, hasHome: !!homeId, offline }),
  };
}
