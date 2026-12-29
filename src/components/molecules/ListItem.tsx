import React from 'react';
import { useRowsOnCardFill } from '#components/atoms/RowCard';
import { useTranslation } from '#i18n';
import {
  View,
  type AccessibilityActionEvent,
  type AccessibilityActionInfo,
} from 'react-native';
import { RowFrame, type SwipeRowPress } from '#components/molecules/RowFrame';
import { Icon } from '#components/atoms/Icon';
import { StyleSheet } from 'react-native-unistyles';
import { Badge, BadgeStack, type BadgeContent } from '#components/atoms/Badge';
import type { RowThemeColors } from '#components/atoms/rowTheme';
import { Text } from '#components/atoms/Text';
import { commonStyles } from '#styles/commonStyles';
import { rowType } from '#theme/foundations/type';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';
import { useTextEnlarged } from '#hooks/ui/useTextEnlarged';

export interface ListItemProps {
  children?: React.ReactNode;
  /** A pressable row's spoken label; title, subtitle, note and badge when absent. */
  accessibilityLabel?: string;
  /**
   * Replaces the pressable row's "Tap to view details" for a row whose tap does
   * something else; empty when its label already says what the tap does.
   */
  accessibilityHint?: string;
  title?: string;
  /** Max lines for the title before truncating. Defaults to 2. */
  titleNumberOfLines?: number;
  subtitle?: string | React.ReactNode;
  /** Max lines for a text subtitle before truncating. Defaults to 1. */
  subtitleNumberOfLines?: number;
  /** What matters least on the row: a smaller, quieter line under the subtitle. */
  note?: string;
  onPress?: () => void;
  /** A pressable row's second action, such as a folder's manage menu. */
  onLongPress?: () => void;
  /** A row picked in a list of choices: tinted, and reported as selected. */
  selected?: boolean;
  /** Drawn on the brand tint with nothing spoken for it, as an unread row is. */
  tinted?: boolean;
  leftIcon?: React.ComponentProps<typeof Icon>['name'];
  badge?: BadgeContent;
  /** Shown after the text, inside the row's press: nothing that presses. */
  rightElement?: React.ReactNode;
  leftElement?: React.ReactNode; // Optional left element for image or icon
  /** A control before the row's text, such as a checkbox; its own element. */
  checkboxElement?: React.ReactNode;
  /** Controls after the row's text, each its own element beside the press. */
  trailingActions?: React.ReactNode;
  /** A pressable row's secondary actions, offered to a screen reader. */
  accessibilityActions?: AccessibilityActionInfo[];
  onAccessibilityAction?: (event: AccessibilityActionEvent) => void;
  /** From `SwipeableItem`, whose button is the row's press. */
  swipe?: SwipeRowPress;
  isPurchased?: boolean; // For strikethrough styling
  /** Colours that replace the row's own; null keeps the theme's. */
  themeColors?: RowThemeColors | null;
}

const ListItemComponent: React.FC<ListItemProps> = ({
  children,
  accessibilityLabel,
  accessibilityHint,
  title,
  titleNumberOfLines = 2,
  subtitle,
  subtitleNumberOfLines = 1,
  note,
  onPress,
  onLongPress,
  selected,
  tinted = false,
  leftIcon,
  badge,
  rightElement,
  leftElement,
  checkboxElement,
  trailingActions,
  accessibilityActions,
  onAccessibilityAction,
  swipe,
  isPurchased = false,
  themeColors,
}) => {
  const { t } = useTranslation('common');
  // On a card that lights up, the card's fill shows through the row.
  const onCardFill = useRowsOnCardFill();
  const surface = [commonStyles.rowSurface, onCardFill && styles.onCardFill];

  if (children) {
    return (
      <View style={surface}>
        <View style={commonStyles.rowContent}>{children}</View>
      </View>
    );
  }

  const content = (
    <>
      {leftElement}
      {!!leftIcon && (
        <Icon
          name={leftIcon}
          size="md"
          color={themeColors?.textSecondary}
          tone="textSecondary"
        />
      )}
      <View style={styles.content}>
        <ListItemTitle
          purchased={isPurchased}
          numberOfLines={titleNumberOfLines}
        >
          {title}
        </ListItemTitle>
        {!!subtitle &&
          (typeof subtitle === 'string' ? (
            <ListItemSubtitle
              purchased={isPurchased}
              numberOfLines={subtitleNumberOfLines}
            >
              {subtitle}
            </ListItemSubtitle>
          ) : (
            <View style={styles.subtitleContainer}>{subtitle}</View>
          ))}
        {note ? <ListItemNote>{note}</ListItemNote> : null}
      </View>
      {!!badge &&
        (badge.lines ? (
          <BadgeStack label={badge.text} lines={badge.lines} />
        ) : (
          <Badge variant={badge.variant}>{badge.text}</Badge>
        ))}
      {rightElement}
    </>
  );

  const subtitleText = typeof subtitle === 'string' ? subtitle : '';
  const press = onPress
    ? {
        onPress,
        onLongPress,
        accessibilityLabel:
          accessibilityLabel ??
          accessibilityLabelOf(title, subtitleText, note, badge?.text),
        accessibilityHint: accessibilityHint ?? t('labels.tapToViewDetails'),
        accessibilityState: {
          disabled: isPurchased,
          ...(selected === undefined ? {} : { selected }),
        },
        accessibilityActions,
        onAccessibilityAction,
      }
    : undefined;

  return (
    <RowFrame
      leading={checkboxElement}
      trailing={trailingActions}
      swipe={swipe}
      press={press}
      // A named row with nothing to press still reads as one element.
      accessibilityLabel={accessibilityLabel}
      surfaceStyle={[
        onCardFill && styles.onCardFill,
        (selected === true || tinted) && styles.tintedSurface,
      ]}
    >
      {content}
    </RowFrame>
  );
};

// `useVariants` returns a new object per call, which the compiler cannot
// memoize over: in their own components, unchanged text is skipped when the row
// renders again.
const ListItemTitle: React.FC<{
  purchased: boolean;
  numberOfLines: number;
  children: React.ReactNode;
}> = ({ purchased, numberOfLines, children }) => {
  const variantStyles = styles.useVariants({ purchased });
  // Enlarged text grows the row by a line rather than cutting the title.
  const enlarged = useTextEnlarged();
  return (
    <Text
      role={rowType.title}
      style={variantStyles.title}
      numberOfLines={enlarged ? numberOfLines + 1 : numberOfLines}
      ellipsizeMode="tail"
    >
      {children}
    </Text>
  );
};

const ListItemSubtitle: React.FC<{
  purchased: boolean;
  numberOfLines: number;
  children: React.ReactNode;
}> = ({ purchased, numberOfLines, children }) => {
  const variantStyles2 = styles.useVariants({ purchased });
  const enlarged = useTextEnlarged();
  return (
    <Text
      role={rowType.subtitle}
      style={variantStyles2.subtitle}
      numberOfLines={enlarged ? numberOfLines + 1 : numberOfLines}
      ellipsizeMode="tail"
    >
      {children}
    </Text>
  );
};

const ListItemNote: React.FC<{ children: string }> = ({ children }) => {
  const enlarged = useTextEnlarged();
  return (
    <Text
      role={rowType.subtitle}
      size="2xs"
      tone="tertiary"
      style={styles.note}
      numberOfLines={enlarged ? 2 : 1}
    >
      {children}
    </Text>
  );
};

export const ListItem = ListItemComponent;

const styles = StyleSheet.create(theme => ({
  onCardFill: {
    backgroundColor: 'transparent',
  },
  tintedSurface: {
    backgroundColor: theme.colors.primaryLight,
  },
  content: {
    flex: 1,
  },
  title: {
    color: theme.colors.textPrimary,
    variants: {
      // A colour, not opacity: a purchased row can still be unticked, so its
      // text holds AA (`textTertiary` is held on the page grounds).
      purchased: {
        true: {
          textDecorationLine: 'line-through',
          color: theme.colors.textTertiary,
        },
      },
    },
  },
  subtitle: {
    color: theme.colors.textSecondary,
    marginTop: theme.layout.rowTextGap,
    variants: {
      purchased: {
        true: {
          textDecorationLine: 'line-through',
          color: theme.colors.textTertiary,
        },
      },
    },
  },
  subtitleContainer: {
    marginTop: theme.layout.rowTextGap,
  },
  // Leading of its own: the subtitle's would leave it as tall as that line.
  note: {
    lineHeight: Math.round(theme.fonts.size['2xs'] * 1.25),
  },
}));
