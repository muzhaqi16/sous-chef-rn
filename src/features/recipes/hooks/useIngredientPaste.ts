import { useLazyQuery } from '@apollo/client/react';
import { useTranslation } from '#i18n';
import { toastService } from '#services/toastService';
import { errorCopy, errorService } from '#services/errorService';
import { getDeviceLocale } from '#utils/deviceLocale';
import { useIsApiUnavailable } from '#store/useAppStore';
import { ParsedIngredientLinesDocument } from './useIngredientPaste.generated';
import {
  toPastedIngredient,
  type PastedIngredient,
} from '#features/recipes/utils/pastedIngredients';
import { useUnitIndex } from '#entities/unit/unitData';
import { heldEntry } from '#utils/heldEntry';

/**
 * Reads pasted ingredient lines through the server's parser, which resolves
 * units by region and names catalog items. Needs the API; writes nothing.
 */
export function useIngredientPaste() {
  const { t } = useTranslation('recipes');
  const unavailable = useIsApiUnavailable();
  const units = useUnitIndex();
  const [parse, { loading }] = useLazyQuery(ParsedIngredientLinesDocument, {
    fetchPolicy: 'no-cache',
    refetchOn: false,
  });

  /** The lines as form rows, in order; null after a failure it has reported. */
  const parseLines = async (
    lines: readonly string[],
  ): Promise<PastedIngredient[] | null> => {
    // Built before the try: a value block inside one stops the compiler.
    const input = {
      lineTexts: [...lines],
      language: getDeviceLocale() ?? undefined,
    };
    let result;
    try {
      result = await parse({ variables: { input } });
    } catch (error) {
      errorService.reportError(error, {
        operation: 'Parse pasted ingredient lines',
      });
    }
    const parsed = result?.data?.parsedIngredientLines;
    if (!parsed) {
      toastService.error(
        errorCopy(result?.error, t, t('recipes.pasteIngredientsFailed')),
      );
      return null;
    }
    return parsed.map(line =>
      toPastedIngredient({
        ...line,
        quantity: line.quantity?.value ?? null,
        unit: heldEntry(units, line.quantity?.unit),
      }),
    );
  };

  return { parseLines, parsing: loading, unavailable };
}
