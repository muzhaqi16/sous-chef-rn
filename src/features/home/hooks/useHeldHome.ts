import { useRowHome } from '../offline/useRowHome';

/** One home's row as the device holds it; null until it is held. */
export function useHeldHome(homeId: string | null) {
  return useRowHome(homeId).home;
}
