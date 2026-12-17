import React, { type ReactNode } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import type { SettingRowProps } from './SettingRow';
import { SettingRow } from './SettingRow';
import { Text } from '#components/atoms/Text';
import { SettingsCard } from '#components/molecules/settingsCard';
import { kitTestIDs } from '#components/testIDs';

export interface SettingsSectionProps {
  /** Omitted for a lone row that needs no heading. */
  title?: string;
  /** Optional explanatory line under the title. */
  description?: string;
  /** Rendered as `SettingRow`s; mutually exclusive with `children`. */
  items?: SettingRowProps['item'][];
  /** Arbitrary section content, for rows that are not `SettingRow`s. */
  children?: ReactNode;
}

/** A titled group of settings rows, on one rounded card in the page gutter. */
export const SettingsSection: React.FC<SettingsSectionProps> = ({
  title,
  description,
  items,
  children,
}) => (
  <View>
    {!!title && (
      <View>
        <Text
          role="label"
          tone="secondary"
          accessibilityRole="header"
          style={styles.title}
        >
          {title}
        </Text>
        {description ? (
          <Text role="caption" tone="tertiary" style={styles.description}>
            {description}
          </Text>
        ) : null}
      </View>
    )}
    <View testID={kitTestIDs.settingsCard} style={styles.body}>
      <View testID={kitTestIDs.settingsCardRows} style={styles.rows}>
        <SettingsCard.Provider value>
          {children ??
            items?.map((item, idx) => (
              <SettingRow
                key={item.key}
                item={item}
                isFirst={idx === 0}
                isLast={idx === items.length - 1}
              />
            ))}
        </SettingsCard.Provider>
      </View>
    </View>
  </View>
);

const styles = StyleSheet.create(theme => ({
  // A heading sits 8 above its content, as `SectionHeaderRow`'s does.
  title: {
    textTransform: 'uppercase',
    marginBottom: theme.spacing.sm,
  },
  description: {
    marginTop: theme.spacing.xs,
  },
  body: {
    backgroundColor: theme.colors.surfaceVariant,
    borderRadius: theme.radii.lg,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  // Each row rules its own bottom; the card clips the last one, so no rule
  // runs along its edge whichever row comes last.
  rows: {
    marginBottom: -theme.borderWidth.hairline,
  },
}));
