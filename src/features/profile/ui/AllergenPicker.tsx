import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import type { Intolerance } from '#domain/diet';
import { INTOLERANCE_OPTIONS_MAJOR_FIRST } from '#domain/dietary';
import type { RestrictionSeverity } from '#entities/account/domain/dietaryRestriction';
import { Reveal } from '#components/atoms/Reveal';
import { Chip } from '#components/molecules/Chip';
import type { AvoidedAllergen } from '#features/profile/domain/dietaryAnswers';
import { AvoidReason } from './AvoidReason';

interface AllergenPickerProps<Severity extends RestrictionSeverity> {
  picked: readonly AvoidedAllergen<Severity>[];
  onChange: (picked: AvoidedAllergen<Severity>[]) => void;
  /** The reasons each may have, in the order offered. */
  severities: readonly Severity[];
  /** The reason one starts with as it is picked. */
  startsAs: Severity;
  /** The allergens offered; left out, every one. */
  offered?: readonly Intolerance[];
}

/** Allergens as chips, the nine major US ones first, and why each picked is avoided. */
export const AllergenPicker = <Severity extends RestrictionSeverity>({
  picked,
  onChange,
  severities,
  startsAs,
  offered,
}: AllergenPickerProps<Severity>) => {
  const { t } = useTranslation('profile');
  const options = offered
    ? INTOLERANCE_OPTIONS_MAJOR_FIRST.filter(({ value }) =>
        offered.includes(value),
      )
    : INTOLERANCE_OPTIONS_MAJOR_FIRST;

  const toggle = (value: Intolerance) =>
    onChange(
      picked.some(allergen => allergen.value === value)
        ? picked.filter(allergen => allergen.value !== value)
        : [...picked, { value, severity: startsAs }],
    );

  return (
    <View style={styles.picker}>
      <View style={styles.chips}>
        {options.map(({ value, labelKey }) => (
          <Chip
            key={value}
            label={t(labelKey)}
            selected={picked.some(allergen => allergen.value === value)}
            onPress={() => toggle(value)}
          />
        ))}
      </View>
      {/* Each opens as its allergen is picked, so what follows slides rather
          than jumps; a closed one takes no space, so the spacing sits inside
          each. */}
      <View>
        {options.map(({ value, labelKey }) => {
          const allergen = picked.find(one => one.value === value);
          return (
            <Reveal key={value} open={!!allergen}>
              {allergen ? (
                <View style={styles.reason}>
                  <AvoidReason
                    name={t(labelKey)}
                    id={value}
                    severity={allergen.severity}
                    severities={severities}
                    onChange={severity =>
                      onChange(
                        picked.map(one =>
                          one.value === value ? { ...one, severity } : one,
                        ),
                      )
                    }
                  />
                </View>
              ) : null}
            </Reveal>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  picker: {
    gap: theme.spacing.sm,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },
  // The control carries no margin, so its reveal holds the space on both sides.
  reason: {
    paddingVertical: theme.spacing.sm,
  },
}));
