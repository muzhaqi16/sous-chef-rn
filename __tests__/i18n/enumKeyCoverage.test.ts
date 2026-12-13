import { mergedLocale } from '#/test-utils/mergedLocales';
import { ImagePerspective } from '#graphql/generated/schemaTypes';

/**
 * Every `ImagePerspective` member has a key under `itemPhotos.perspective` in
 * en.json.
 *
 * The other enum-backed namespaces are held by types: the data layer assigns
 * each generated enum to the app's union, and every label over that union is a
 * `TranslationKey`. This one has no such chain: `ItemPhoto.perspective` is a
 * String in the schema, so `getPerspectiveLabel` resolves its key at runtime
 * and only this check ties the generated enum to the copy.
 */

/** The enum value as it appears in the composed key. */
type KeyFragment = (value: string) => string;

/**
 * The key is the lower-cased enum value: `ImagePerspective.NUTRITION_LABEL` ->
 * `itemPhotos.perspective.nutrition_label`. `ItemPhoto.perspective` is a String
 * in the schema, carrying the lower-cased vocabulary that `PERSPECTIVE_TO_ENUM`
 * maps back onto `ImagePerspective`, so the enum is still what bounds the set.
 */
const lowerCased: KeyFragment = value => value.toLowerCase();

interface EnumNamespace {
  /** Named in the failure output, so the enum to widen is unambiguous. */
  enumName: string;
  members: Record<string, string>;
  namespace: string;
  keyFragment: KeyFragment;
}

const CASES: EnumNamespace[] = [
  // src/utils/imageUtils.ts — `getPerspectiveLabel`.
  {
    enumName: 'ImagePerspective',
    members: ImagePerspective,
    namespace: 'itemPhotos.perspective',
    keyFragment: lowerCased,
  },
];

function flatten(node: unknown, prefix = ''): Set<string> {
  const keys = new Set<string>();
  if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      const full = prefix ? `${prefix}.${k}` : k;
      if (typeof v === 'string') {
        keys.add(full);
      } else {
        for (const nested of flatten(v, full)) keys.add(nested);
      }
    }
  }
  return keys;
}

// The merged tree: these namespaces are spread across the features that own
// the entities (itemType is the catalog's, storageState the pantry's), so
// reading the core file alone would report every one of them missing.
const available = flatten(mergedLocale('en'));

const cases = CASES.map(({ enumName, members, namespace, keyFragment }) => ({
  enumName,
  namespace,
  missing: Object.values(members)
    .map(member => ({
      member,
      key: `${namespace}.${keyFragment(member)}`,
    }))
    .filter(({ key }) => !available.has(key))
    .map(({ member, key }) => `${enumName}.${member} -> ${key}`),
}));

describe('enum-backed i18n namespaces', () => {
  it.each(cases)(
    '$enumName has an en.json key under $namespace for every member',
    ({ missing }) => {
      expect(missing).toEqual([]);
    },
  );
});
