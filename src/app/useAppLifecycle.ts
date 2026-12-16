import { useCoreLifecycle } from '#bootstrap/useCoreLifecycle';
import { useMobileStartupHost } from './mobileStartupHost';

/** App-root lifecycle: the core's lifecycle with this device's start-up steps. */
export function useAppLifecycle(): void {
  const startupHost = useMobileStartupHost();
  useCoreLifecycle(startupHost);
}
