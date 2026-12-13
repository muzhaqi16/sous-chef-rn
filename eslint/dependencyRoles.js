/**
 * The dependency rule's roles, by folder (`docs/architecture.md`
 * § Dependency rule), and the scope each `sous-chef/*` import rule runs on.
 * A file takes the FIRST role whose globs match it, so it never has two, and
 * `support`, last, takes every file no other role claims, so it never has none.
 *
 * Globs follow ESLint's flat config (minimatch), with `ignores` beside them.
 */

const GENERATED = 'src/**/*.generated.ts';
const VIEW_MODELS_BESIDE_UI = [
  'src/features/*/{screens,components,ui,context}/**/use*.{ts,tsx}',
  'src/components/**/use*.{ts,tsx}',
  'src/screens/**/use*.{ts,tsx}',
];

/** @type {Record<string, { files: string[], ignores?: string[] }>} In precedence order. */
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
    ignores: ['src/config/**'],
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
  viewModel: {
    files: [
      'src/features/*/hooks/**',
      'src/hooks/**',
      ...VIEW_MODELS_BESIDE_UI,
    ],
  },
  presentation: {
    files: [
      'src/features/*/{screens,components,ui,context}/**',
      'src/components/**',
      'src/screens/**',
    ],
  },
  // Helpers, types, copy, theme, navigation: and a folder no role above
  // names, held to support's bans until it is given one.
  support: { files: ['src/**'] },
};

const sourceGlob = glob => (glob.endsWith('**') ? `${glob}/*.{ts,tsx}` : glob);

/** A role's ESLint `files` and `ignores`: every earlier role's files are ignored. */
const roleScope = role => {
  const names = Object.keys(ROLES);
  const earlier = names.slice(0, names.indexOf(role));
  return {
    files: ROLES[role].files.map(sourceGlob),
    ignores: [
      ...(ROLES[role].ignores ?? []),
      ...earlier.flatMap(name => ROLES[name].files),
    ],
  };
};

module.exports = { ROLES, VIEW_MODELS_BESIDE_UI, roleScope };
