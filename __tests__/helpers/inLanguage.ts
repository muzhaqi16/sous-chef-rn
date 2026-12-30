import { act } from '@testing-library/react-native';
import { changeLanguage, getResolvedLanguage } from '#i18n';

/** Runs `check` with the app switched to `language`, then switches it back. */
export async function inLanguage(
  language: string,
  check: () => void | Promise<void>,
): Promise<void> {
  const before = getResolvedLanguage();
  await act(() => changeLanguage(language));
  try {
    await check();
  } finally {
    await act(() => changeLanguage(before));
  }
}
