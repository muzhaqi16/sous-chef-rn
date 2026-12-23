import {
  BaseDimension,
  ItemType,
  StorageState,
} from '#graphql/generated/schemaTypes';
// Suffixed because a bare `it` import shadows Jest's `it()`.
import catalogEn from '#features/catalog/locales/en.json';
import catalogEs from '#features/catalog/locales/es.json';
import catalogIt from '#features/catalog/locales/it.json';
import catalogSq from '#features/catalog/locales/sq.json';
import pantryEn from '#features/pantry/locales/en.json';
import pantryEs from '#features/pantry/locales/es.json';
import pantryIt from '#features/pantry/locales/it.json';
import pantrySq from '#features/pantry/locales/sq.json';
import sharedEn from '../locales/en.json';
import sharedEs from '../locales/es.json';
import sharedIt from '../locales/it.json';
import sharedSq from '../locales/sq.json';

/**
 * Each locale's label for a schema enum value is copy, not its own key.
 *
 * That every value HAS a label is held by types: the data layer assigns each
 * generated enum to the app's union, a picker composes `t(`itemType.${v}`)`
 * over that union, and `Translations` holds es/it/sq to English's keys. A label
 * that is empty or equal to its key passes all three and renders as the key.
 *
 * One enum's labels can sit in a feature's file and the shared one.
 */
const LOCALES: Record<string, readonly unknown[]> = {
  en: [catalogEn, pantryEn, sharedEn],
  es: [catalogEs, pantryEs, sharedEs],
  it: [catalogIt, pantryIt, sharedIt],
  sq: [catalogSq, pantrySq, sharedSq],
};

const NAMESPACES = [
  { namespace: 'itemType', values: Object.values(ItemType) },
  { namespace: 'storageState', values: Object.values(StorageState) },
  { namespace: 'baseDimension', values: Object.values(BaseDimension) },
];

/** Narrows through the bundle without asserting a shape the JSON may not have. */
const readLabel = (
  bundle: unknown,
  namespace: string,
  value: string,
): unknown => {
  if (typeof bundle !== 'object' || bundle === null) return undefined;
  const group = (bundle as Record<string, unknown>)[namespace];
  if (typeof group !== 'object' || group === null) return undefined;
  return (group as Record<string, unknown>)[value];
};

describe('schema enum labels', () => {
  // A label left equal to its own key is the failure this guards against
  // rendering, so catch it here rather than on screen.
  it('never uses the key itself as a label', () => {
    for (const { namespace, values } of NAMESPACES) {
      for (const [lang, bundles] of Object.entries(LOCALES)) {
        for (const value of values) {
          const key = `${namespace}.${value}`;
          const labels = bundles
            .map(bundle => readLabel(bundle, namespace, value))
            .filter(label => label !== undefined);
          // Named, so a failure says which label is missing.
          expect({ lang, key, labels }).toEqual({
            lang,
            key,
            labels: [expect.stringMatching(/\S/)],
          });
          expect(labels).not.toContain(key);
        }
      }
    }
  });
});
