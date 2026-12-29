import React from 'react';
import { View } from 'react-native';
import Slider from '@callstack/slider';
import { StyleSheet, withUnistyles } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { AppPressable } from '#components/atoms/AppPressable';
import { Text } from '#components/atoms/Text';
import {
  EMPTY_LEVEL,
  FULL_LEVEL,
  PACKAGE_LEVELS,
} from '#entities/pantryItem/domain/openPackage';
import { useTextEnlarged } from '#hooks/ui/useTextEnlarged';
import { formatQuantityAsFraction } from '#utils/formatQuantity';
import { pantryTestIDs } from '../testIDs';

const ThemedSlider = withUnistyles(Slider, theme => ({
  minimumTrackColor: theme.colors.primary,
  maximumTrackColor: theme.colors.surfaceVariant,
}));

const marksEvery = (step: number): readonly number[] =>
  PACKAGE_LEVELS.map((_, level) => level).filter(level => level % step === 0);

/** Empty, ¼, ½, ¾ and Full, evenly along the track. */
const MARKS = marksEvery(2);
/** Empty, ½ and Full, whose words need the room once text is enlarged. */
const ENLARGED_MARKS = marksEvery(4);

interface PackageLevelSliderProps {
  /** An index of `PACKAGE_LEVELS`. */
  level: number;
  onChange: (level: number) => void;
  /** The level in words, which the caller shows above it and a screen reader hears. */
  says: string;
  /** The packages beside it, all unopened. */
  others: number;
  /** The highest level it can be set to; Full unless given. */
  max?: number;
}

/** How full a package is: dragged, tapped along the track or on a mark. */
export const PackageLevelSlider: React.FC<PackageLevelSliderProps> = ({
  level,
  onChange,
  says,
  others,
  max = FULL_LEVEL,
}) => {
  const { t } = useTranslation('pantry');
  const marks = useTextEnlarged() ? ENLARGED_MARKS : MARKS;
  // The native slider can say again the value it was given.
  const set = (next: number) => {
    const held = Math.min(max, Math.max(EMPTY_LEVEL, Math.round(next)));
    if (held !== level) onChange(held);
  };
  const beside =
    others > 0 ? t('packageLevel.othersUnopened', { count: others }) : null;
  const markLabel = (mark: number) => {
    if (mark === EMPTY_LEVEL) return t('packageLevel.empty');
    if (mark === FULL_LEVEL) return t('packageLevel.full');
    return formatQuantityAsFraction(PACKAGE_LEVELS[mark] ?? 0);
  };

  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={t('packageLevel.label')}
      accessibilityValue={{ text: beside ? `${says}. ${beside}` : says }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={event =>
        set(level + (event.nativeEvent.actionName === 'increment' ? 1 : -1))
      }
      testID={pantryTestIDs.packageLevel}
    >
      {beside ? (
        <Text role="caption" tone="secondary">
          {beside}
        </Text>
      ) : null}
      {/* The native slider would read out a bare percentage. */}
      <View importantForAccessibility="no-hide-descendants">
        <ThemedSlider
          style={styles.slider}
          minimumValue={EMPTY_LEVEL}
          maximumValue={FULL_LEVEL}
          upperLimit={max}
          step={1}
          value={level}
          onValueChange={set}
        />
      </View>
      <View style={styles.marks}>
        {marks.map(mark => (
          <AppPressable
            key={mark}
            onPress={() => onChange(mark)}
            disabled={mark > max}
            style={[
              styles.mark,
              mark === EMPTY_LEVEL && styles.first,
              mark === FULL_LEVEL && styles.last,
            ]}
            testID={pantryTestIDs.packageLevelMark(mark)}
          >
            <Text
              role={mark === level ? 'label' : 'caption'}
              tone={mark > max ? 'tertiary' : 'secondary'}
            >
              {markLabel(mark)}
            </Text>
          </AppPressable>
        ))}
      </View>
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  slider: {
    height: theme.sizes.touchTarget.min,
  },
  // The words sit at the top of their targets, whose slack below takes no room.
  marks: {
    flexDirection: 'row',
    marginBottom:
      -(theme.sizes.touchTarget.min - theme.type.caption.lineHeight) / 2,
  },
  // An end mark is half as wide, so each stands under its place on the track.
  mark: {
    flex: 2,
    minHeight: theme.sizes.touchTarget.min,
    alignItems: 'center',
  },
  first: {
    flex: 1,
    alignItems: 'flex-start',
  },
  last: {
    flex: 1,
    alignItems: 'flex-end',
  },
}));
