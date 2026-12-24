import { useTranslation } from '#i18n';
import type { MenuItem } from '#components/molecules/ActionMenu';
import type { HeaderAction } from '#components/molecules/HeaderActionIcon';
import type { BarAction } from '#components/molecules/BarActions';
import { kitTestIDs } from '#components/testIDs';

/** The most trailing slots a bar gives its actions, "more" included. */
const MAX_SLOTS = 3;

/** An action a tap runs, which a menu can offer as a choice. */
type PressAction = Extract<HeaderAction, { onPress: () => void }>;

/**
 * What a menu row can run: never a text action (no icon for the row), a
 * measured one (a spotlight's anchor stays in the bar) nor one opening its own menu.
 */
const menuActionOf = (action: BarAction): PressAction | null =>
  'label' in action || action.onMeasure || action.menu ? null : action;

/**
 * Past `MAX_SLOTS`, a bar keeps its leading actions and puts the rest behind
 * "more", so a crowded bar never squeezes its title. Text actions and measured
 * ones (a spotlight's anchor) always stay; callers lead with the most used.
 */
export function splitBarActions<A extends BarAction>(
  actions: readonly A[],
): { shown: A[]; overflow: PressAction[] } {
  if (actions.length <= MAX_SLOTS) return { shown: [...actions], overflow: [] };

  let room =
    MAX_SLOTS - 1 - actions.filter(action => !menuActionOf(action)).length;
  const shown: A[] = [];
  const overflow: PressAction[] = [];
  for (const action of actions) {
    const menuAction = menuActionOf(action);
    if (menuAction && room <= 0) {
      overflow.push(menuAction);
    } else {
      shown.push(action);
      if (menuAction) room -= 1;
    }
  }
  return { shown, overflow };
}

const menuItemOf = (action: PressAction): MenuItem => ({
  label: action.accessibilityLabel,
  icon: action.icon,
  onPress: action.onPress,
  destructive: action.variant === 'error',
  disabled: !!action.disabled || !!action.loading,
  disabledReason: action.disabledReason,
  testID: action.testID,
});

/** What a bar renders: its actions, with "more" last when some did not fit. */
export function useHeaderOverflow<A extends BarAction>(
  actions: readonly A[],
): (A | HeaderAction)[] {
  const { t } = useTranslation('common');
  const { shown, overflow } = splitBarActions(actions);
  if (overflow.length === 0) return shown;
  const more: HeaderAction = {
    icon: 'ellipsis-vertical',
    menu: overflow.map(menuItemOf),
    accessibilityLabel: t('labels.moreOptions'),
    testID: kitTestIDs.headerMoreButton,
  };
  return [...shown, more];
}
