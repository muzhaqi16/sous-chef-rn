import type { Home } from '#entities/home/domain/home';
import { useHeldHome as useHeldHomeOf } from '#entities/home/homeData';

/** One home as the device holds it; null until it holds all of it. */
export function useHeldHome(homeId: string | null): Home | null {
  return useHeldHomeOf(homeId);
}
