import { createValueContext } from '#hooks/utils/createValueContext';

/**
 * A settings card around its rows (`SettingsSection`). A row inside one takes
 * the surface `SettingRow` draws, so every settings card reads as one list.
 */
export const SettingsCard = createValueContext<true>('SettingsCard');

export const useInSettingsCard = (): boolean =>
  SettingsCard.useOptionalValue() === true;
