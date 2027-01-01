import { t } from '#i18n';
import { cappedNames } from '#utils/cappedNames';

/** A row's place in the request, and why the server refused it. */
type RefusedRow = readonly [at: number, refusal: { readonly body: string }];

/**
 * What is said of the rows a batch's answer refused: their names, by reason.
 * A row nothing names is told by its reason alone.
 */
export function refusedNames(
  refused: Iterable<RefusedRow>,
  nameAt: (at: number) => string | null | undefined,
): string {
  const namesByReason = new Map<string, Set<string>>();
  for (const [at, { body }] of refused) {
    const names = namesByReason.get(body) ?? new Set<string>();
    const name = nameAt(at);
    namesByReason.set(body, name ? names.add(name) : names);
  }
  return Array.from(namesByReason, ([why, names]) => {
    const { shown, remainder } = cappedNames([...names]);
    if (!shown) return why;
    const label =
      remainder > 0
        ? t('dietaryAlerts.andMore', { label: shown, count: remainder })
        : shown;
    return t('errors.refusedNamed', { names: label, why });
  }).join(' ');
}
