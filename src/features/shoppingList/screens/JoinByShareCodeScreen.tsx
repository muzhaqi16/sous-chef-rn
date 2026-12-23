import React, { useState } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';

import type { StaticScreenProps } from '@react-navigation/native';
import { Icon } from '#components/atoms/Icon';
import { LoadingBranded } from '#components/molecules/Loading';
import { useJoinShoppingListByShareCode } from '#features/shoppingList/hooks/useJoinShoppingListByShareCode';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useJoinLinkAuthGate } from '#hooks/deepLink/useJoinLinkAuthGate';
import { trackJoined } from '#services/telemetry/growthEvents';
import { useVerifiedEmailGate } from '#hooks/auth/useEmailVerification';
import { useSetSelectedShoppingListId } from '#store/useAppStore';
import { toastService } from '#services/toastService';
import { executeWithLoadingState } from '#utils/finallyHelpers';
import { Text } from '#components/atoms/Text';
import { SubScreen } from '#components/templates/SubScreen';
import { NeedsAccountState } from '#components/organisms/NeedsAccountState';
import { CodeEntryForm } from '#components/organisms/CodeEntryForm';

export const JoinByShareCodeScreen: React.FC<
  StaticScreenProps<{ shareCode?: string } | undefined>
> = ({ route }) => {
  const { t } = useTranslation('shoppingList');
  const { toShoppingListMain } = useAppNavigation();
  const initialCode = route.params?.shareCode ?? '';

  // Joining requires auth — queue the code and redirect to sign-in when logged
  // out (replayed after login by useDeepLinkRouter).
  const gate = useJoinLinkAuthGate('join_list', initialCode);

  const [joining, setJoining] = useState(false);
  const setSelectedShoppingListId = useSetSelectedShoppingListId();

  const { requireVerifiedEmail } = useVerifiedEmailGate();
  const { joinByShareCode } = useJoinShoppingListByShareCode();

  const handleJoin = (code: string) => {
    if (!requireVerifiedEmail()) return;

    void executeWithLoadingState(async () => {
      const joined = await joinByShareCode(
        code,
        t('shoppingListScreens.joinFailed'),
      );
      if (!joined.shoppingList) {
        toastService.error(joined.body ?? t('shoppingListScreens.joinFailed'));
        return;
      }

      trackJoined(
        'list',
        initialCode && code === initialCode ? 'link' : 'code',
      );
      setSelectedShoppingListId(joined.shoppingList.id);
      toShoppingListMain();
      toastService.success(
        t('labels.joined', {
          name: joined.shoppingList.name || t('labels.shoppingList'),
        }),
      );
    }, setJoining);
  };

  if (gate === 'needsAccount') {
    return (
      <SubScreen title={t('shoppingListScreens.joinTitle')} scroll="none">
        <NeedsAccountState title={t('withoutAccount.joining')} />
      </SubScreen>
    );
  }

  if (gate === 'signingIn') {
    return (
      <SubScreen title={t('shoppingListScreens.joinTitle')} scroll="none">
        <LoadingBranded />
      </SubScreen>
    );
  }

  return (
    <SubScreen title={t('shoppingListScreens.joinTitle')} scroll="none">
      <View style={styles.content}>
        <View style={styles.intro}>
          <View style={styles.iconContainer}>
            <Icon name="link-outline" size="xl" tone="primary" />
          </View>

          <Text
            role="heading"
            accessibilityRole="header"
            align="center"
            style={styles.title}
          >
            {t('shoppingListScreens.joinEnterCodeTitle')}
          </Text>
          <Text role="body" tone="secondary" align="center">
            {t('shoppingListScreens.joinEnterCodeDescription')}
          </Text>
        </View>

        <CodeEntryForm
          defaultCode={initialCode}
          placeholder={t('shoppingListScreens.joinCodePlaceholder')}
          submitLabel={t('shoppingListScreens.joinButton')}
          requiredMessage={() => t('shoppingListScreens.joinEmptyCodeError')}
          onSubmit={handleJoin}
          submitting={joining}
        />
      </View>
    </SubScreen>
  );
};

const styles = StyleSheet.create(theme => ({
  content: {
    flex: 1,
    paddingVertical: theme.spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.layout.sectionGap,
  },
  intro: {
    alignItems: 'center',
  },
  iconContainer: {
    marginBottom: theme.spacing.lg,
  },
  title: {
    marginBottom: theme.spacing.sm,
  },
}));
