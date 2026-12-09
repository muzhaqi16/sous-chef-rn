import React, { useLayoutEffect } from 'react';
import { Platform } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Pressable } from '#components/atoms/themedComponents';
import { Text } from '#components/atoms/Text';
import { ExpandChevron } from '#components/atoms/ExpandChevron';
import { BarActions, type BarAction } from '#components/molecules/BarActions';
import { OfflineStatusPill } from '#components/molecules/OfflineStatusPill';
import type { TitleSwitch } from '#components/molecules/TabScreenHeader';
import { useHeaderOverflow } from '#components/organisms/HeaderActionMenu';
import { kitTestIDs } from '#components/testIDs';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useOfflineStatus } from '#hooks/ui/useOfflineStatus';
import type { ScreenHeaderConfig } from './Screen';

// iOS 26 sets each bar button on glass; earlier iOS and Android draw none, so
// over a photo the buttons carry the kit's chip.
const SYSTEM_GLASS =
  Platform.OS === 'ios' && parseInt(String(Platform.Version)) >= 26;

// The platform's own glyph, for a back the bar draws itself.
const BACK_ICON = Platform.OS === 'ios' ? 'chevron-back' : 'arrow-back';

/** A bar laid over the top of the screen, as over a photo. */
export interface HeaderOverlay {
  /** Drawn in place of the title. */
  title: () => React.ReactNode;
  /** Drawn behind the bar, which is otherwise clear. */
  background: () => React.ReactNode;
}

const SwitchableTitle: React.FC<{ title: string; switchable: TitleSwitch }> = ({
  title,
  switchable,
}) => (
  <Pressable
    onPress={switchable.onPress}
    accessibilityRole="button"
    testID={kitTestIDs.headerTitleButton}
    style={styles.switchable}
  >
    <Text role="heading" numberOfLines={1} style={styles.switchableText}>
      {title}
    </Text>
    <ExpandChevron expanded={switchable.open ?? false} tone="textPrimary" />
  </Pressable>
);

/**
 * A standard header handed to the platform's bar, which shows for its route
 * while this is mounted; it draws nothing itself. The platform's back button
 * pops the screen; `back` runs only where there is nothing to pop to, a deep
 * link opened alone, which the platform gives none.
 */
export const NativeHeader: React.FC<{
  header: ScreenHeaderConfig;
  overlay?: HeaderOverlay;
}> = ({ header, overlay }) => {
  const { setHeaderOptions, navigation } = useAppNavigation();
  const { t } = useTranslation();
  const { offline } = useOfflineStatus();
  const actions = useHeaderOverflow(header.actions ?? []);
  const { close, back, switchable } = header;
  const title = header.title ?? '';
  const chips = !!overlay && !SYSTEM_GLASS;

  useLayoutEffect(() => {
    setHeaderOptions({ headerShown: true });
    return () => setHeaderOptions({ headerShown: false });
  }, [setHeaderOptions]);

  useLayoutEffect(() => {
    const canPop = navigation.canGoBack();
    const goBack = canPop ? () => navigation.goBack() : back;
    const leading: BarAction | undefined = close
      ? {
          icon: 'close',
          accessibilityLabel: t('labels.close'),
          onPress: close,
          testID: kitTestIDs.headerCloseButton,
        }
      : goBack && (chips || !canPop)
      ? {
          icon: BACK_ICON,
          accessibilityLabel: t('labels.goBack'),
          onPress: goBack,
          testID: kitTestIDs.headerBackButton,
        }
      : undefined;
    setHeaderOptions({
      title,
      headerTitle:
        overlay?.title ??
        (switchable
          ? () => <SwitchableTitle title={title} switchable={switchable} />
          : undefined),
      // An empty custom view would still draw iOS's glass capsule.
      headerRight:
        offline || actions.length > 0
          ? () => (
              <BarActions
                leading={<OfflineStatusPill />}
                actions={actions}
                chips={chips}
              />
            )
          : undefined,
      headerBackVisible: !leading,
      headerLeft: leading
        ? () => <BarActions actions={[leading]} chips={chips} />
        : undefined,
      headerTransparent: !!overlay,
      headerBackground: overlay?.background,
      // The overlay fills the bar itself, so neither the stack's fill nor
      // iOS's edge blur covers what it lies over.
      ...(overlay && {
        headerStyle: { backgroundColor: 'transparent' },
        scrollEdgeEffects: { top: 'hidden' },
      }),
    });
  }, [
    setHeaderOptions,
    navigation,
    title,
    switchable,
    overlay,
    chips,
    offline,
    actions,
    close,
    back,
    t,
  ]);

  return null;
};

const styles = StyleSheet.create(theme => ({
  switchable: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
  },
  // Shrinks before the chevron, so a long title ellipsizes beside it.
  switchableText: {
    flexShrink: 1,
  },
}));
