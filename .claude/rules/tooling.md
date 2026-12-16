---
paths:
  - 'android/**'
  - 'ios/**'
  - '.github/**'
  - 'scripts/**'
  - 'eslint/**'
  - 'codegen.ts'
  - 'docs/**'
  - '*.config.js'
  - 'src/**/README.md'
---

# Build, CI, lint config, docs

Review rules. Quality gates and hooks: `docs/development.md` § Quality gates.

- `docs/README.md` indexes every doc. `choice`
- A decision record (`docs/*-decision.md`) keeps its history, as an architecture decision record does: a changed decision is a dated entry that names what it supersedes, and the earlier entry stays. Every other doc, and every comment, states only the current state. `choice`
- One list of source roots (`scripts/lib/sourceRoots.js`): a new scanner takes its roots from there; `src` is also written into `knip.json`, the madge command, the lint-staged globs, `eslint/dependencyRoles.js` and `scripts/lib/layers.js`, so a host's root is added there too. `choice`
- Aliases are added only in `tsconfig.json` `paths`; each top-level `src/` folder is `#<name>`. `choice`
- Unistyles runs through `withUnistylesConfig`, outermost in `metro.config.js`, with no Babel plugin (having both throws); a config change needs `--reset-cache`. `fact` (react-native-unistyles 3.9.1; no probe)
- The CI codegen cache key (`cache-codegen` `hashFiles` in `.github/actions/setup-deps/action.yml`) covers every codegen input: each module a generator loads, the documents, the schema and the plugin versions. `choice`
- A new Jest project excludes test files from coverage and bounds its `roots`; after any project change, check `npm test -- --coverage` and `perf:stability`. `fact` (jest 29.7.0, reassure; no probe)
- Probe a lint rule with `npx eslint --stdin --stdin-filename <an existing file>`, writing nothing to the checkout; the type-aware parser needs the file to exist. `choice`
- `.npmrc` uses `${NODE_AUTH_TOKEN}`, never `${VAR?}`, which npm 10 sends literally; test an `.npmrc` change on npm 10 with an empty cache. `fact` (npm 10; no probe)
- Update `docs/flashlist-performance-analysis.md` rather than start a new FlashList performance doc. `choice`
- A Worklets version-mismatch red screen after an upgrade is stale build state: restart Metro with `--reset-cache`, delete `android/app/.cxx` and `android/app/build`, then `run-android --no-packager`; one that survives a clean rebuild is the library. `fact` (react-native-worklets 0.14.1; no probe)
- Under R8 optimize, a `-keep class X` with no members does not keep a class built by reflection: check a release dex with `dexdump` and read the crash buffer on a `localRelease` launch. `fact` (R8, AGP 9; no probe)
- `AppTheme` sets `android:useBoundsForWidth` to `false` and `<application>` applies `@style/AppTheme`, until React Native opts out itself (react-native#58280); the symptom shows only on Android 15+. `fact` (react-native 0.88.2; no probe, device)
