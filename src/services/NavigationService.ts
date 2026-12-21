import {
  createNavigationContainerRef,
  type NavigationAction,
} from '@react-navigation/native';
import { rootNavigate, type RootNavigateArgs } from '#navigation/rootNavigate';

/** Typed by the root navigator `RootNavigator.tsx` registers. */
export const navigationRef = createNavigationContainerRef();

class NavigationServiceClass {
  // The latest request made before the container was ready, all its actions
  // (single slot, last-wins). Cold-launch notification taps land here —
  // Notifee's buffered PRESS and the consumed iOS initial tap both fire before
  // onReady — and are dispatched by flushPendingNavigation() instead of being
  // dropped.
  private pendingActions: readonly NavigationAction[] = [];

  /** One request: its actions, dispatched in order. */
  dispatch(...actions: NavigationAction[]) {
    if (navigationRef.isReady()) {
      actions.forEach(action => navigationRef.dispatch(action));
    } else {
      this.pendingActions = actions;
    }
  }

  navigate(...args: RootNavigateArgs) {
    this.dispatch(rootNavigate(...args));
  }

  /** Dispatch the pending request, if any. Wired to the container's onReady. */
  flushPendingNavigation = () => {
    const pending = this.pendingActions;
    this.pendingActions = [];
    if (navigationRef.isReady()) {
      pending.forEach(action => navigationRef.dispatch(action));
    }
  };
}

const NavigationService = new NavigationServiceClass();
export default NavigationService;
