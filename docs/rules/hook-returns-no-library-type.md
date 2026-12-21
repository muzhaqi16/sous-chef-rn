# `sous-chef/hook-returns-no-library-type`

A feature hook hands a screen no library type.

## Reports

An exported `use*` in a feature's `hooks/`, a hook beside a component, a kit hook or an entity's data module whose return type is a type `@apollo/client` declares, or holds one: in a property of the result or of what that property holds, in an array or a promise, or in what a function it hands back takes or answers.

A type is matched by the package that declares it, so a type Apollo adds or renames is reported with no list to update. The checker resolves the real return type, so an inferred one is reported as readily as an annotated one.

## Why

The import boundary keeps the data layer out of what renders. This is its other half: a hook can hold the client correctly and still hand a screen an `ErrorLike` or a whole result object. The screen is then coupled to Apollo **by type while importing nothing**, so no import rule can see it — and the next Apollo major reaches the screen rather than stopping at the hook.

## Use instead

Plain values and callbacks:

- a boolean, or a resolved message (`localizedErrorMessage(err, fallback)`), rather than an `ErrorLike`
- a boolean rather than a `NetworkStatus`
- a `RefreshOutcome` (`src/utils/refreshOutcome.ts`) rather than what `refetch` resolves to
- what `settleMutation` settled (`applied | queued | failed`) rather than a result object

## Exempt

Tests, `__mocks__` and generated files. A hook that is not exported cannot reach a screen and is not reported.

Source: [`eslint/plugin/rules/hook-returns-no-library-type.js`](../../eslint/plugin/rules/hook-returns-no-library-type.js) · spec: [`__tests__/lint/typedRules/hook-returns-no-library-type.ts`](../../__tests__/lint/typedRules/hook-returns-no-library-type.ts)
