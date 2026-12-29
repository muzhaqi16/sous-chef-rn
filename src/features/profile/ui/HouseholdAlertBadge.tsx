import React from 'react';
import { Badge } from '#components/atoms/Badge';
import {
  householdAlertSummary,
  isStrictSeverity,
  strictestFirst,
  type HouseholdAlert,
} from '#domain/dietary';
import { useTranslation } from '#i18n';

/**
 * The one mark a food takes anywhere in a list when the household avoids it:
 * how serious, and how many more. Its row or tile is what is pressed, and opens
 * a sheet with `HouseholdAlertDetails`. Nothing avoided draws nothing, which
 * never says the food is safe.
 */
export const HouseholdAlertBadge: React.FC<{
  alerts: readonly HouseholdAlert[];
}> = ({ alerts }) => {
  const { t } = useTranslation('profile');
  const [lead] = strictestFirst(alerts);
  const summary = householdAlertSummary(alerts, t);
  if (!lead || !summary) return null;
  const isStrict = isStrictSeverity(lead.severity);
  return (
    <Badge
      variant={isStrict ? 'danger' : 'warning'}
      icon={isStrict ? 'alert-circle' : 'warning'}
    >
      {summary}
    </Badge>
  );
};
