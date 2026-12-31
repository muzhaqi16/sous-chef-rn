# `sous-chef/phone-folder-needs-phone`

A `.ts` file in a feature's `screens/`, `components/` or `ui/` needs something of the phone.

## Reports

- This needs nothing of the phone: move it to `domain/`, `utils/` or `hooks/`.

A file is reported when everything it imports is core (`scripts/lib/layers.js` § `layerOf`) or a package the core may use (`CORE_EXTERNALS`).

## Use instead

The feature's `domain/` for a decision, `utils/` for its words and form config, `hooks/` for a read or a save of several steps (`docs/architecture.md` § Feature modules).

## Why

A file's layer is its folder, so a rule or a data hook left beside a component is the phone's alone: another host cannot use it, and the `core-portability` Jest project never loads it. Moving it changes nothing but its path.

A rule of its own because no installed tool can say it: a boundaries policy judges each import alone, and this asks that at least one be the phone's. It reads each import's path and no other file, so `eslint --cache` stays right.

It reads `.ts` files only. Logic written inside a component is for review: `.claude/rules/ui.md` has the question that decides it.

## Exempt

Tests, mocks and a React context (`*Context.ts`), which wires the phone's views together.

Source: [`eslint/plugin/rules/phone-folder-needs-phone.js`](../../eslint/plugin/rules/phone-folder-needs-phone.js) · spec: [`__tests__/lint/rules/phone-folder-needs-phone.test.ts`](../../__tests__/lint/rules/phone-folder-needs-phone.test.ts)
