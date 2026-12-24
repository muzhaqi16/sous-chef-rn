import { useEffect } from 'react';
import { requirePlatform } from '#platform/install';
import { useSetPhoneAsksHighContrast } from '#store/displaySettings';

/** Feeds whether the phone asks for higher contrast into the display store. */
export function usePhoneContrastSync(): void {
  const setPhoneAsksHighContrast = useSetPhoneAsksHighContrast();

  useEffect(
    () =>
      requirePlatform('appearance').subscribeHighContrast(
        setPhoneAsksHighContrast,
      ),
    [setPhoneAsksHighContrast],
  );
}
