# Contributing to Sous Chef

Thanks for your interest in contributing! Bug reports, fixes, and feature
contributions are all welcome. Please read the contribution terms below
before submitting a pull request — they explain how the project's
noncommercial license and your contribution rights fit together.

## Contribution Terms

This project is licensed to the public under the
[PolyForm Noncommercial License 1.0.0](LICENSE.md). To keep the project
maintainable and allow the maintainer to distribute the app (including
commercially, e.g. on app stores) without needing per-contributor
permission, contributions are accepted under the following terms.

By submitting a contribution to this repository (a pull request, patch, or
code suggested in an issue), you agree that:

1. **You license your contribution to the project maintainer
   (Artan Muzhaqi) under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0)** —
   permitting use, modification, distribution, and sublicensing for any
   purpose, including commercial distribution and future relicensing of the
   project.
2. **Your contribution is licensed to the public** as part of this project
   under the PolyForm Noncommercial License 1.0.0.
3. **You have the right to submit the contribution** — it is your original
   work, or you have sufficient rights to submit it under these terms.

You keep the copyright to your contribution; these are licenses, not a
copyright transfer. If you can't or don't want to agree to these terms,
please open an issue describing the change instead of submitting code.

## Getting Started

### Prerequisites

- Node.js `^24.22.1` (`engines` in `package.json`)
- React Native development environment for
  [Android](https://reactnative.dev/docs/set-up-your-environment?platform=android)
  and/or [iOS](https://reactnative.dev/docs/set-up-your-environment?platform=ios)
  (iOS requires macOS with Xcode and CocoaPods)

### Setup

```bash
git clone https://github.com/muzhaqi16/sous-chef-rn.git
cd sous-chef-rn
npm install            # also generates src/config/env.generated.ts
cp .env.example .env   # then fill in your values (see comments in .env.example)
npm run codegen        # generate GraphQL types from the schema
```

The app talks to a GraphQL backend (`API_URL` in your `.env`). Without a
backend you can still build, typecheck, lint, and run the unit test suite.

### Running the app

```bash
npm start          # Metro bundler
npm run android    # build + run on Android device/emulator
npm run ios        # build + run on iOS simulator (macOS only)
```

## Development Workflow

### After changing `.graphql` files or when the schema changes

```bash
npm run codegen
```

Of codegen's output, only `src/graphql/generated/schema.graphql` is
committed; the `*.generated.ts` files are gitignored and rebuilt. The pre-push
hook runs codegen and fails if the committed schema is stale.

### Before opening a PR

```bash
npm run typecheck   # TypeScript, app + tests
npm run lint        # ESLint (also validates .graphql operations against the schema)
npm test            # Jest unit tests
```

All three must pass — the same checks run in CI on every pull request.

### Git hooks (installed automatically via husky)

- **pre-commit** — lint-staged (ESLint, Prettier and related Jest tests on
  staged files), then the sub-second whole-tree checks: i18n keys, version
  sync, startup origin, launch-arg auth.
- **commit-msg** — commit messages must follow
  [Conventional Commits](https://www.conventionalcommits.org/) (e.g.
  `fix: correct pantry item sort order`, `feat(recipes): add review sheet`).
- **pre-push** — typecheck, compiler bailouts, dead modules and import
  cycles in parallel, then a codegen drift check.
  Skipped for a tag-only push.

Never bypass a hook (`--no-verify`, `HUSKY=0`). The full matrix and what each
gate protects: `docs/development.md` § Git hooks.

## Pull Request Guidelines

- Target the `main` branch.
- Keep PRs focused — one fix or feature per PR.
- Follow the existing code conventions. The rules lint holds are catalogued in
  `docs/rules/README.md`, each with what to use instead; the rules review
  holds are in `.claude/rules/<area>.md`, one file per code area, and
  `CLAUDE.md` keeps the few every change needs. Claude Code loads the area
  files only in a folder it trusts or one inside it: start `claude` once in a
  new clone and accept the trust prompt. `npm run lint` must pass with zero
  warnings. A disable comment names its rules and says why (`-- reason`),
  never a `react-hooks` rule; a set of files is exempted in
  `eslint/project.js`.
- Add or update tests for behavior changes. A test asserts what the person
  sees, what a hook returns or what the server received:
  `docs/development.md` § Testing.
- CI runs typecheck, lint, unit tests, the whole-tree gates and a dependency
  audit on every PR. E2E (Detox) suites
  run on the maintainer's infrastructure; workflow runs on PRs from forks
  require maintainer approval, so they may start with a delay.

## Reporting Issues

- Search existing issues first.
- For bugs, include: platform (Android/iOS), device or emulator, steps to
  reproduce, and expected vs. actual behavior.
- For security issues, please use GitHub's private vulnerability reporting
  instead of a public issue.
