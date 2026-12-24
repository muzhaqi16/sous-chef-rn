# i18n — how translation is wired, and what was decided

Measured and decided 2026-08-17. The question that started it: why do hardcoded
strings keep slipping through five separate sweeps.

## How to translate

Two ways, differing only by whether you are in a component:

```ts
import { useTranslation } from '#i18n'; // components and hooks
const { t } = useTranslation('pantry'); // the file's own feature

import { t } from '#i18n'; // module scope, shared copy: services, utilities,
// mutation onError handlers
```

The module-scope `t` does **not** subscribe to language changes.
`sous-chef/no-module-level-t` enforces the hook in any `src/**/*.tsx`; a file that
genuinely needs the module-scope one (a class component like `ErrorBoundary`, or
module-level config) imports it aliased as `tGlobal`, which makes a bare `t(...)`
in JSX unambiguously the hook's.

Both are `TranslateFn` (`src/i18n/types.ts`) when passed across a function
boundary. Both take i18next's interpolation and plural options —
`t('key', { count })` — so nothing needs `getI18n().t(...)`; a
`no-restricted-imports` entry bans `getI18n` outside `src/i18n`. Neither takes an
English fallback, as a second argument or as `defaultValue`: the key resolves in
every locale (`sous-chef/no-t-default-value`).

### Namespaces

Each feature's copy is an i18next namespace named for its folder, and the shared
copy is `common`:

```ts
const { t } = useTranslation('pantry'); // a component or hook
const t = translateIn('pantry'); // module scope
```

`fallbackNS: 'common'` finds shared copy by its plain key from any namespace
(`t('labels.cancel')`), and the types follow: a pantry `t` takes pantry's keys and
`common`'s, never another feature's. `TranslationKey<'pantry'>`,
`KeyUnder<'moveToPantry', 'pantry'>`, `TranslateFn<'pantry'>` and
`isTranslationKey(key, 'pantry')` hold a stored key or a passed `t` the same way.
A call that names no namespace reads `common`.

No feature declares a key `common` has: the feature's would be read in its place.
`SharedCopy` (`src/i18n/localeTypes.ts`) refuses one at the core copy.

### Where copy lives

A feature owns its copy: `src/features/<name>/locales/{en,es,it,sq}.json` holds
its namespaces, and `src/i18n/locales/` holds only what is shared (`errors`,
`labels`, `empty`, `navigation`, …). `src/i18n/config.ts` registers
them at init, reading each feature's `locales` from its `manifest.static.ts`
through `STATIC_FEATURE_REGISTRY` — never the screen-bearing `FEATURE_REGISTRY`,
which would pull every screen onto the launch path, since `i18n/config` is
imported near the top of `index.js`. Adding a feature's copy means `locales` in
its `manifest.static.ts` plus its entry in `src/i18n/localeTypes.ts`
(without the second, `TranslationKey` lacks the feature's keys, so its first
`t()` fails typecheck).
`scripts/check-i18n.mjs` and `#/test-utils/mergedLocales` walk the MERGED tree,
because a gate reading only the core file checks a third of the copy.

The product name is `{{appName}}`, never typed into a translation: it is fed by
`interpolation.defaultVariables` from `appConfig.identity.displayName`, so a
rebrand edits one config value instead of six strings in each of four locale
files. `__tests__/i18n/appNameInterpolation.test.ts` fails on a literal name and
on a `{{appName}}` that renders raw.

## Keys are typed

`t` takes a `TranslationKey`: i18next's `ParseKeys` over the English copy,
declared in `src/i18n/i18next.d.ts` from `src/i18n/localeTypes.ts` (one
namespace per file). A misspelled or removed key does not
compile; a plural key is named without its `_one`/`_other` suffix.

- A field that stores a key for later (`labelKey`, `titleKey`, a
  `Record<Enum, …>` of keys) is typed `TranslationKey` where it is declared, so
  every literal in the table is checked.
- A key under a known prefix takes `KeyUnder<'prefix'>`; a key built from an enum
  uses a template literal over it (`` `storageState.${StorageState}` ``),
  which proves every value has copy.
- A key built from data the types cannot see (a server `field`, a refusal code)
  goes through `isTranslationKey(key)`, a runtime check against the loaded copy,
  and takes the caller's fallback when it is false. Never a cast.

Registering every feature's copy in `localeTypes.ts` costs about 3 s of `tsc`
check time (10.3 s → 13.4 s on 2026-09-14).

## Approach considered and rejected: branding the sink

A nominal `Translated` type, produced only by `t()` and a few named escape
hatches, required by components that render copy. Prototyped, measured, then
removed.

It works, and it is cheap to typecheck — **+64 type instantiations out of 1.82M
(0.0035%), check time unchanged**. That number matters on its own, because
`src/i18n/types.ts` had recorded branded types as "too costly" by conflating them
with typed _keys_ (`ParseKeys`), which builds a giant union from the whole
resource tree and genuinely is expensive. They are different techniques with
opposite cost profiles and must not be rejected together.

**Rejected anyway**, on 2026-08-17, because it is not how this problem is solved
in practice. It requires every component that renders copy to change its prop
types (712 errors across 257 files if applied at once), and it asks every
contributor to reason about a type distinction that most codebases do not have.
The migration would have been incremental — branding a component's props enforces
at its callers without `Text` being branded, so the build stays green throughout —
but the ongoing cost lands on everyone writing code, forever.

**The mainstream answer, for whenever this is picked up again, is
pseudolocalization**: run the app in a locale that visibly mangles every
translated string, so anything still rendering in plain English did not go
through `t()`. It catches the variable case exactly, needs no source changes and
no discipline, and composes with `e2e/tests/ui-tour.e2e.ts`, which already
screenshots every surface. It also catches layout breakage from longer
translations, which nothing here checks today. Not implemented — out of scope as
a new capability.

## Copy rules, and why each one exists

The one-line versions live in `.claude/rules/i18n.md`; this is the mechanism behind each.

**Shared copy has one home.** `errors.*`, `empty.*` and `labels.*` are
canonical; no namespace — feature or canonical — may redeclare a string another
already has. Review holds it (`.claude/rules/i18n.md`) over every string that
is more than one character and contains a letter, not only strings that LOOK
like error or empty-state copy: `Home`, `Item` and `Try Again` match no such
pattern, and each drifted into two translations.

Two duplicates are not duplicates, and one is:

- **Runtime-composed keys.** A key under `usagePurpose.*`, `errors.codes.*`,
  `commonValidation.*` or `recipes.diet.*` only exists once the enum value is
  substituted in, so no call site names it and nothing can be re-pointed at it.
  Two of them holding the same string is not collapsible — both must exist for
  their own lookup to resolve. Types keep those namespaces complete (data-layer
  enum → domain union → `TranslationKey`, and `KeyUnder<'ns'>` on the message
  helpers); `PerspectivesAreCaptioned` (`useImageUpload.ts`) holds
  `itemPhotos.perspective`, composed from the API's `ImagePerspective`.
- **One English word, two grammatical roles.** `Default` is _Predeterminado_ or
  _Predeterminada_ depending on the noun; `Invite` is _Invitación_ (the thing)
  or _Invitar_ (the button); `Back` is _Atrás_ (direction) or _Reverso_ (of a
  package). Collapsing those makes one context ungrammatical. A fact about the
  language belongs in the key, never in a runtime parameter.
- **Everything else is drift and collapses.** If two keys hold the same English
  for the same concept, they will eventually hold different Spanish.

**Never concatenate a number with a translated noun.**

```ts
`${count} ${t('recipes.ingredientsSuffix')}`; // ✗ "1 ingredients"
t('recipes.ingredientCount', { count }); // ✓
```

Concatenation loses plural agreement, bakes English word order into code, and
skips locale number formatting. Give each plural form its own whole sentence.
`sous-chef/no-number-noun-concat` enforces it, and also bans
appending a literal `'s'` — that shape produced "2 lattinas" in Italian and
"2 kgs" in English.

**Plural categories are derived, not hand-written.** `completePluralCategories`
in `src/i18n/config.ts` fills any CLDR category a locale needs but its JSON
lacks, from `_other`, before `init`. A missing category is not graceful
degradation: i18next falls through to `fallbackLng`, not to the locale's own
`_other` (`__tests__/i18n/i18nextPluralFallback.library.test.ts`).
Spanish and Italian need `many`; nothing this app counts reaches it, so
hand-written `_many` strings would never have rendered.
`__tests__/i18n/pluralCategories.test.ts` asks `Intl.PluralRules` which
categories each locale needs rather than hardcoding one/other, so a locale
added later is checked for whatever IT needs.

**Never inflect copy for the reader's gender.** The app does not know it, does
not ask, and in a two-gender language there is no correct form for a non-binary
person — so a `context` parameter cannot be right, only less often wrong. Use a
construction with no gendered slot; every locale here has one:

```
it  "Sei sicuro di voler X?"   ->  "Vuoi davvero X?"
sq  "Je i sigurt që do ta X?"  ->  "Vërtet dëshiron ta X?"
es  "¡Bienvenido a X!"         ->  "¡Te damos la bienvenida a X!"
```

A review rule (`.claude/rules/i18n.md`). This is about the
ADDRESSEE only — an adjective agreeing with a **noun** is correct and lives in
per-context keys (`labels.default` → `Predeterminado`,
`storageLocationCard.default` → `Predeterminada`); that is the
grammatical-role case above.

**An interpolated entity noun takes a frame with nothing agreeing with it.**
Two slots name an entity at run time: `{{resource}}`, fed the
`errors.resourceNames` map keyed by GraphQL typename, and `{{entity}}`, fed a
bare noun. The sentence is fixed at translation time and the noun is not, so any
article or participle attached to it is right for about half the entities:

```
es  "No se pudo encontrar la receta. …haya sido eliminado o movido."  ✗
it  "La ricetta non è stato trovato."                                  ✗
es  "Invitación actualizado"                                           ✗
es  "Tu cambio en el la despensa…"   (frame added a second article)    ✗
it  "La tua modifica al L'articolo…" (al = a + il)                     ✗
```

The frame is written **per locale**, because the labels differ in shape: es, it
and sq labels carry their own article (`la despensa`, `L'articolo`), so those
frames supply none; English labels are bare (`pantry item`), so its frame
supplies "the". Where a participle is unavoidable, lead with the label and a
colon so the participle agrees with a fixed noun instead
(`{{resource}}: la tua modifica è stata sostituita…`). Spanish `en` is safe
before either gender; `a` and `de` are not, because they contract with `el`.

Review refuses a determiner immediately before a slot, and reads each new
interpolation site against every label (`.claude/rules/i18n.md`). Grammar
itself is not checkable — a participle may correctly agree with some other noun
— so the rule asks for the reading rather than a judgement.

## Guards that exist today

| guard                                                                                                                         | catches                                                                                           |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `i18next/no-literal-string` (jsx-only)                                                                                        | literals in JSX text and copy-carrying attributes                                                 |
| `no-restricted-syntax` (`toast*`)                                                                                             | untranslated text reaching `alertService` / `toastService`                                        |
| `sous-chef/no-prose-literal`                                                                                                  | English in a copy-named variable, property, setter or return, or in one rendered in the same file |
| `sous-chef/no-rendered-enum`                                                                                                  | a schema enum value on screen, raw or re-cased                                                    |
| `sous-chef/no-rendered-server-message`                                                                                        | a server error's `message`, or other copy the server writes, on screen                            |
| `sous-chef/no-t-default-value`                                                                                                | inline English handed to `t` as a fallback                                                        |
| `sous-chef/copy-from-own-namespace`                                                                                           | a namespace another feature owns                                                                  |
| `sous-chef/no-module-level-t`                                                                                                 | module-scope `t` used where a component renders                                                   |
| `no-restricted-imports` on `getI18n` + `no-restricted-syntax` `getI18nCall`                                                   | reaching the i18next instance to translate instead of `t`                                         |
| `TranslationKey` (`src/i18n/i18next.d.ts`)                                                                                    | a key passed to `t`, or stored in a typed field, that `en.json` does not declare                  |
| `Translations` (`src/i18n/localeTypes.ts`), each manifest's `locales` and `config.ts`                                         | a key missing from, or extra in, a locale                                                         |
| `no-restricted-syntax` (`moduleLevelProse`, `moduleLevelTranslate`)                                                           | copy held in module-level tables                                                                  |
| `sous-chef/no-number-noun-concat`                                                                                             | `${count} ${t('noun')}` shapes and literal `'s'` appends                                          |
| `completePluralCategories` (`src/i18n/config.ts`)                                                                             | a locale missing a CLDR plural category it needs                                                  |
| types: data-layer enum → domain union → `TranslationKey`; `KeyUnder<'ns'>` on the message helpers; `PerspectivesAreCaptioned` | runtime-composed key namespaces with holes                                                        |

None of them proves completeness. Prose under a name no rule reads (not a copy
name, and rendered in another file) passes them all — that is the gap
pseudolocalization would close.

## Right-to-left: the cost, recorded

The four shipped locales (en, es, it, sq) are all left-to-right, so nothing in
the app has ever been laid out for RTL. This section records what adding one
would take. **No migration is planned; do not treat this as a worklist.**

| what                           | why it matters                                             |
| ------------------------------ | ---------------------------------------------------------- |
| `marginLeft` / `marginRight`   | a physical edge; RTL wants `marginStart`/`marginEnd`       |
| `paddingLeft` / `paddingRight` | same                                                       |
| absolute `left:` / `right:`    | positioned chrome — badges, close buttons, overlay handles |
| `textAlign: 'left' \| 'right'` | `'auto'` follows the writing direction                     |
| `I18nManager`                  | the direction is never read, so nothing branches on it     |

A few styles already use the logical properties (`marginStart`, `paddingStart`); most
do not. Two things dominate the real cost:

- **Icons that encode direction.** A back chevron, a disclosure arrow and a
  progress indicator all have to mirror; a play button and a logo must not.
  Nothing in the tree distinguishes them today.
- **Gestures.** Swipe-to-delete opens from the trailing edge, which flips.
  `SwipeableItem`'s `leftActions`/`rightActions` are named for physical sides,
  so the descriptors themselves would need renaming to leading/trailing —
  and that name reaches `BaseItemCard`, `ItemCard` and `ItemList`.

The honest order if it is ever taken on: rename the swipe descriptors to
leading/trailing first (it is the one API change), then codemod the margins and
paddings to the logical properties, then audit the absolute positions by hand,
then the icons, which are the most work.
