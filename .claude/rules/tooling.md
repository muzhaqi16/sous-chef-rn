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

- `docs/README.md` indexes every doc.
- Every doc, and every comment, states only the current state: no dated entries, superseded decisions, review-finding numbers, plans or to-dos. Git holds the history; an issue holds the plan.
- One list of source roots (`scripts/lib/sourceRoots.js`): a new scanner takes its roots from there; `src` is also written into `knip.json`, the madge command, the lint-staged globs, `eslint/dependencyRoles.js` and `scripts/lib/layers.js`, so a host's root is added there too.
- Aliases are added only in `tsconfig.json` `paths`; each top-level `src/` folder is `#<name>`.
- Unistyles runs through `withUnistylesConfig`, outermost in `metro.config.js`, with no Babel plugin (having both throws); a config change needs `--reset-cache`. (react-native-unistyles 3.9.1)
- The CI codegen cache key (`cache-codegen` `hashFiles` in `.github/actions/setup-deps/action.yml`) covers every codegen input: each module a generator loads, the documents, the schema and the plugin versions.
- A new Jest project excludes test files from coverage and bounds its `roots`; after any project change, check `npm test -- --coverage` and `perf:stability`. (jest 29.7.0, reassure)
- Probe a lint rule with `npx eslint --stdin --stdin-filename <an existing file>`, writing nothing to the checkout; the type-aware parser needs the file to exist.
- Test an `.npmrc` change on the npm that `engines.node` (`package.json`) brings, with an empty cache.
- Update `docs/flashlist-performance-analysis.md` rather than start a new FlashList performance doc.
- A Worklets version-mismatch red screen after an upgrade is stale build state: restart Metro with `--reset-cache`, delete `android/app/.cxx` and `android/app/build`, then `run-android --no-packager`; one that survives a clean rebuild is the library. (react-native-worklets 0.14.1)
- Under R8 optimize, a `-keep class X` with no members does not keep a class built by reflection: check a release dex with `dexdump` and read the crash buffer on a `localRelease` launch. (R8, AGP 9)
- `AppTheme` sets `android:useBoundsForWidth` to `false` and `<application>` applies `@style/AppTheme`: without it, on Android 15+ a multi-line `TextInput` can wrap to a line React Native didn't measure, and one scrolls out of view. `Text` opts out itself. (react-native 0.88.2; seen on an Android 16 emulator)
