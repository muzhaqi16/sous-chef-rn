import {
  householdCheckOf,
  toHouseholdAlert,
  type HouseholdAlert,
  type HouseholdCheck,
} from '#domain/dietary';
import type { NamedItem } from '#domain/items/itemNames';
import { useHomeMembers } from '#features/home/hooks/useHomeMembers';
import { useCatalogName } from '#hooks/data/useCatalogName';
import { useTranslation } from '#i18n';
import { useIsApiUnavailable, useUser } from '#store/useAppStore';
import { useRestrictionsInPlay } from './useRestrictionsInPlay';

type WordedAlert = Parameters<typeof toHouseholdAlert>[0];

/** An alert as the API answers it, the food avoided with all its names. */
type AlertFromServer = WordedAlert & {
  restriction: { item?: NamedItem | null };
};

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
  const nameOf = useCatalogName();

  const inAppLanguage = ({
    restriction: { item, ...restriction },
    ...alert
  }: AlertFromServer): WordedAlert => ({
    ...alert,
    restriction: { ...restriction, item: item && { name: nameOf(item) } },
  });

  return {
    /** Unsure counts as yes: only a known absence of restrictions is no. */
    restrictionsApply: restrictionsInPlay !== false,
    wordAlerts: (alerts: readonly AlertFromServer[]): HouseholdAlert[] =>
      alerts.map(alert =>
        toHouseholdAlert(inAppLanguage(alert), members, t, currentUserId),
      ),
    checkOf: (read: {
      answered: boolean;
      failed: boolean;
      loading: boolean;
    }): HouseholdCheck =>
      householdCheckOf({ ...read, hasHome: !!homeId, offline }),
  };
}
