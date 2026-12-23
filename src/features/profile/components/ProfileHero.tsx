import React from 'react';
import { View } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  type SharedValue,
} from 'react-native-reanimated';
import { StyleSheet } from 'react-native-unistyles';
import { useAnimatedTheme } from '#hooks/ui/useAnimatedTheme';
import { useTranslation } from '#i18n';
import { logger } from '#utils/environment';
import { Icon } from '#components/atoms/Icon';
import { AppPressable } from '#components/atoms/AppPressable';
import { CachedImage } from '#components/atoms/CachedImage';
import { Text } from '#components/atoms/Text';
import { profileTestIDs } from '#features/profile/testIDs';

const AVATAR_SIZE = 80;
const AVATAR_SCALE_MIN = 0.55;

export interface ProfileHeroProps {
  avatarUrl?: string | null;
  name: string;
  subtitle?: string;
  onAvatarPress: () => void;
  /** The scroll offset of the content the hero leads. */
  scrollY: SharedValue<number>;
}

/**
 * The identity block at the top of Profile's scroll content. It shrinks and
 * fades by transform and opacity only: its height stays fixed, so the offset
 * under the finger never moves while it collapses.
 */
export const ProfileHero: React.FC<ProfileHeroProps> = ({
  avatarUrl,
  name,
  subtitle,
  onAvatarPress,
  scrollY,
}) => {
  const { t } = useTranslation('profile');
  const animatedTheme = useAnimatedTheme();

  const avatarSurfaceStyle = useAnimatedStyle(() => {
    const theme = animatedTheme.get();
    return {
      borderRadius: theme.radii.full,
      backgroundColor: theme.colors.surface,
      borderWidth: theme.borderWidth.medium,
      borderColor: theme.colors.primary,
    };
  });
  const badgeLayoutStyle = useAnimatedStyle(() => {
    const theme = animatedTheme.get();
    const side = theme.sizes.icon.lg - theme.spacing.xs;
    return {
      right: -theme.spacing.xs,
      bottom: -theme.spacing.xs,
      width: side,
      height: side,
      borderRadius: theme.radii.full,
    };
  });
  const infoLayoutStyle = useAnimatedStyle(() => {
    const theme = animatedTheme.get();
    return { gap: theme.spacing['2xs'], marginTop: theme.spacing.md };
  });

  const avatarStyle = useAnimatedStyle(() => ({
    transform: [
      {
        scale: interpolate(
          scrollY.get(),
          [0, AVATAR_SIZE],
          [1, AVATAR_SCALE_MIN],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }));

  const badgeStyle = useAnimatedStyle(() => ({
    backgroundColor: animatedTheme.get().colors.primary,
    opacity: interpolate(
      scrollY.get(),
      [0, AVATAR_SIZE / 2],
      [1, 0],
      Extrapolation.CLAMP,
    ),
  }));

  const infoStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      scrollY.get(),
      [0, AVATAR_SIZE / 2],
      [1, 0],
      Extrapolation.CLAMP,
    ),
  }));

  return (
    <View style={styles.hero}>
      <AppPressable
        onPress={onAvatarPress}
        accessibilityLabel={t('a11y.changePhoto')}
      >
        <Animated.View
          collapsable={false}
          style={[styles.avatar, avatarSurfaceStyle, avatarStyle]}
        >
          {avatarUrl ? (
            <CachedImage
              uri={avatarUrl}
              testID={profileTestIDs.heroPhoto}
              style={styles.avatarImage}
              displaySize={AVATAR_SIZE}
              onError={() =>
                logger.warn('Avatar image failed to load:', avatarUrl)
              }
            />
          ) : (
            <Icon name="person" size="lg" tone="textSecondary" />
          )}
        </Animated.View>
        <Animated.View
          collapsable={false}
          style={[styles.badge, badgeLayoutStyle, badgeStyle]}
        >
          <Icon tone="iconOnPrimary" name="create" size="2xsPlus" />
        </Animated.View>
      </AppPressable>
      {(!!name || !!subtitle) && (
        <Animated.View
          collapsable={false}
          style={[styles.info, infoLayoutStyle, infoStyle]}
        >
          {!!name && (
            <Text role="heading" align="center">
              {name}
            </Text>
          )}
          {!!subtitle && (
            <Text role="caption" tone="secondary" align="center">
              {subtitle}
            </Text>
          )}
        </Animated.View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  hero: {
    alignItems: 'center',
  },
  avatar: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderCurve: 'continuous',
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  badge: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: {
    alignItems: 'center',
  },
});
