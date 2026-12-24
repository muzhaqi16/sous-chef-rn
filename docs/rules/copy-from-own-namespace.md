# `sous-chef/copy-from-own-namespace`

A feature reads its own copy and the shared copy, never another feature's.

## Reports

- In `src/features/<name>/`, a namespace other than `<name>` and `common`.
- Everywhere else in `src/`, a namespace other than `common`.

Read on `useTranslation('…')`, `translateIn('…')`, `isTranslationKey(key, '…')`, `TranslationKey<'…'>`, `TranslateFn<'…'>`, `Translate<'…'>` and `KeyUnder<'prefix', '…'>`.

## Use instead

- Copy two features read: move it to `src/i18n/locales/`, in all four locales, and read it by its plain key.
- Copy only this feature reads: move it to the feature's own `locales/`.
- A helper that words its feature's copy: export a hook that binds its own `t` (`useToDisplayItems`), so the caller passes none.
- A shared component: take the translated text from the caller.

## Why

The types refuse a key the named namespace lacks, so naming another feature's is the one way left to read its copy, and an edit there would then change this feature's screen. A custom rule rather than `no-restricted-syntax`: the allowed name depends on the file's folder, and that rule's options are replaced, not merged, so a block per feature would have to be composed with every scope a feature's files already fall under.

## Exempt

Enabled for production `src/**/*.{ts,tsx}`. A test may name the feature whose copy a screen it renders shows. A namespace held in a variable is not read.

Source: [`eslint/plugin/rules/copy-from-own-namespace.js`](../../eslint/plugin/rules/copy-from-own-namespace.js) · spec: [`__tests__/lint/rules/copy-from-own-namespace.test.ts`](../../__tests__/lint/rules/copy-from-own-namespace.test.ts)
