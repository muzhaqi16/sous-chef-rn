import React from 'react';
import { CountBadge } from '#components/atoms/CountBadge';
import { StatusMark } from '#components/atoms/StatusMark';
import { View, type LayoutChangeEvent } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { ActionTarget } from '#components/molecules/ActionTarget';
import { Text, type TextTone } from '#components/atoms/Text';
import {
  HeaderActionIcon,
  type ActionVariant,
  type HeaderAction,
} from '#components/molecules/HeaderActionIcon';
import { sizes } from '#theme/foundations/sizes';
import type { Theme } from '#theme/themes';
import { useMeasuredRect } from '#hooks/ui/useMeasuredRect';
import { commonStyles } from '#styles/commonStyles';
import { kitTestIDs } from '#components/testIDs';

type MeasureHandler = NonNullable<HeaderAction['onMeasure']>;

/** A bar action named by its label — Save, Create, Clear. */
export interface HeaderTextAction {
  label: string;
  onPress: () => void;
  /** `primary` is the bar's confirm: bold, in the accent. */
  variant?: ActionVariant;
  /**
   * False: nothing new to confirm, so it reads in plain text and keeps its tap;
   * the accent then says there is something to save. Unset keeps the variant's.
   */
  hasChanges?: boolean;
  disabled?: boolean;
  /** Only when the label alone under-describes the action. */
  accessibilityLabel?: string;
  testID?: string;
  onMeasure?: MeasureHandler;
}

/** What every bar's action slot takes; a bar never takes a bare node. */
export type BarAction = HeaderAction | HeaderTextAction;

const TEXT_TONE: Record<ActionVariant, TextTone> = {
  default: 'primary',
  primary: 'accent',
  secondary: 'secondary',
  success: 'success',
  error: 'danger',
  warning: 'warning',
};

type Placement = 'bar' | 'gutter';

interface BarActionsProps {
  actions?: readonly BarAction[];
  /** Status before the actions — the offline pill. */
  leading?: React.ReactNode;
  /**
   * `bar`: the bar pads by `commonStyles.barInset`, so each action is a whole
   * touch target. `gutter`: the bar sits on a content gutter, so its whole
   * targets are pulled out by their slack (see `gutterTargetGeometry`). Either
   * way the outermost glyph lands on the page gutter.
   */
  placement?: Placement;
  /** Each icon on its own chip, for a bar over a photo with no glass. */
  chips?: boolean;
  onLayout?: (event: LayoutChangeEvent) => void;
}

const MeasuredAction: React.FC<{
  onMeasure: MeasureHandler;
  children: React.ReactNode;
}> = ({ onMeasure, children }) => {
  const { ref, measure } = useMeasuredRect(onMeasure);
  return (
    <View ref={ref} collapsable={false} onLayout={measure}>
      {children}
    </View>
  );
};

const BarActionButton: React.FC<{
  action: BarAction;
  placement: Placement;
  chips: boolean;
}> = ({ action, placement, chips }) => {
  const isText = 'label' in action;

  const content = isText ? (
    <Text
      role={action.variant === 'primary' ? 'bodyStrong' : 'body'}
      tone={
        action.disabled
          ? 'tertiary'
          : action.hasChanges === false
          ? 'primary'
          : TEXT_TONE[action.variant ?? 'default']
      }
      numberOfLines={1}
    >
      {action.label}
    </Text>
  ) : (
    <View style={chips ? commonStyles.photoChip : undefined}>
      <HeaderActionIcon action={action} />
      <CountBadge count={action.badge} />
      <StatusMark icon={action.mark} />
    </View>
  );

  const button = (
    <ActionTarget
      inBar
      style={styles.target(placement, isText)}
      onPress={action.onPress}
      menu={isText ? undefined : action.menu}
      disabled={!!action.disabled || (!isText && !!action.loading)}
      disabledReason={isText ? undefined : action.disabledReason}
      testID={action.testID}
      accessibilityLabel={action.accessibilityLabel}
    >
      {content}
    </ActionTarget>
  );

  return action.onMeasure ? (
    <MeasuredAction onMeasure={action.onMeasure}>{button}</MeasuredAction>
  ) : (
    button
  );
};

export const BarActions: React.FC<BarActionsProps> = ({
  actions = [],
  leading,
  placement = 'bar',
  chips = false,
  onLayout,
}) => {
  // An empty group pulled out would hand its pull to the title beside it.
  const pulled = placement === 'gutter' && (actions.length > 0 || !!leading);
  return (
    <View
      style={styles.group(pulled)}
      onLayout={onLayout}
      testID={kitTestIDs.barActions}
    >
      {leading}
      {actions.map((action, index) => (
        <BarActionButton
          key={index}
          action={action}
          placement={placement}
          chips={chips}
        />
      ))}
    </View>
  );
};

// What a 24pt glyph centred in its 44pt target leaves on each side, for a
// bar that reserves it in its own inset.
const GLYPH_SLACK = (sizes.touchTarget.md - sizes.icon.md) / 2;

/**
 * A gutter bar's target is a whole box at the platform floor, and the group is
 * pulled out by the glyph's slack in it, so the outermost glyph lands on the
 * gutter. Read from the theme: the glyph grows with density, the floor does not.
 */
export const gutterTargetGeometry = (theme: Theme) => {
  const box = theme.sizes.touchTarget.min;
  return { box, pull: (box - theme.sizes.icon.md) / 2 };
};

const styles = StyleSheet.create(theme => {
  const { box, pull } = gutterTargetGeometry(theme);
  const barPull =
    (theme.sizes.touchTarget.md - theme.sizes.touchTarget.min) / 2;
  return {
    group: (pulled: boolean) => ({
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.sm,
      ...(pulled && {
        marginHorizontal: -pull,
        marginVertical: -pull,
      }),
    }),
    target: (placement: Placement, isText: boolean) =>
      placement === 'bar'
        ? {
            // The bar's inset reserves the 44 pt box; a floor past it is
            // pulled, so the glyphs stay where the inset puts them.
            minWidth: theme.sizes.touchTarget.min,
            minHeight: theme.sizes.touchTarget.min,
            marginVertical: barPull,
            ...(isText
              ? { paddingHorizontal: GLYPH_SLACK }
              : { marginHorizontal: barPull }),
            justifyContent: 'center',
            alignItems: 'center',
          }
        : {
            minWidth: box,
            minHeight: box,
            ...(isText && { paddingHorizontal: pull }),
            justifyContent: 'center',
            alignItems: 'center',
          },
  };
});
