import React, { useState } from 'react';
import {
  Platform,
  type AccessibilityProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { withUnistyles } from 'react-native-unistyles';
import {
  MenuView,
  type MenuAction,
  type MenuComponentProps,
} from '@react-native-menu/menu';
import type { IconName } from '#components/atoms/Icon';
import { toastService } from '#services/toastService';
import { useBackdropClaim } from '#components/providers/OverlayBackdropProvider';

/** One choice in an `ActionMenu`. */
export interface MenuItem {
  label: string;
  onPress: () => void;
  icon?: IconName;
  destructive?: boolean;
  disabled?: boolean;
  /** Why it can't run. A tap says it: Android's menu has no room beside a choice. */
  disabledReason?: string;
  testID?: string;
}

/** The SF Symbol iOS draws beside a choice, for the icons actions carry. */
const SF_SYMBOL: Partial<Record<IconName, string>> = {
  add: 'plus',
  'add-circle-outline': 'plus.circle',
  'archive-outline': 'archivebox',
  'barcode-outline': 'barcode',
  'basket-outline': 'basket',
  'bookmark-outline': 'bookmark',
  calendar: 'calendar',
  'calendar-outline': 'calendar',
  'camera-outline': 'camera',
  cart: 'cart.fill',
  'cart-outline': 'cart',
  'copy-outline': 'doc.on.doc',
  'create-outline': 'pencil',
  'document-text-outline': 'doc.text',
  'eye-off-outline': 'eye.slash',
  'eye-outline': 'eye',
  'flag-outline': 'flag',
  heart: 'heart.fill',
  'heart-outline': 'heart',
  'help-circle-outline': 'questionmark.circle',
  'image-outline': 'photo',
  'images-outline': 'photo.on.rectangle',
  'information-circle-outline': 'info.circle',
  'link-outline': 'link',
  'list-outline': 'list.bullet',
  'log-out-outline': 'rectangle.portrait.and.arrow.right',
  'mail-outline': 'envelope',
  'notifications-off-outline': 'bell.slash',
  'notifications-outline': 'bell',
  'options-outline': 'slider.horizontal.3',
  'people-outline': 'person.2',
  pin: 'pin.fill',
  'pin-outline': 'pin',
  'pricetag-outline': 'tag',
  'qr-code-outline': 'qrcode',
  'receipt-outline': 'receipt',
  refresh: 'arrow.clockwise',
  'refresh-outline': 'arrow.clockwise',
  'remove-circle-outline': 'minus.circle',
  'restaurant-outline': 'fork.knife',
  'scale-outline': 'scalemass',
  'scan-outline': 'viewfinder',
  search: 'magnifyingglass',
  'search-outline': 'magnifyingglass',
  settings: 'gearshape',
  'settings-outline': 'gearshape',
  'share-outline': 'square.and.arrow.up',
  'storefront-outline': 'storefront',
  'swap-horizontal-outline': 'arrow.left.arrow.right',
  'swap-vertical-outline': 'arrow.up.arrow.down',
  'time-outline': 'clock',
  'trash-outline': 'trash',
};

// `MenuView` hands every other prop to its native view, whose spec extends
// `ViewProps`; only its own type leaves accessibility out.
const AccessibleMenuView: React.ComponentType<
  MenuComponentProps & AccessibilityProps
> = MenuView;

// The menu follows the app's theme, which can differ from the system's.
const ThemedMenuView = withUnistyles(AccessibleMenuView, (_theme, rt) => ({
  themeVariant: rt.themeName,
}));

const idOf = (item: MenuItem, index: number) => item.testID ?? String(index);

interface ActionMenuProps {
  items: readonly MenuItem[];
  /**
   * The trigger's look. The menu's own view takes its tap and is what a screen
   * reader reads, so the trigger is neither pressable nor accessible itself.
   */
  children: React.ReactNode;
  /** What a screen reader says for the trigger, read as a button. */
  accessibilityLabel?: string;
  /** The menu's own view takes the tap, so it is the touch target. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** The platform's own menu, opened by a tap on its trigger. */
export const ActionMenu: React.FC<ActionMenuProps> = ({
  items,
  children,
  accessibilityLabel,
  style,
  testID,
}) => {
  const [open, setOpen] = useState(false);
  // The library hands the tap that closes the menu to the view beneath it too
  // (react-native-menu#853; a system menu swallows it), so an unseen backdrop
  // takes that tap while the menu shows.
  useBackdropClaim(open, { opacity: 0, onPress: () => setOpen(false) });
  const symbols = items.map(item =>
    item.icon ? SF_SYMBOL[item.icon] : undefined,
  );
  // A symbol on every choice or on none: a menu with a few reads as ragged.
  const withSymbols =
    Platform.OS === 'ios' && symbols.every(symbol => symbol !== undefined);
  const actions: MenuAction[] = items.map((item, index) => ({
    id: idOf(item, index),
    title: item.label,
    ...(withSymbols && { image: symbols[index] }),
    attributes: {
      destructive: !!item.destructive,
      disabled: !!item.disabled,
    },
  }));

  return (
    <ThemedMenuView
      actions={actions}
      accessible
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={style}
      testID={testID}
      onOpenMenu={() => setOpen(true)}
      onCloseMenu={() => setOpen(false)}
      onPressAction={({ nativeEvent }) => {
        const chosen = items.find(
          (item, index) => idOf(item, index) === nativeEvent.event,
        );
        if (chosen?.disabledReason) toastService.info(chosen.disabledReason);
        else chosen?.onPress();
      }}
    >
      {children}
    </ThemedMenuView>
  );
};
