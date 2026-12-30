import { useState } from 'react';
import { useTutorialResetGeneration } from '#store/useAppStore';

/**
 * `true` for the single render that detects a tutorial reset
 * (`signalTutorialReset` → `bumpTutorialResetGeneration`), via the
 * adjusting-state-during-render pattern — no refs, no effects.
 */
export function useTutorialResetSignal(): boolean {
  const gen = useTutorialResetGeneration();
  const [prev, setPrev] = useState(gen);
  if (gen !== prev) {
    setPrev(gen);
    return true;
  }
  return false;
}
