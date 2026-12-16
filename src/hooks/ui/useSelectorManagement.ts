import { useState } from 'react';

interface UseSelectorManagementOptions {
  setOverlayOpen: (open: boolean) => void;
}

/**
 * Whether an `AnimatedItemSelector` is shown, kept with the overlay state:
 * pass `selectorVisible` as its `isVisible`, `handleOverlayOpen` as `onOpen`
 * and `handleOverlayClose` as `onClose`.
 */
export function useSelectorManagement({
  setOverlayOpen,
}: UseSelectorManagementOptions) {
  const [selectorVisible, setSelectorVisible] = useState(false);

  const handleOpenSelector = () => {
    setOverlayOpen(true);
    setSelectorVisible(true);
  };

  /** Takes the selector away; `onClose` reports when it has gone. */
  const closeSelector = () => {
    setSelectorVisible(false);
  };

  const handleOverlayOpen = () => {
    setOverlayOpen(true);
  };

  const handleOverlayClose = () => {
    setSelectorVisible(false);
    setOverlayOpen(false);
  };

  return {
    selectorVisible,
    handleOpenSelector,
    closeSelector,
    handleOverlayOpen,
    handleOverlayClose,
  };
}
