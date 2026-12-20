import React from 'react';
import { EmptyState } from '#components/molecules/EmptyState';
import { kitTestIDs } from '#components/testIDs';
import { useTranslation } from '#i18n';
import { goToAccount } from '#services/auth/accountOffer';

interface NeedsAccountStateProps {
  /** What needs the account, where the screen can say more than "this". */
  title?: string;
  testID?: string;
}

/** In place of what only an account brings: says so, and offers to create one. */
export const NeedsAccountState: React.FC<NeedsAccountStateProps> = ({
  title,
  testID = kitTestIDs.stateNeedsAccount,
}) => {
  const { t } = useTranslation();
  return (
    <EmptyState
      icon="person-circle-outline"
      title={title ?? t('withoutAccount.neededTitle')}
      description={t('withoutAccount.neededBody')}
      action={{ label: t('withoutAccount.create'), onPress: goToAccount }}
      testID={testID}
    />
  );
};
