import React from 'react';
import { Text } from '#components/atoms/Text';
import { useTranslation } from '#i18n';

/**
 * What stands with any answer about a food: whether it is from earlier, and to
 * check the label. It stands alone where nothing matched, since the app never
 * calls a food safe.
 */
export const HouseholdAlertCaveat: React.FC<{
  /** The answer is from earlier: offline, it may be out of date. */
  isStale: boolean;
}> = ({ isStale }) => {
  const { t } = useTranslation('profile');
  return (
    <>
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
