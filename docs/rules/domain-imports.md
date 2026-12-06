# `sous-chef/domain-imports`

A domain module imports only domain and pure helpers, and no framework, storage or transport library.

## Reports

- A domain module never imports a generated file or GraphQL module: write the type in `domain/` under the app's name, and let the data layer map the generated one to it.
- A domain module imports only domain (`src/domain/`, a feature's or entity's `domain/`), `src/types`, `src/constants` and `src/i18n/types`. A pure helper it needs lives in `domain/`; a formatter that reads i18n or the device stays outside and takes the domain's values; what a rule needs from the store, a port or the data layer arrives as an argument.
- A domain module imports no framework, storage or transport library: it is plain TypeScript, tested without rendering, a database or a network.
- With `allowlist`: A domain module imports only the pure libraries `domain-imports` lists. Another one needs a reason it runs anywhere: add it to the list in `eslint/plugin/rules/domain-imports.js`.

## Use instead

The app's own types and pure rules in `domain/`; what a rule needs from the store, a port or the data layer arrives as an argument.

## Why

The domain is the centre of the dependency rule (`docs/architecture.md` § Dependency rule): everything else may import it, and it imports nothing that a swap of storage, transport or framework would change. A pure utility library (`date-fns`) is allowed. `src/utils` is not: it mixes pure helpers with formatters that import generated types, i18n and the device's locale, and an import cannot show which a module is, so a pure helper the domain needs moves into `domain/`. Its own rule ID rather than a `no-restricted-imports` or boundaries entry: bulk suppressions count findings per rule ID, so a shared ID would let a fixed finding hide a new one.

## Options

Off unless the config sets it.

- `allowlist`: refuses every library but the pure ones the rule lists (`date-fns`, `fraction.js`, `uuid`, `@paralleldrive/cuid2`, `js-sha256`, `chroma-js`, `@muzhaqi16/receipt-rules`), instead of only the frameworks, storage and transport libraries it names. A library the list lacks (`yup`, `immer`, `node:fs`) is added to it in the rule, with the reason it runs anywhere.

## Exempt

Enabled for production files in `src/domain/`, a feature's `domain/` and an entity's `domain/`. Findings older than the rule are in `eslint-suppressions.json` (`docs/development.md` § Bulk suppressions).

Source: [`eslint/plugin/rules/domain-imports.js`](../../eslint/plugin/rules/domain-imports.js) · spec: [`__tests__/lint/rules/domain-imports.test.ts`](../../__tests__/lint/rules/domain-imports.test.ts)
