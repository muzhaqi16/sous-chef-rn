/**
 * The dependency rule's roles, by folder (`docs/architecture.md`
 * § Dependency rule). Every production file in `src/` has exactly one
 * (`dependencyRoles.test.ts`), so a new folder is placed the day it exists and
 * each `sous-chef/*` import rule runs on the role it guards.
 *
 * Globs follow ESLint's flat config (minimatch), with `ignores` beside them.
 */

const GENERATED = 'src/**/*.generated.ts';
const VIEW_MODELS_BESIDE_UI = [
  'src/features/*/{screens,components,ui,context}/**/use*.{ts,tsx}',
  'src/components/**/use*.{ts,tsx}',
  'src/screens/**/use*.{ts,tsx}',
];

/** @type {Record<string, { files: string[], ignores?: string[] }>} */
const ROLES = {
  // Pure rules and the app's types; imports no framework.
  domain: {
    files: [
      'src/domain/**',
      'src/entities/*/domain/**',
      'src/features/*/domain/**',
    ],
  },
  // Storage and transport: the replica, Apollo, GraphQL documents, an
  // entity's data module, a feature's offline/cache/graphql, generated files.
  dataLayer: {
    files: [
      'src/{replica,apollo,graphql}/**',
      'src/entities/**',
      'src/features/*/{offline,cache,graphql}/**',
      'src/hooks/{data,apollo}/**',
      GENERATED,
    ],
    // `env.generated.ts` is configuration, not a transport type.
    ignores: ['src/entities/*/domain/**', 'src/config/**'],
  },
  // Local state: Zustand stays here (`store-access`); a store exports named
  // hooks and accessors over the app's types.
  store: { files: ['src/store/**', 'src/features/*/store/**'] },
  // The device side of a port, and the services the core and hosts call.
  adapter: { files: ['src/native/**', 'src/services/**'] },
  // The ports the core reaches the device through.
  port: { files: ['src/platform/**'] },
  // What starts and wires the app: the only code that may import anything.
  compositionRoot: {
    files: [
      'src/app/**',
      'src/bootstrap/**',
      'src/features/*/{manifest,manifest.static,pushCopy}.ts',
      'src/features/{registry,registry.static,registry.cache,registry.data,registry.feed}.ts',
    ],
  },
  presentation: {
    files: [
      'src/features/*/{screens,components,ui,context}/**',
      'src/components/**',
      'src/screens/**',
    ],
    ignores: [...VIEW_MODELS_BESIDE_UI, GENERATED],
  },
  viewModel: {
    files: [
      'src/features/*/hooks/**',
      'src/hooks/**',
      ...VIEW_MODELS_BESIDE_UI,
    ],
    ignores: ['src/hooks/{data,apollo}/**', GENERATED],
  },
  // Neither of the above: helpers, types, copy, theme, navigation.
  support: {
    files: [
      'src/{utils,types,constants,context,navigation,config,i18n,styles,theme,assets}/**',
      'src/features/*/{utils,locales,constants}/**',
      'src/features/*/{types,testIDs}.ts',
      'src/features/{types,staticTypes}.ts',
    ],
  },
};

/** The `.{ts,tsx}` globs of a role, for an ESLint `files` entry. */
const sourceGlobs = role =>
  ROLES[role].files.map(glob =>
    glob.endsWith('**') ? `${glob}/*.{ts,tsx}` : glob,
  );

module.exports = { ROLES, VIEW_MODELS_BESIDE_UI, sourceGlobs };
