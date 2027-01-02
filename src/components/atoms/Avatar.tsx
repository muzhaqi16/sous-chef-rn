import React from 'react';
import { View, type AccessibilityProps } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { CachedImage } from '#components/atoms/CachedImage';
import { Icon, iconStepNear } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';

// What it stands in names the person, so a screen reader passes it by: the
// initial alone would read as a stray letter.
const DECORATIVE: AccessibilityProps = {
  accessibilityElementsHidden: true,
  importantForAccessibility: 'no-hide-descendants',
};

interface AvatarProps {
  uri?: string | null;
  /** Its initial shows without a photo; a glyph without either. */
  name?: string | null;
  size: number;
  /** The photo's. */
  testID?: string;
}

/** A person's photo, initial or glyph, in a ring that holds on any surface. */
export const Avatar: React.FC<AvatarProps> = ({ uri, name, size, testID }) => {
  const initial = name?.trim().charAt(0).toUpperCase();

  return (
    <View {...DECORATIVE} style={styles.ring(size)}>
      {uri ? (
        <CachedImage
          uri={uri}
          style={styles.photo}
          displaySize={size}
          testID={testID}
        />
      ) : initial ? (
        <Text
          role="bodyStrong"
          tone="onPrimaryLight"
          style={styles.initial(size)}
        >
          {initial}
        </Text>
      ) : (
        <Icon
          name="person"
          size={iconStepNear(size * 0.6)}
          tone="textSecondary"
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  ring: (size: number) => ({
    width: size,
    height: size,
    borderRadius: size / 2,
    borderWidth: theme.borderWidth.thin,
    borderColor: theme.colors.primary,
    backgroundColor: theme.colors.surface,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  }),
  photo: {
    width: '100%',
    height: '100%',
  },
  initial: (size: number) => ({
    fontSize: size * 0.4,
  }),
}));
