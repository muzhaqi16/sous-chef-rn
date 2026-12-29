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
 * The mark of a food the household avoids: how serious, and how many more. Only
 * drawn, for a row or tile that is itself the press; `HouseholdAlerts` is the
 * mark that opens its own pop-up.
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
