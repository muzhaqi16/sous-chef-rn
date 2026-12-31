/**
 * Architectural boundaries. Two mechanisms, split by what they can express.
 *
 * `boundaries/dependencies` (BOUNDARY_ELEMENTS + BOUNDARY_POLICIES) carries the
 * feature API boundary. It matches a feature by CAPTURE, so "another feature's
 * internals" is one policy rather than a pair of zones per feature, and a new
 * feature is covered the day its directory exists. A type-only import of a
 * generated fragment is `dependency.kind`, not a per-feature `except` list.
 *
 * `import/no-restricted-paths` (BOUNDARY_ZONES) carries what has no
 * same-vs-other axis: the kit's composition direction and the data layer.
 *
 * `docs/architecture.md` § The public API boundary carries the reasoning.
 */

const { CORE_EXTERNALS, CORE_PATTERNS } = require('../scripts/lib/layers');
const { babelAliases } = require('../scripts/lib/aliases');

// The folders with an element of their own; every other top-level src folder
// is `shared` once tsconfig gives it its `#<name>` alias, and a folder with
// none is in no element, which `boundaries/no-unknown-files` reports.
const OWN_ELEMENT_FOLDERS = [
  'features',
  'entities',
  'domain',
  'app',
  'bootstrap',
];
const SHARED_FOLDERS = [
  ...new Set(
    Object.values(babelAliases()).flatMap(
      target => /^\.\/src\/([^/]+)$/.exec(target)?.slice(1) ?? [],
    ),
  ),
].filter(folder => !OWN_ELEMENT_FOLDERS.includes(folder));

// The one statement of a feature's surface: the internal groups below are
// private, `offline/` belongs to the data layer, and everything else a feature
// holds is public. Each internal group is its own TYPE rather than one type with a captured
// directory: an `anyOf` inside a selector's `captured` throws inside the plugin
// (`template.replaceAll is not a function`), and it swallows that as a warning
// and ALLOWS the dependency.
const BOUNDARY_ELEMENTS = [
  {
    type: 'feature-private',
    pattern: 'src/features/*/(context|utils|components)/**',
    capture: ['featureName'],
    partialMatch: false,
  },
  // A feature's cache policies and writers: private like the rest, but the
  // cache registry reads every feature's policies.
  {
    type: 'feature-cache',
    pattern: 'src/features/*/cache/**',
    capture: ['featureName'],
    partialMatch: false,
  },
  {
    type: 'feature-private',
    pattern: 'src/features/*/hooks/mutations/**',
    capture: ['featureName'],
    partialMatch: false,
  },
  // What the feature holds offline, its queued writes among it. The registry
  // lists it for the queue and a phone service may read it; another feature
  // may not.
  {
    type: 'feature-queue',
    pattern: 'src/features/*/offline/**',
    capture: ['featureName'],
    partialMatch: false,
  },
  {
    type: 'feature-graphql',
    pattern: 'src/features/*/graphql/**',
    capture: ['featureName'],
    partialMatch: false,
  },
  {
    type: 'feature',
    pattern: 'src/features/*/**',
    capture: ['featureName'],
    partialMatch: false,
  },
  {
    type: 'shared',
    pattern: `src/(${SHARED_FOLDERS.join('|')})/**`,
    partialMatch: false,
  },
  // An entity several features write: importable by every feature, below all
  // of them.
  {
    type: 'entity',
    pattern: 'src/entities/*/**',
    capture: ['entityName'],
    partialMatch: false,
  },
  // Logic two or more features share, below every one of them.
  {
    type: 'domain',
    pattern: 'src/domain/**',
    partialMatch: false,
  },
  // The composition root and the core's start-up, which wire every feature in.
  // The registries beside the features are files, so a file category holds
  // them (REGISTRY_FILES): an element matches folders only.
  {
    type: 'root',
    pattern: 'src/(app|bootstrap)/**',
    partialMatch: false,
  },
];

/** The feature registries, which list every feature by its manifest. */
const REGISTRY_FILES = [{ category: 'registry', pattern: 'src/features/*.ts' }];

const FEATURE_INTERNALS = [
  'feature-private',
  'feature-cache',
  'feature-queue',
  'feature-graphql',
];

// ── Features depend one way ──
//
// Each feature imports only the ones before it, so none is in a loop, and a
// later one changes or goes without touching an earlier one. Reordering the
// list is a decision about the app: `docs/architecture.md` § The public API
// boundary.
const FEATURE_ORDER = [
  'auth',
  'devtools',
  'home',
  'catalog',
  'shoppingList',
  'pantry',
  'receipts',
  'profile',
  'barcode',
  'recipes',
  'mealPlan',
  'notifications',
  'today',
  'onboarding',
];

const featureNamed = featureName => ({
  types: { anyOf: ['feature', ...FEATURE_INTERNALS] },
  captured: { featureName },
});

/** A test may set up any feature its screen is used with. */
const PRODUCTION_FILE = { path: '!**/__tests__/**' };

const UNLISTED_MESSAGE =
  'Every feature has a place in FEATURE_ORDER (eslint/boundaries.js), which says what it may import and what may import it. Add this one after the features it imports.';

/**
 * One policy per feature, then two for a feature the order does not name. The
 * later features are an ARRAY: micromatch leaves a one-item brace unexpanded,
 * so a brace would match nothing for the last pair.
 */
const featureOrderPolicies = order => {
  const unlisted = `!{${order.join(',')}}`;
  return [
    ...order.slice(0, -1).map((featureName, index) => ({
      from: { element: featureNamed(featureName), file: PRODUCTION_FILE },
      disallow: { to: { element: featureNamed(order.slice(index + 1)) } },
      message:
        "{{ from.element.captured.featureName }} comes before {{ to.element.captured.featureName }} in FEATURE_ORDER (eslint/boundaries.js), so it cannot import it, a type included. Move what both need down, into this feature, an entity or src/domain/; or take the later feature's component as a required prop that src/navigation/ fills in (composedScreens.tsx).",
    })),
    {
      from: { element: featureNamed(unlisted), file: PRODUCTION_FILE },
      disallow: { to: { element: featureNamed(order) } },
      message: UNLISTED_MESSAGE,
    },
    {
      from: { element: featureNamed(order), file: PRODUCTION_FILE },
      disallow: { to: { element: featureNamed(unlisted) } },
      message: UNLISTED_MESSAGE,
    },
  ];
};

// ── The core's parts depend one way ──
//
// Each part of the core imports only itself and the ones before it, a type
// included, so one can become a package by moving its folders. Reordering the
// list is a decision about the app: `docs/architecture.md` § Layers.
const CORE_PARTS = [
  { part: 'ground', folders: ['platform', 'types', 'config', 'i18n'] },
  {
    part: 'domain',
    folders: ['domain', 'entities/*/domain', 'features/*/domain'],
  },
  { part: 'helpers', folders: ['utils', 'theme/foundations'] },
  {
    part: 'data',
    folders: [
      'replica',
      'apollo',
      'graphql',
      'store',
      'services',
      'entities',
      'hooks',
    ],
  },
  { part: 'features', folders: ['features'] },
  { part: 'start-up', folders: ['bootstrap'] },
];

/**
 * The core's paths in a folder, which may hold the phone's too (`hooks`,
 * `services`); one inside a folder the core names whole is a path of its own.
 */
const corePathsIn = folder => {
  const named = CORE_PATTERNS.filter(path => path.startsWith(`src/${folder}/`));
  return named.length > 0 ? named : [`src/${folder}/**`];
};

const PART_NAMES = CORE_PARTS.map(({ part }) => part).join(', ');
const CORE_PART_PATHS = CORE_PARTS.map(({ folders }) =>
  folders.flatMap(corePathsIn),
);
const unplaced = CORE_PATTERNS.filter(
  path => !CORE_PART_PATHS.flat().includes(path),
);
if (unplaced.length > 0) {
  throw new Error(
    `Give ${unplaced.join(', ')} a part in CORE_PARTS (eslint/boundaries.js).`,
  );
}

/**
 * The files that list every feature, and the lists they read, so that a
 * feature registers nothing by hand. No other file below the features may.
 */
const FEATURE_LISTS = [
  {
    readers: [
      'src/apollo/cache.ts',
      'src/apollo/deviceUpload/runDeviceUpload.ts',
      'src/apollo/feed/feedRegistry.ts',
      'src/apollo/links/index.ts',
      'src/apollo/offlineQueue/{preparationRegistry,replayRegistry}.ts',
      'src/apollo/pendingWrites/{localWriteRegistry,onlineWriteRegistry}.ts',
    ],
    lists: ['src/features/registry.{cache,data,feed}.ts'],
  },
  {
    readers: ['src/i18n/{featureLocales,localeTypes}.ts'],
    lists: ['src/features/registry.static.ts', 'src/features/*/locales/**'],
  },
];

/** First among the policies: the last match wins, so its allowance lifts no other. */
const CORE_PART_POLICIES = [
  ...CORE_PARTS.slice(0, -1).map(({ part }, index) => ({
    from: { file: { path: CORE_PART_PATHS[index] } },
    disallow: {
      to: {
        module: { origin: 'local' },
        file: {
          path: `!{${CORE_PART_PATHS.slice(0, index + 1)
            .flat()
            .join(',')}}`,
        },
      },
    },
    message: `The core's parts go ${PART_NAMES} (CORE_PARTS in eslint/boundaries.js), and this file is ${part}: it imports only that part and those before it, a type included. Move what both need down, or this file up. See docs/architecture.md § Layers.`,
  })),
  ...FEATURE_LISTS.map(({ readers, lists }) => ({
    from: { file: { path: readers } },
    allow: { to: { file: { path: lists } } },
  })),
];

const BOUNDARY_POLICIES = [
  ...CORE_PART_POLICIES,
  ...featureOrderPolicies(FEATURE_ORDER),
  {
    from: {
      element: { types: { anyOf: ['feature', ...FEATURE_INTERNALS] } },
    },
    disallow: {
      to: {
        element: {
          types: { anyOf: FEATURE_INTERNALS },
          captured: { featureName: '!{{ from.element.captured.featureName }}' },
        },
      },
      dependency: { kind: 'value' },
    },
    message:
      "Cross-feature import into {{ to.element.captured.featureName }}'s internals. Use its public API (a hook from src/features/{{ to.element.captured.featureName }}/hooks/, its screens/ or ui/), or compose your own GraphQL operation. What two features need moves into src/components/, src/hooks/, src/domain/ or an entity; never copy it. Type imports from its *Fragments.generated.ts are allowed.",
  },
  {
    // A type-only import of a generated fragment is a feature's data contract;
    // any other type from its internals is a reach into them.
    from: {
      element: { types: { anyOf: ['feature', ...FEATURE_INTERNALS] } },
    },
    disallow: {
      to: {
        element: {
          types: { anyOf: FEATURE_INTERNALS },
          captured: { featureName: '!{{ from.element.captured.featureName }}' },
        },
        file: { path: '!**/*Fragments.generated.ts' },
      },
      dependency: { kind: 'type' },
    },
    message:
      "A type from {{ to.element.captured.featureName }}'s internals ties this file to them as a value import does. Take the app's type from its domain/ or a public hook; a type two features need moves into src/domain/ or an entity, never copied. Only its *Fragments.generated.ts types are importable.",
  },
  {
    from: { element: { types: { anyOf: ['shared', 'root'] } } },
    disallow: {
      to: {
        element: { types: { anyOf: ['feature-private', 'feature-cache'] } },
      },
      dependency: { kind: 'value' },
    },
    message:
      "Shared code must not import {{ to.element.captured.featureName }}'s internals (context/, cache/, hooks/mutations/, utils/, components/). A hook or component two features want belongs in src/hooks/ or src/components/; one feature's belongs in that feature. The catalog's PUBLIC UI is src/features/catalog/ui/.",
  },
  {
    from: { element: { type: 'entity' } },
    disallow: {
      to: { element: { types: { anyOf: ['feature', ...FEATURE_INTERNALS] } } },
    },
    message:
      "An entity imports no feature: every feature that writes it sits above it. Move what it needs into the entity, or into src/domain/ when it is not the entity's own.",
  },
  {
    from: { file: { categories: 'registry' } },
    disallow: {
      to: { element: { type: 'feature-private' } },
      dependency: { kind: 'value' },
    },
    message:
      "A registry lists each feature by its manifest; it does not reach into {{ to.element.captured.featureName }}'s internals. Expose what it needs through the feature's manifest.",
  },
  {
    from: {
      file: {
        categories: 'registry',
        path: '!src/features/registry.cache.ts',
      },
    },
    disallow: {
      to: { element: { type: 'feature-cache' } },
      dependency: { kind: 'value' },
    },
    message:
      "Only the cache registry reads {{ to.element.captured.featureName }}'s cache policies. Another registry lists the feature by its manifest.",
  },
  // A type counts: a feature's fragment type ties the logic to that feature.
  {
    from: { element: { type: 'domain' } },
    disallow: {
      to: { element: { types: { anyOf: ['feature', ...FEATURE_INTERNALS] } } },
    },
    message:
      'Domain logic sits below every feature that shares it, so it imports none of them, a type included. Take the shape it reads as its own type and map to it in the feature, or move the logic into the feature.',
  },
  {
    // The store loads the telemetry facade only by `import()`, once hydrated.
    from: { file: { path: 'src/store/**' } },
    disallow: {
      to: {
        file: { path: 'src/services/telemetry/{index,TelemetryService}.ts' },
      },
      dependency: { kind: 'value', nodeKind: '!dynamic-import' },
    },
    message:
      "The store tells telemetry the person's consent through #services/telemetry/telemetryState, which imports nothing, and loads the facade only by `import()` once it has hydrated. A static import makes creating the store load the telemetry service: a cold start pays for it, and the two can close an import cycle.",
  },
];

const MMKV_MESSAGE =
  'Device storage belongs to the kernel persisters and the reset manager. A key written elsewhere is one `SESSION_SCOPED_STATE` does not know about, so a sign-out leaves it behind — put the value in a store slice, or register a feature store with `registerSessionScopedStore`.';

/**
 * A module with one door: only the files listed may import it, or the names
 * listed from it. Every other source file is caught, the day it appears.
 */
const oneDoor = ({ doors, to, specifiers, message }) => ({
  // micromatch leaves a one-item brace unexpanded, matching nothing.
  from: {
    file: {
      path: doors.length > 1 ? `!{${doors.join(',')}}` : `!${doors[0]}`,
    },
  },
  disallow: { to, ...(specifiers && { dependency: { specifiers } }) },
  message,
});

const ONE_DOOR_POLICIES = [
  // ── One text input ──
  oneDoor({
    doors: ['src/components/atoms/themedComponents.tsx'],
    to: { module: { source: 'react-native' } },
    specifiers: 'TextInput',
    message:
      "Use ThemedTextInput from #components/atoms/themedComponents. It carries the theme and, inside a bottom sheet, renders gorhom's input, without which the sheet cannot see the keyboard. For a ref type, import `type { ThemedTextInputRef }` from the same atom.",
  }),
  oneDoor({
    doors: ['src/components/atoms/themedComponents.tsx'],
    to: { module: { source: '@gorhom/bottom-sheet' } },
    specifiers: 'BottomSheetTextInput',
    message:
      "Use ThemedTextInput from #components/atoms/themedComponents: inside a sheet it renders gorhom's input itself, and outside one gorhom's throws.",
  }),

  // The raw scroller gives a sheet the keyboard offset but not the input
  // context the form scroll view adds.
  oneDoor({
    doors: ['src/components/atoms/BottomSheetFormScrollView.tsx'],
    to: {
      file: {
        path: 'src/components/atoms/BottomSheetKeyboardAwareScrollView.tsx',
      },
    },
    message:
      'Use BottomSheetFormScrollView from #components/atoms/BottomSheetFormScrollView. The raw scroller supplies the keyboard offset but not the input context, so the sheet cannot see the keyboard. See .claude/rules/ui.md § Sheets and dialogs.',
  }),

  // ── One sheet ──
  oneDoor({
    doors: ['src/hooks/ui/useStandardBottomSheet.tsx'],
    to: { module: { source: '@gorhom/bottom-sheet' } },
    specifiers: 'BottomSheetModal',
    message:
      "Render a sheet with Sheet from #components/templates/Sheet. gorhom's modal is wrapped once, themed and holding the global backdrop claim, in #hooks/ui/useStandardBottomSheet.",
  }),
  oneDoor({
    doors: [
      'src/components/templates/Sheet.tsx',
      'src/components/templates/ActionTray/ActionTray.tsx',
    ],
    to: { file: { path: 'src/hooks/ui/useStandardBottomSheet.tsx' } },
    specifiers: ['BottomSheetModal', 'useStandardBottomSheet'],
    message:
      'Render a sheet with Sheet from #components/templates/Sheet, driven by `visible` and `onDismiss`. It settles the backdrop, snap points, keyboard host and header; a sheet it does not fit grows it an option. See docs/ui-layer.md § Screen scaffold and sheet shell.',
  }),
  oneDoor({
    doors: ['src/hooks/ui/useStandardBottomSheet.tsx'],
    to: { file: { path: 'src/hooks/ui/useBottomSheetBackdropClaim.ts' } },
    message:
      'useBottomSheetBackdropClaim is an internal helper for useStandardBottomSheet, which wires animatedIndex, onChange, the back handler, focus-aware dismiss-on-blur and theme styles together. Render the sheet with Sheet from #components/templates/Sheet.',
  }),

  // ── One subscription ──
  // Apollo never restarts an errored subscription; the wrapper pairs each one
  // with `useSubscriptionTransportRecovery`.
  oneDoor({
    doors: ['src/hooks/apollo/useRecoveringSubscription.ts'],
    to: { module: { source: '@apollo/client' } },
    specifiers: 'useSubscription',
    message:
      'Subscribe with `useRecoveringSubscription` from #hooks/apollo/useRecoveringSubscription. Apollo never restarts an errored subscription, so one the socket ends with a code graphql-ws will not retry delivers nothing for the rest of the session; the wrapper pairs it with `useSubscriptionTransportRecovery`.',
  }),

  // ── One device storage ──
  oneDoor({
    doors: [
      'src/apollo/**',
      'src/services/auth/deviceId.ts',
      'src/store/**',
      'src/features/*/store/**',
    ],
    to: { file: { path: 'src/store/deviceStorage.ts' } },
    message: MMKV_MESSAGE,
  }),
  // The raw MMKV instance and its adapter: only the composition root installs
  // them, as the key-value store port that `#store/deviceStorage` reads.
  oneDoor({
    doors: ['src/native/storage/keyValueStore.ts'],
    to: { file: { path: 'src/native/storage/mmkv.ts' } },
    message: MMKV_MESSAGE,
  }),
  oneDoor({
    doors: ['src/app/installNativePlatform.ts'],
    to: { file: { path: 'src/native/storage/keyValueStore.ts' } },
    message: MMKV_MESSAGE,
  }),

  // ── One telemetry service ──
  oneDoor({
    doors: ['src/services/telemetry/index.ts'],
    to: { file: { path: 'src/services/telemetry/TelemetryService.ts' } },
    message:
      'Use `Telemetry` from #services/telemetry. The facade builds the service on the first metric or log; a second importer loads it on its own schedule, so a module that must not pay for telemetry at load (the store, the startup path) can reach it by a path the facade does not see.',
  }),
];

/**
 * A hook beside the UI it serves because it needs the phone (a gesture, a
 * sheet, a native module). It is held to the feature-hook rules.
 */
const COLOCATED_DATA_HOOKS = [
  'src/features/*/{screens,components,ui}/**/use*.{ts,tsx}',
];

const BOUNDARY_ZONES = [
  // ── Composition direction inside the kit ──
  //
  // `src/components/atoms/README.md` states the levels; these zones enforce the
  // direction only. Each `except` is a named upward import that goes away when
  // the buckets are reclassified.
  {
    target: './src/components/atoms/**',
    from: './src/components/molecules',
    // QuantityDisplay is a bare View + Text that belongs at the atom level.
    except: ['./QuantityDisplay.tsx'],
    message:
      'An atom composes nothing but RN primitives, Text and other atoms. Importing a molecule makes this a molecule — move it to src/components/molecules/. See src/components/atoms/README.md.',
  },
  {
    target: './src/components/atoms/**',
    from: ['./src/components/organisms', './src/components/templates'],
    message:
      'An atom composes nothing but RN primitives, Text and other atoms. See src/components/atoms/README.md.',
  },
  {
    target: './src/components/molecules/**',
    from: './src/components/templates',
    // ModalPicker presents its list inside the ActionTray overlay, an organism
    // filed under templates.
    except: ['./ActionTray/ActionTray.tsx', './ActionTray/types.ts'],
    message:
      'A molecule composes atoms. Importing a template inverts the composition order — move the consumer up to organisms/, or the dependency down. See src/components/atoms/README.md.',
  },
  {
    target: './src/components/molecules/**',
    from: './src/components/organisms',
    message:
      'A molecule composes atoms. Importing an organism inverts the composition order — move the consumer up to organisms/. See src/components/atoms/README.md.',
  },

  // ── One header: the templates ──
  {
    target: [
      './src/*',
      './src/!(components)/**',
      './src/components/*',
      './src/components/!(templates)/**',
    ],
    from: './src/components/organisms/Header.tsx',
    message:
      "Only the templates render the Header organism: a screen's header comes from `Screen` (or a preset over it), a sheet's from `SheetHeader`. See docs/ui-layer.md.",
  },
  // ── A screen's back control is its scaffold's ──
  // The rule skips an import it cannot resolve, so this holds from the day
  // `BackButton` exists.
  {
    target: './src/features/**/*.tsx',
    from: './src/components/atoms/BackButton{,.*,/**}',
    message:
      'A screen takes its back control from its scaffold: `SubScreen` for a pushed screen, `Screen` with `header.back` for one whose back does something else. See docs/ui-layer.md.',
  },
];

// ── Layers ──
//
// `core` for every src file `tsconfig.core.json` includes
// (`scripts/lib/layers.js`), `mobile` for every other.
// Matched by PATH: a file category makes a file known to
// `boundaries/no-unknown-files`, which must count only elements and the
// registries. `docs/architecture.md` § Layers.
/** Every path outside the core; an unknown local (outside src) is never checked. */
const OUTSIDE_CORE = `!{${CORE_PATTERNS.join(',')}}`;

/** Every file category: a file takes each whose pattern it matches. */
const BOUNDARY_FILES = REGISTRY_FILES;

// ── The launch path ──
//
// `index.js` imports `i18n/config` before the first frame, and with it the
// static registry and every static manifest. The path imports only itself, a
// type included, so a module a later consumer needs never rides it: that
// consumer reads its own registry. `docs/architecture.md` § Five registries.
const LAUNCH_PATH = [
  'src/i18n/{config,featureLocales,localeTypes}.ts',
  'src/i18n/locales/**',
  'src/features/{registry.static,staticTypes}.ts',
  'src/features/*/manifest.static.ts',
  'src/features/*/locales/**',
  'src/features/notifications/domain/notificationCategory.ts',
  'src/config/{appConfig,featureFlags}.ts',
];

// No `dependency.kind`: a type import ties core to mobile as surely as a value.
const LAYER_POLICIES = [
  {
    from: { file: { path: CORE_PATTERNS } },
    disallow: {
      to: { module: { origin: 'local' }, file: { path: OUTSIDE_CORE } },
    },
    message:
      'Core code runs without React Native and imports only core. Reach the device through a port in src/platform/, or move this file to the mobile layer. See docs/architecture.md § Layers.',
  },
  {
    from: { file: { path: CORE_PATTERNS } },
    disallow: {
      to: {
        module: {
          origin: 'external',
          source: `!{${CORE_EXTERNALS.join(',')}}`,
        },
      },
    },
    message:
      'Core code imports only external modules that run without React Native (CORE_EXTERNALS in scripts/lib/layers.js). Reach the device through a port in src/platform/.',
  },
  // `origin: 'core'` is the plugin's name for Node's built-ins, `node:` or not.
  {
    from: { file: { path: CORE_PATTERNS } },
    disallow: { to: { module: { origin: 'core' } } },
    message:
      'Core code runs without Node, so it imports no Node built-in (fs, crypto, path, …). Reach the host through a port in src/platform/.',
  },
  // A write is a core hook's, so it behaves the same under every host.
  {
    from: { file: { path: OUTSIDE_CORE } },
    disallow: {
      to: { module: { source: '@apollo/client' } },
      dependency: { specifiers: 'useMutation' },
    },
    message:
      "A write is issued by a core hook — its feature's hooks/, or an entity's data module — so it behaves the same under every host and runs with no device. A screen, component or the hook beside them calls one; it does not import `useMutation`. See docs/architecture.md § Layers.",
  },
  {
    from: { file: { path: LAUNCH_PATH } },
    disallow: {
      to: {
        module: { origin: 'local' },
        file: { path: `!{${LAUNCH_PATH.join(',')}}` },
      },
    },
    message:
      "i18n init loads this file before the first frame, and with it everything it imports, so the launch path imports only itself (LAUNCH_PATH in eslint/boundaries.js). What a later consumer needs goes on that consumer's registry (registry.cache.ts, registry.data.ts, registry.feed.ts), not on a static manifest. See docs/architecture.md § Five registries.",
  },
  {
    from: { file: { path: LAUNCH_PATH } },
    disallow: { to: { module: { source: 'react' } } },
    message:
      "The launch path loads no React: a static manifest declares strings and copy, and a screen or a hook is registered on its feature's manifest.ts. See docs/architecture.md § Five registries.",
  },
];

const restrictedGlobals = (names, message) =>
  names.map(name => ({ name, message }));

const CORE_RESTRICTED_GLOBALS = [
  // Globals one host has and another lacks; `globalThis` is the portable spelling.
  ...restrictedGlobals(
    [
      'window',
      'document',
      'navigator',
      'localStorage',
      'sessionStorage',
      'location',
      'alert',
      'confirm',
      'global',
    ],
    'Core code runs in every host. Use `globalThis`, or reach the host through a port in src/platform/.',
  ),
  // React Native and most browsers have them; Safari and node do not.
  ...restrictedGlobals(
    ['requestIdleCallback', 'cancelIdleCallback'],
    'Safari and node have no idle callbacks. Use `scheduleIdle` from #utils/scheduleIdle.',
  ),
  // Node's own globals, which React Native does not have.
  ...restrictedGlobals(
    ['process', 'Buffer', 'setImmediate', '__dirname', '__filename', 'require'],
    'Core code runs without Node. Read build values through the `environment` port, and import modules with `import`.',
  ),
];

module.exports = {
  BOUNDARY_ZONES,
  COLOCATED_DATA_HOOKS,
  BOUNDARY_ELEMENTS,
  BOUNDARY_POLICIES,
  FEATURE_ORDER,
  featureOrderPolicies,
  ONE_DOOR_POLICIES,
  BOUNDARY_FILES,
  LAYER_POLICIES,
  CORE_RESTRICTED_GLOBALS,
  CORE_PATTERNS,
};
