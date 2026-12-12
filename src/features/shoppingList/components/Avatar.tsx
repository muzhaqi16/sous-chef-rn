/**
 * Avatar Component
 *
 * Displays a user avatar with fallback to initials or icon
 */

import React from 'react';
import { View, type AccessibilityProps } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { CachedImage } from '#components/atoms/CachedImage';
import { Icon, iconStepNear } from '#components/atoms/Icon';
import { getInitials } from '#features/shoppingList/utils/ownershipHelpers';
import { Text } from '#components/atoms/Text';

// Its rows name the list and who shared it, under their home's heading, so a
// screen reader passes it by: the initials alone would read as a stray letter.
const DECORATIVE: AccessibilityProps = {
  accessibilityElementsHidden: true,
  importantForAccessibility: 'no-hide-descendants',
};

interface AvatarProps {
  /** Avatar image URL */
  uri?: string | null;
  /** Display name for initials fallback */
  name?: string | null;
  /** Size of avatar in pixels */
  size?: number;
  /** Icon to show if no image/name available */
  fallbackIcon?: string;
  /** Icon library for fallback icon */
  fallbackIconLibrary?: string;
  /** Background color override */
  backgroundColor?: string;
  /** Text color override */
  textColor?: string;
}

export const Avatar: React.FC<AvatarProps> = ({
  uri,
  name,
  size = 40,
  fallbackIcon = 'person',
  fallbackIconLibrary,
  backgroundColor,
  textColor,
}) => {
  const containerStyle = {
    width: size,
    height: size,
    borderRadius: size / 2,
  };

  const fontSize = size * 0.4; // 40% of container size

  // Show image if URI is provided (CachedImage handles error fallback internally)
  if (uri) {
    return (
      <View {...DECORATIVE} style={[styles.container, containerStyle]}>
        <CachedImage
          uri={uri}
          style={{
            width: size,
            height: size,
            borderRadius: size / 2,
          }}
          displaySize={size}
        />
      </View>
    );
  }

  // Show initials if name is provided
  if (name) {
    const initials = getInitials(name);
    return (
      <View
        {...DECORATIVE}
        style={[
          styles.initialsContainer,
          containerStyle,
          backgroundColor && { backgroundColor },
        ]}
      >
        <Text
          role="bodyStrong"
          tone="onPrimaryLight"
          style={[{ fontSize }, textColor && { color: textColor }]}
        >
          {initials}
        </Text>
      </View>
    );
  }

  // Fallback to icon
  return (
    <View
      {...DECORATIVE}
      style={[
        styles.iconContainer,
        containerStyle,
        backgroundColor && { backgroundColor },
      ]}
    >
      <Icon
        name={fallbackIcon}
        size={iconStepNear(size * 0.6)}
        color={textColor}
        tone="textSecondary"
        library={fallbackIconLibrary}
      />
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  container: {
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    backgroundColor: theme.colors.primaryLight,
  },
  initialsContainer: {
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    backgroundColor: theme.colors.primaryLight,
  },
  iconContainer: {
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    backgroundColor: theme.colors.background,
  },
}));
