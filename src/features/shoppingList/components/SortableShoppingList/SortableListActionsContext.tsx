import React, {
  createContext,
  useContext,
  useState,
  type ReactNode,
} from 'react';
import { createActionsContext } from '#hooks/utils/createActionsContext';
import type { SwipeableRef } from '#components/organisms/SwipeableItem/types';

export interface SortableListActions {
  onItemPress?: (id: string) => void;
  /** `{ withDetails: true }` (long-press) opens the purchase-amount sheet to
   * record actual qty/price instead of toggling with defaults. */
  onTogglePurchase?: (id: string, opts?: { withDetails?: boolean }) => void;
  onMoveToPantry?: (id: string) => void;
  onQuantityPress?: (id: string) => void;
  onSwipeableWillOpen?: (ref: SwipeableRef) => void;
  onSwipeableClose?: () => void;
  /** Runs a row's `removesRow` action at the tap, and slides the row out. */
  onRemoveRow?: (id: string, commit: () => void) => void;
}

export interface SortableListPermissions {
  // Required: the answer arrives whole from `ShoppingListPermissionsProvider`,
  // so an absent one is not a state this has to have an opinion about.
  canEditItems: boolean;
  canMarkPurchased: boolean;
  canPutAway: boolean;
  /** Why the list is restored before a row is ticked, or its amount changed. */
  tickRefusal?: string;
  amountRefusal?: string;
  disabled?: boolean;
}

/**
 * Permissions only — the actions half is `createActionsContext`. These stay
 * separate because they are a VALUE consumers read while rendering, value-
 * compared so an identical rebuilt object does not re-render every row.
 */
interface SortableListPermissionsValue {
  permissions: SortableListPermissions;
}

const PermissionsContext = createContext<SortableListPermissionsValue | null>(
  null,
);
PermissionsContext.displayName = 'SortableListPermissionsProvider';

const actionsContext = createActionsContext<SortableListActions>(
  'SortableListActionsProvider',
);

interface SortableListActionsProviderProps {
  actions: SortableListActions;
  permissions: SortableListPermissions;
  children: ReactNode;
}

export const SortableListActionsProvider: React.FC<
  SortableListActionsProviderProps
> = ({ actions, permissions, children }) => {
  // Value-compared: a parent re-render (an Apollo cache write, say) builds a new
  // permissions object with identical booleans, and without this every row
  // re-renders for it.
  const [stablePermissions, setStablePermissions] = useState(permissions);
  if (
    stablePermissions.canEditItems !== permissions.canEditItems ||
    stablePermissions.canMarkPurchased !== permissions.canMarkPurchased ||
    stablePermissions.canPutAway !== permissions.canPutAway ||
    stablePermissions.tickRefusal !== permissions.tickRefusal ||
    stablePermissions.amountRefusal !== permissions.amountRefusal ||
    stablePermissions.disabled !== permissions.disabled
  ) {
    setStablePermissions(permissions);
  }

  const permissionsValue: SortableListPermissionsValue = {
    permissions: stablePermissions,
  };

  return (
    <actionsContext.Provider actions={actions}>
      <PermissionsContext.Provider value={permissionsValue}>
        {children}
      </PermissionsContext.Provider>
    </actionsContext.Provider>
  );
};

/**
 * Hand back only the handlers the permissions allow. A row renders a control
 * when it has a handler for it, so withholding here gates every control at
 * once — including one added later, which a per-control test would miss.
 */
function permittedActions(
  actions: SortableListActions,
  permissions: SortableListPermissions,
): SortableListActions {
  return {
    ...actions,
    onTogglePurchase: permissions.canMarkPurchased
      ? actions.onTogglePurchase
      : undefined,
    onQuantityPress: permissions.canEditItems
      ? actions.onQuantityPress
      : undefined,
    onMoveToPantry: permissions.canPutAway ? actions.onMoveToPantry : undefined,
  };
}

/** Throws outside the provider: a missing one would silently drop row actions. */
export const useSortableListActions = () => {
  const permissionsValue = useContext(PermissionsContext);
  if (!permissionsValue) {
    throw new Error(
      'useSortableListActions must be used within SortableListActionsProvider',
    );
  }
  return {
    actions: permittedActions(
      actionsContext.useActions(),
      permissionsValue.permissions,
    ),
    ...permissionsValue,
  };
};
