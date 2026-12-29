import React, { useState } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';

import type { StaticScreenProps } from '@react-navigation/native';
import { Button } from '#components/molecules/Button';
import { Text } from '#components/atoms/Text';
import { Icon } from '#components/atoms/Icon';
import { ErrorState } from '#components/molecules/ErrorState';
import { DataStateView } from '#components/organisms/DataStateView';
import { NeedsAccountState } from '#components/organisms/NeedsAccountState';
import { LoadingBranded } from '#components/molecules/Loading';
import {
  useJoinHomeByCode,
  type HomeToOpen,
} from '#features/home/hooks/useJoinHomeByCode';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useJoinLinkAuthGate } from '#hooks/deepLink/useJoinLinkAuthGate';
import { trackJoined } from '#services/telemetry/growthEvents';
import { useVerifiedEmailGate } from '#hooks/auth/useEmailVerification';
import {
  useSetSelectedHomeId,
  useSetSelectedShoppingListId,
} from '#store/useAppStore';
import { toastService } from '#services/toastService';
import { executeWithLoadingState } from '#utils/finallyHelpers';
import { SubScreen } from '#components/templates/SubScreen';
import { firstNonBlank } from '#domain/firstNonBlank';
import { CodeEntryForm } from '#components/organisms/CodeEntryForm';

/**
 * Join a home via share link or a typed code. Mirrors
 * {@link JoinByShareCodeScreen} but adds a preview-then-confirm step, so the
 * user sees the home name and member count before committing. Someone already
 * in the home opens it instead.
 */
export const JoinHomeByCodeScreen: React.FC<
  // `list`: a household list's join link names the list it invites to.
  StaticScreenProps<{ joinCode?: string; list?: string }>
> = ({ route }) => {
  const { t } = useTranslation('home');
  const { toPantryMain, toShoppingListMain } = useAppNavigation();
  const setSelectedHomeId = useSetSelectedHomeId();
  const setSelectedShoppingListId = useSetSelectedShoppingListId();
  const initialCode = route.params.joinCode ?? '';
  const linkedList = route.params.list;

  // Joining requires auth — queue the code and redirect to sign-in when logged
  // out (replayed after login by useDeepLinkRouter).
  const gate = useJoinLinkAuthGate('join_home', initialCode, linkedList);

  // `code` is the code being previewed or joined, empty while one is typed;
  // the entry field opens on `lastCode`, so a mistyped code is fixed in place.
  const [code, setCode] = useState(initialCode);
  const [lastCode, setLastCode] = useState(initialCode);
  const [joining, setJoining] = useState(false);

  // A second link opened while this screen shows arrives as new params on the
  // same screen: the preview follows the link, not the first code.
  const [linkedCode, setLinkedCode] = useState(initialCode);
  if (initialCode !== linkedCode) {
    setLinkedCode(initialCode);
    setCode(initialCode);
    setLastCode(initialCode);
  }

  const {
    home,
    previewLoading,
    previewState,
    retryPreview,
    joinHome,
    homeToOpen,
  } = useJoinHomeByCode({
    code,
    skip: gate !== 'open',
  });
  // A typed code is not the link's, so the link's list is not its.
  const namedList = code === initialCode ? linkedList : undefined;

  const { requireVerifiedEmail } = useVerifiedEmailGate();

  const handleUseDifferentCode = () => {
    setLastCode(code);
    setCode('');
  };

  const show = ({ homeId, homeKnown, landingListId }: HomeToOpen) => {
    // An unknown home would read as one the user left, and be swapped
    // back out for the account default.
    if (homeKnown) setSelectedHomeId(homeId);
    if (landingListId) {
      setSelectedShoppingListId(landingListId);
      toShoppingListMain();
    } else {
      toPantryMain();
    }
  };

  const handleOpen = (homeId: string) => {
    void executeWithLoadingState(async () => {
      show(await homeToOpen(homeId, namedList));
    }, setJoining);
  };

  const handleJoin = () => {
    if (!code) {
      return;
    }
    if (!requireVerifiedEmail()) return;

    void executeWithLoadingState(
      async () => {
        const outcome = await joinHome(code, namedList);
        if (!outcome.joined) {
          toastService.error(outcome.body);
          return;
        }
        trackJoined('home', code === initialCode ? 'link' : 'code');
        show(outcome);
        toastService.success(
          t('labels.joined', {
            name: firstNonBlank(home?.name) ?? t('labels.home'),
          }),
        );
      },
      setJoining,
      () => {
        toastService.error(t('joinHome.joinFailed'));
      },
    );
  };

  const renderBody = () => {
    if (gate === 'needsAccount') {
      return <NeedsAccountState title={t('withoutAccount.joining')} />;
    }

    // Redirecting to sign-in, or resolving the preview for the chosen code.
    if (gate === 'signingIn' || (!!code && previewLoading && !home)) {
      return <LoadingBranded />;
    }

    // Manual-entry state — no code chosen yet.
    if (!code) {
      return (
        <View style={styles.content}>
          <View style={styles.iconContainer}>
            <Icon name="home-outline" size="xl" tone="primary" />
          </View>
          <Text
            role="heading"
            accessibilityRole="header"
            align="center"
            style={styles.title}
          >
            {t('joinHome.enterCodeTitle')}
          </Text>
          <Text
            role="body"
            tone="secondary"
            align="center"
            style={styles.description}
          >
            {t('joinHome.enterCodeDescription')}
          </Text>
          <CodeEntryForm
            defaultCode={lastCode}
            placeholder={t('labels.enterJoinCode')}
            submitLabel={t('joinHome.findHome')}
            requiredMessage={() => t('labels.pleaseEnterAJoinCode')}
            onSubmit={setCode}
          />
        </View>
      );
    }

    // No answer is not a code that matched nothing.
    if (previewState === 'error' || previewState === 'offline') {
      return <DataStateView state={previewState} onRetry={retryPreview} />;
    }

    // Code entered but no home matched it.
    if (!home) {
      return (
        <ErrorState
          icon="alert-circle-outline"
          title={t('errors.homeNotFound')}
          message={t('joinHome.notFoundDescription')}
          severity="error"
          alignment="center"
          onRetry={handleUseDifferentCode}
          retryLabel={t('joinHome.tryDifferentCode')}
        />
      );
    }

    // Preview-then-confirm (home is non-null here).
    const memberCount = home.memberCount ?? 0;
    const ownHomeId = home.isAlreadyMember ? home.homeId : null;
    return (
      <View style={styles.content}>
        <View style={styles.iconContainer}>
          <Icon name="home" size="xl" tone="primary" />
        </View>
        <Text role="body" tone="secondary" align="center" style={styles.title}>
          {ownHomeId ? t('joinHome.alreadyIn') : t('joinHome.invitedToJoin')}
        </Text>
        <View style={styles.previewCard}>
          <Text role="heading" align="center">
            {home.name}
          </Text>
          <Text
            role="caption"
            tone="secondary"
            align="center"
            style={styles.meta}
          >
            {t('labels.memberCount', { count: memberCount })}
          </Text>
        </View>
        <Button
          title={ownHomeId ? t('joinHome.openHome') : t('labels.joinHome')}
          onPress={() => {
            if (ownHomeId) handleOpen(ownHomeId);
            else handleJoin();
          }}
          loading={joining}
          style={styles.actionButton}
        />
        <Button
          title={t('joinHome.enterDifferentCode')}
          variant="ghost"
          onPress={handleUseDifferentCode}
          disabled={joining}
          style={styles.secondaryButton}
        />
      </View>
    );
  };

  return (
    <SubScreen title={t('labels.joinHome')} scroll="none">
      {renderBody()}
    </SubScreen>
  );
};

export default JoinHomeByCodeScreen;

const styles = StyleSheet.create(theme => ({
  content: {
    flex: 1,
    paddingVertical: theme.spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconContainer: {
    marginBottom: theme.spacing.lg,
  },
  title: {
    marginBottom: theme.spacing.sm,
  },
  description: {
    marginBottom: theme.spacing.xl,
  },
  previewCard: {
    width: '100%',
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.xl,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radii.sm,
    borderCurve: 'continuous',
    alignItems: 'center',
  },
  meta: {
    marginTop: theme.spacing.xs,
  },
  actionButton: {
    width: '100%',
  },
  secondaryButton: {
    width: '100%',
    marginTop: theme.spacing.sm,
  },
}));
