# `sous-chef/domain-imports`

A domain module imports only domain and pure helpers, and no framework, storage or transport library.

## Reports

- A domain module never imports a generated file or GraphQL module: write the type in `domain/` under the app's name, and let the data layer map the generated one to it.
- A domain module imports only domain (`src/domain/`, a feature's or entity's `domain/`), `src/types`, `src/constants`, `src/utils` and `src/i18n/types`. Take what the rule needs as an argument instead of reaching the store, a port or the data layer.
- A domain module imports no framework, storage or transport library: it is plain TypeScript, tested without rendering, a database or a network.

## Use instead

The app's own types and pure rules in `domain/`; what a rule needs from the store, a port or the data layer arrives as an argument.

## Why

The domain is the centre of the dependency rule (`docs/architecture.md` § Dependency rule): everything else may import it, and it imports nothing that a swap of storage, transport or framework would change. A pure utility library (`date-fns`) is allowed. Its own rule ID rather than a `no-restricted-imports` or boundaries entry: bulk suppressions count findings per rule ID, so a shared ID would let a fixed finding hide a new one.

## Exempt

Enabled for production files in `src/domain/`, a feature's `domain/` and an entity's `domain/`. Findings older than the rule are in `eslint-suppressions.json` (`docs/development.md` § Bulk suppressions).

Source: [`eslint/plugin/rules/domain-imports.js`](../../eslint/plugin/rules/domain-imports.js) · spec: [`__tests__/lint/rules/domain-imports.test.ts`](../../__tests__/lint/rules/domain-imports.test.ts)
