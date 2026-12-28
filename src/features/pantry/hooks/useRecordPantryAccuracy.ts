import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import type { PantryAccuracy } from '#domain/pantryCheck';
import { useTranslation } from '#i18n';
import { recordPantryAccuracyWrite } from '../offline/localWrites';

/**
 * Sends how close the home's pantry is to its kitchen, kept until the server
 * can take it. A refusal is not told: the person was thanked, and one count is
 * no loss worth an alert.
 */
export function useRecordPantryAccuracy(): (
  homeId: string,
  accuracy: PantryAccuracy,
) => void {
  const { t } = useTranslation('pantry');
  const { send } = useLocalWrite(recordPantryAccuracyWrite, {
    fallback: t('labels.error'),
    present: 'none',
  });
  return (homeId, accuracy) => {
    void send({ input: { homeId, accuracy } });
  };
}
