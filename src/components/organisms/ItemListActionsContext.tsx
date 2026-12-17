import React, { type ReactNode } from 'react';
import { createActionsContext } from '#hooks/utils/createActionsContext';
import { createValueContext } from '#hooks/utils/createValueContext';
import type { TargetRect } from '#components/organisms/SpotlightCoachMark/SpotlightCoachMark';
import type { SwipeableRef } from '#components/organisms/SwipeableItem/types';

export interface ItemListActions {
  onItemPress: (id: string) => void;
  onSwipeableWillOpen?: (ref: SwipeableRef) => void;
}

const actionsContext = createActionsContext<ItemListActions>(
  'ItemListActionsProvider',
);

// A row reads the prefix while rendering, so it is a value, not a command.
const testIDPrefixContext = createValueContext<string | undefined>(
  'ItemListTestIDPrefixProvider',
);

// Read while rendering too: a receiver that arrives later is measured then.
const firstRowMeasureContext = createValueContext<
  ((rect: TargetRect) => void) | undefined
>('ItemListFirstRowMeasureProvider');

interface ItemListActionsProviderProps {
  children: ReactNode;
  actions: ItemListActions;
  testIDPrefix: string | undefined;
  onFirstRowMeasure: ((rect: TargetRect) => void) | undefined;
}

export const ItemListActionsProvider: React.FC<
  ItemListActionsProviderProps
> = ({ children, actions, testIDPrefix, onFirstRowMeasure }) => (
  <actionsContext.Provider actions={actions}>
    <testIDPrefixContext.Provider value={testIDPrefix}>
      <firstRowMeasureContext.Provider value={onFirstRowMeasure}>
        {children}
      </firstRowMeasureContext.Provider>
    </testIDPrefixContext.Provider>
  </actionsContext.Provider>
);

export const useItemListActions = actionsContext.useActions;

export const useItemListTestIDPrefix = testIDPrefixContext.useValue;

export const useItemListFirstRowMeasure = firstRowMeasureContext.useValue;
