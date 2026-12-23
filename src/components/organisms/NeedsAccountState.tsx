import React from 'react';
import {
  EmptyState,
  type EmptyStateProps,
} from '#components/molecules/EmptyState';
import { kitTestIDs } from '#components/testIDs';
import { useTranslation } from '#i18n';
import { goToAccount } from '#services/auth/accountOffer';

interface NeedsAccountStateProps {
  /** What needs the account, where the screen can say more than "this". */
  title?: string;
  /** What an account brings here, or what works without one. */
  description?: string;
  /** `compact` inside a sheet or beside other content. */
  size?: EmptyStateProps['size'];
  /** What works without one: the main button, the account second. */
  lead?: EmptyStateProps['secondaryAction'];
  testID?: string;
}

/** In place of what only an account brings: says so, and offers to create one. */
export const NeedsAccountState: React.FC<NeedsAccountStateProps> = ({
  title,
  description,
  size,
  lead,
  testID = kitTestIDs.stateNeedsAccount,
}) => {
  const { t } = useTranslation('common');
  const create = { label: t('withoutAccount.create'), onPress: goToAccount };
  return (
    <EmptyState
      icon="person-circle-outline"
      title={title ?? t('withoutAccount.neededTitle')}
      description={description ?? t('withoutAccount.neededBody')}
      action={lead ?? create}
      secondaryAction={lead ? create : undefined}
      size={size}
      testID={testID}
    />
  );
};
