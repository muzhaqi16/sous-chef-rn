import React from 'react';
import { Platform, View } from 'react-native';
import Slider, { type ThumbProps } from '@callstack/slider';
import { StyleSheet, withUnistyles } from 'react-native-unistyles';
import { useTranslation, type TranslationKey } from '#i18n';
import { AppPressable } from '#components/atoms/AppPressable';
import { Text } from '#components/atoms/Text';
import {
  EMPTY_LEVEL,
  FULL_LEVEL,
  PART_LEVELS,
  type PartOf,
} from '#domain/partLevels';
import { kitTestIDs } from '#components/testIDs';
import { useTextEnlarged } from '#hooks/ui/useTextEnlarged';
import { formatQuantityAsFraction } from '#utils/formatQuantity';

const ThemedSlider = withUnistyles(Slider, theme => ({
  minimumTrackColor: theme.colors.primary,
  maximumTrackColor: theme.colors.surfaceVariant,
}));

const Handle = ({ disabled = false }: ThumbProps) => {
  const variantStyles = styles.useVariants({ disabled });
  return <View style={variantStyles.handle} />;
};

// Android's own handle takes Material's purple and no other colour.
// (@callstack/slider 6.0.0)
const HANDLE = Platform.OS === 'android' ? Handle : undefined;

const marksEvery = (step: number): readonly number[] =>
  PART_LEVELS.map((_, level) => level).filter(level => level % step === 0);

/** None, ¼, ½, ¾ and all, evenly along the track. */
const MARKS = marksEvery(2);
/** None, ½ and all, whose words need the room once text is enlarged. */
const ENLARGED_MARKS = marksEvery(4);

type EndWords = Record<'empty' | 'full', TranslationKey>;

/** What the ends of the track are called; one of something reads 0 to 1. */
const END_WORDS: Record<PartOf, EndWords | null> = {
  package: { empty: 'partSlider.empty', full: 'partSlider.full' },
  all: { empty: 'partSlider.none', full: 'partSlider.all' },
  one: null,
};

export interface PartSliderProps {
  /** What the slider is of, as a screen reader names it: "How much is left". */
  label: string;
  /** The label is drawn too, where the amount alone leaves it unclear. */
  isLabelShown?: boolean;
  /** An index of `PART_LEVELS`. */
  level: number;
  onChange: (level: number) => void;
  /** What the level comes to, as a screen reader says it; its mark, if left out. */
  says?: string | null | undefined;
  /** A package reads Empty to Full, one of anything else 0 to 1, all there is None to All. */
  of?: PartOf;
  /** The highest level the amount can leave it at. */
  max?: number;
  disabled?: boolean;
  testID?: string;
}

/** How much there is of one whole: dragged, tapped along the track or on a mark. */
export const PartSlider: React.FC<PartSliderProps> = ({
  label,
  isLabelShown = false,
  level,
  onChange,
  says,
  of = 'one',
  max = FULL_LEVEL,
  disabled = false,
  testID,
}) => {
  const { t } = useTranslation('common');
  const marks = useTextEnlarged() ? ENLARGED_MARKS : MARKS;
  // The native slider can say again the value it was given.
  const set = (next: number) => {
    if (disabled) return;
    const held = Math.min(max, Math.max(EMPTY_LEVEL, Math.round(next)));
    if (held !== level) onChange(held);
  };
  const markLabel = (mark: number) => {
    const ends = END_WORDS[of];
    if (ends && mark === EMPTY_LEVEL) return t(ends.empty);
    if (ends && mark === FULL_LEVEL) return t(ends.full);
    return formatQuantityAsFraction(PART_LEVELS[mark] ?? 0);
  };

  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: says ?? markLabel(level) }}
      accessibilityState={{ disabled }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={event =>
        set(level + (event.nativeEvent.actionName === 'increment' ? 1 : -1))
      }
      testID={testID}
    >
      {isLabelShown ? (
        <Text role="caption" tone="secondary">
          {label}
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
          disabled={disabled}
          thumb={HANDLE}
        />
      </View>
      <View style={styles.marks}>
        {marks.map(mark => {
          const isOut = disabled || mark > max;
          return (
            <AppPressable
              key={mark}
              onPress={() => onChange(mark)}
              disabled={isOut}
              style={[
                styles.mark,
                mark === EMPTY_LEVEL && styles.first,
                mark === FULL_LEVEL && styles.last,
              ]}
              testID={
                testID ? kitTestIDs.partSliderMark(testID, mark) : undefined
              }
            >
              <Text
                role={mark === level ? 'label' : 'caption'}
                tone={isOut ? 'tertiary' : 'secondary'}
              >
                {markLabel(mark)}
              </Text>
            </AppPressable>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  slider: {
    height: theme.sizes.touchTarget.min,
  },
  // The size of the handle it stands in for, which its place on the track assumes.
  handle: {
    width: 4,
    height: 44,
    borderRadius: theme.radii.full,
    variants: {
      disabled: {
        true: { backgroundColor: theme.colors.textTertiary },
        false: { backgroundColor: theme.colors.primary },
      },
    },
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
