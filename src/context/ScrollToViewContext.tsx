import type { ViewInstance } from 'react-native';
import { createValueContext } from '#hooks/utils/createValueContext';

/** Scrolls the page to start at a view it holds. */
export type ScrollToView = (view: ViewInstance) => void;

const ScrollToViewContext = createValueContext<ScrollToView>('ScrollToView');

/** Set by `Screen` around a page that scrolls. */
export const ScrollToViewProvider = ScrollToViewContext.Provider;

/** Null outside a page that scrolls. */
export const useScrollToView = (): ScrollToView | null =>
  ScrollToViewContext.useOptionalValue();
