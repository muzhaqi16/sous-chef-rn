import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Text } from '#components/atoms/Text';
import { Sheet } from '#components/templates/Sheet';
import type { HouseholdAlert } from '#domain/dietary';
import { HouseholdAlertCaveat } from './HouseholdAlertCaveat';
import { HouseholdAlertList } from './HouseholdAlertList';

interface HouseholdAlertsSheetProps {
  visible: boolean;
  /** The food it is about. */
  name: string;
  alerts: readonly HouseholdAlert[];
  /** The answer is from earlier: offline, it may be out of date. */
  isStale: boolean;
  onDismiss: () => void;
  /** Said above the alerts, where the screen has something to add. */
  lead?: string;
  /** What the screen offers about it, under the alerts: a swap, an add. */
  children?: React.ReactNode;
  testID?: string;
}

/**
 * The one pop-up that says what in a food the household avoids, and whom each
 * concerns. `HouseholdAlerts` opens it from its mark, and a tile that is itself
 * the press opens it directly. It stacks over a sheet it is opened from.
 */
export const HouseholdAlertsSheet: React.FC<HouseholdAlertsSheetProps> = ({
  visible,
  name,
  alerts,
  isStale,
  onDismiss,
  lead,
  children,
  testID,
}) => (
  <Sheet
    visible={visible}
    onDismiss={onDismiss}
    title={name}
    modalOptions={{ stackBehavior: 'push' }}
  >
    <View style={styles.body} testID={testID}>
      {lead ? (
        <Text role="body" tone="secondary">
          {lead}
        </Text>
      ) : null}
      <HouseholdAlertList alerts={alerts} />
      <HouseholdAlertCaveat isStale={isStale} />
      {children}
    </View>
  </Sheet>
);

const styles = StyleSheet.create(theme => ({
  body: {
    gap: theme.layout.stackGap,
  },
}));
