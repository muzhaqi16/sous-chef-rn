import React from 'react';
import { View } from 'react-native';
import { useTranslation, type TranslationKey } from '#i18n';
import { AppPressable } from '#components/atoms/AppPressable';
import { SegmentedControl } from '#components/molecules/SegmentedControl';
import { StyleSheet } from 'react-native-unistyles';
import { BaseSwitch } from '#components/atoms/BaseSwitch';
import { useThemePreferences } from '#store/displaySettings';
import {
  ThemePreference,
  DensityPreference,
  FontScalePreference,
} from '#store/slices/preferenceTypes';
import {
  DENSITY_META,
  FONT_SCALE_META,
} from '#theme/foundations/appearanceConfig';
import { brand } from '#theme/foundations/brand';
import { Text } from '#components/atoms/Text';
import { SubScreen } from '#components/templates/SubScreen';
import { colors } from '#theme/foundations/colors';
import { profileTestIDs } from '#features/profile/testIDs';

const APP_COLORS: {
  labelKey: TranslationKey<'profile'>;
  value: string | null;
}[] = [
  { labelKey: 'labels.default', value: null },
  {
    labelKey: 'storageLocationForm.colorBlue',
    value: colors.accentSwatches.blue,
  },
  {
    labelKey: 'storageLocationForm.colorGreen',
    value: colors.accentSwatches.green,
  },
  {
    labelKey: 'storageLocationForm.colorPurple',
    value: colors.accentSwatches.purple,
  },
  {
    labelKey: 'storageLocationForm.colorRed',
    value: colors.accentSwatches.red,
  },
  {
    labelKey: 'storageLocationForm.colorPink',
    value: colors.accentSwatches.pink,
  },
];

// Option value lists derived from the enums so the pickers stay in sync —
// add/remove a member and the segmented control follows automatically (enum
// order). Labels are resolved at render via the META tables in `formatLabel`.
const DENSITY_OPTIONS = Object.values(DensityPreference);
const FONT_SCALE_OPTIONS = Object.values(FontScalePreference);

export default function AppearanceScreen() {
  const { t } = useTranslation('profile');
  const {
    theme,
    setTheme,
    primaryColorOverride,
    densityPreference,
    fontScalePreference,
    highContrast,
    setPrimaryColorOverride,
    setDensityPreference,
    setFontScalePreference,
    setHighContrast,
  } = useThemePreferences();
  // A saved colour outside this list (Teal) carries no readable content, so
  // `applyAppearance` skips it and the default brand shows.
  const selectedColor = APP_COLORS.some(c => c.value === primaryColorOverride)
    ? primaryColorOverride
    : null;

  return (
    <SubScreen
      title={t('labels.appearance')}
      testID={profileTestIDs.appearanceScreen}
    >
      {/* Theme */}
      <View style={styles.group}>
        <Text role="bodyStrong">{t('appearance.themeSection')}</Text>
        <SegmentedControl
          accessibilityLabel={t('appearance.themeSection')}
          options={[
            ThemePreference.LIGHT,
            ThemePreference.DARK,
            ThemePreference.SYSTEM,
          ]}
          value={theme}
          formatLabel={v =>
            v === ThemePreference.LIGHT
              ? t('appearance.themeLight')
              : v === ThemePreference.DARK
              ? t('appearance.themeDark')
              : t('labels.system')
          }
          onChange={setTheme}
          testID={profileTestIDs.appearanceTheme}
        />
      </View>

      {/* App Color */}
      <View style={styles.group}>
        <Text role="bodyStrong">{t('appearance.brandColor')}</Text>
        <View
          style={styles.colorRow}
          // Kept as a node: Fabric flattens a layout-only View, group role and all.
          collapsable={false}
          accessibilityRole="radiogroup"
          accessibilityLabel={t('appearance.brandColor')}
        >
          {APP_COLORS.map(c => (
            <AppPressable
              key={c.labelKey}
              haptic
              onPress={() => setPrimaryColorOverride(c.value)}
              accessibilityRole="radio"
              accessibilityState={{ checked: selectedColor === c.value }}
              accessibilityLabel={t(c.labelKey)}
              style={[
                styles.colorSwatch,
                { backgroundColor: c.value ?? brand[500] },
                selectedColor === c.value && styles.colorSwatchSelected,
              ]}
            />
          ))}
        </View>
      </View>

      {/* Density */}
      <View style={styles.group}>
        <Text role="bodyStrong">{t('appearance.density')}</Text>
        <SegmentedControl
          accessibilityLabel={t('appearance.density')}
          options={DENSITY_OPTIONS}
          value={densityPreference}
          formatLabel={v => t(DENSITY_META[v].labelKey)}
          onChange={setDensityPreference}
        />
      </View>

      {/* Text size */}
      <View style={styles.group}>
        <View style={styles.heading}>
          <Text role="bodyStrong">{t('appearance.fontScale')}</Text>
          <Text role="caption" tone="secondary">
            {t('appearance.fontScaleDesc')}
          </Text>
        </View>
        <SegmentedControl
          accessibilityLabel={t('appearance.fontScale')}
          options={FONT_SCALE_OPTIONS}
          value={fontScalePreference}
          formatLabel={v => t(FONT_SCALE_META[v].labelKey)}
          onChange={setFontScalePreference}
          testID={profileTestIDs.appearanceFontScale}
        />
      </View>

      {/* High Contrast */}
      <View style={styles.switchRow}>
        <View>
          <Text role="bodyStrong">{t('appearance.highContrast')}</Text>
          <Text
            role="caption"
            tone="secondary"
            style={styles.switchDescription}
          >
            {t('appearance.highContrastDesc')}
          </Text>
        </View>
        <BaseSwitch
          accessibilityLabel={t('appearance.highContrast')}
          value={highContrast}
          onValueChange={setHighContrast}
        />
      </View>
    </SubScreen>
  );
}

const styles = StyleSheet.create(theme => ({
  // A setting's name over its control, as a kit field spaces a label.
  group: {
    gap: theme.spacing.sm,
  },
  // A setting's name over the line that explains it.
  heading: {
    gap: theme.spacing.xs,
  },
  colorRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  colorSwatch: {
    width: theme.sizes.touchTarget.min,
    height: theme.sizes.touchTarget.min,
    borderRadius: theme.radii.full,
  },
  colorSwatchSelected: {
    borderWidth: theme.borderWidth.thick,
    borderColor: theme.colors.textPrimary,
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: theme.spacing.sm,
  },
  switchDescription: {
    marginTop: theme.spacing.xs,
    maxWidth: '80%',
  },
}));
