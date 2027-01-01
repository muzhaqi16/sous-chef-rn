import React, { createContext, useContext, type ReactNode } from 'react';
import type { SwipeableRef } from '#components/organisms/SwipeableItem/types';
import { createActionsContext } from '#hooks/utils/createActionsContext';
import { createValueContext } from '#hooks/utils/createValueContext';
import { useSwipeableCoordinator } from '#hooks/ui/useSwipeableCoordinator';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import type { ReadingSystem } from '#domain/measure';
import type { StackToRestock } from '#features/pantry/hooks/useAddPantryItemToShoppingList';

export interface PantryItemActions {
  onItemPress: (id: string) => void;
  onItemEdit?: (id: string) => void;
  onItemDelete?: (id: string) => void;
  onItemConsume?: (id: string) => void;
  onItemWaste?: (id: string) => void;
  onItemRestock?: (id: string) => void;
  /** Offered on a row with none left. */
  onItemFixCount?: (id: string) => void;
  onItemFreeze?: (id: string) => void;
  onItemStillGood?: (id: string) => void;
  /** Draws a cart on every row, which adds it to a shopping list. */
  onItemAddToList?: (stack: StackToRestock) => void;
}

export interface SwipeableCoordination {
  onSwipeableWillOpen: (ref: SwipeableRef) => void;
}

interface PantryActionsContextValue {
  actions: PantryItemActions;
  swipeable: SwipeableCoordination;
}

const actionsContext = createActionsContext<PantryItemActions>(
  'PantryActionsProvider',
);

// Ref-backed and stable for the provider's lifetime, so it rides in its own
// context: merging it into the actions value would mean rebuilding that value
// to change either half.
const SwipeableContext = createContext<SwipeableCoordination | null>(null);

interface PantryListValues {
  /** The unit system the rows read amounts in. */
  readingSystem: ReadingSystem;
  /** Why no row's cart can run. */
  cartRefusal?: string;
}

// Read once for the list, not once per row: each row would otherwise watch the
// settings query on its own.
const listValuesContext =
  createValueContext<PantryListValues>('PantryListValues');

export const PantryActionsProvider: React.FC<{
  children: ReactNode;
  actions: PantryItemActions;
  cartRefusal?: string;
}> = ({ children, actions, cartRefusal }) => {
  const { handleSwipeableWillOpen } = useSwipeableCoordinator();
  const readingSystem = useReadingSystem();

  return (
    <actionsContext.Provider actions={actions}>
      <SwipeableContext.Provider
        value={{ onSwipeableWillOpen: handleSwipeableWillOpen }}
      >
        <listValuesContext.Provider value={{ readingSystem, cartRefusal }}>
          {children}
        </listValuesContext.Provider>
      </SwipeableContext.Provider>
    </actionsContext.Provider>
  );
};

/** What the list reads for its rows. Throws outside the provider. */
export const usePantryListValues = listValuesContext.useValue;

/** Throws outside a `PantryActionsProvider`. */
export const usePantryActions = (): PantryActionsContextValue => {
  const actions = actionsContext.useActions();
  const swipeable = useContext(SwipeableContext);
  if (!swipeable) {
    throw new Error('PantryActionsProvider is missing its provider');
  }
  return { actions, swipeable };
};
