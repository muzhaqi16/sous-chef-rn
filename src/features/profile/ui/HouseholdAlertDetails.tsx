import React from 'react';
import { Text } from '#components/atoms/Text';
import type { HouseholdAlert } from '#domain/dietary';
import { useTranslation } from '#i18n';
import { HouseholdAlertList } from './HouseholdAlertList';

/**
 * Everything the app says of a food it checked for the household: the alerts,
 * whether the answer is from earlier, and to check the label. With no alert the
 * caveat stands alone: the app never calls a food safe.
 */
export const HouseholdAlertDetails: React.FC<{
  alerts: readonly HouseholdAlert[];
  /** The answer is from earlier: offline, it may be out of date. */
  isStale: boolean;
}> = ({ alerts, isStale }) => {
  const { t } = useTranslation('profile');
  return (
    <>
      <HouseholdAlertList alerts={alerts} />
      {isStale ? (
        <Text role="caption" tone="secondary">
          {t('dietaryAlerts.stale')}
        </Text>
      ) : null}
      <Text role="caption" tone="secondary">
        {t('dietaryAlerts.checkLabel')}
      </Text>
    </>
  );
};
