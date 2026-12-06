import { testRule } from '#/test-utils/eslintRuleTester';

// `computed` also reads `meal['version']` and `{ ['version']: 3 }`.
const computed = [{ computed: true }];

testRule('no-version-outside-data', {
  valid: [
    'const v = Platform.Version;',
    'const { id } = meal;',
    'save({ id: meal.id });',
    'const all = process.versions;',
    // Off until the config sets `computed`.
    "const v = meal['version'];",
    { code: "const v = meal['versions'];", options: computed },
    { code: 'const v = meal[key];', options: computed },
  ],
  invalid: [
    { code: 'const v = meal.version;', errors: ['version'] },
    { code: 'save({ id, version: 3 });', errors: ['version'] },
    { code: 'const { version } = meal;', errors: ['version'] },
    { code: 'type Props = { version: number };', errors: ['version'] },
    { code: 'interface Props { version: number }', errors: ['version'] },
    {
      code: "const v = meal['version'];",
      options: computed,
      errors: ['version'],
    },
    {
      code: 'const v = meal[`version`];',
      options: computed,
      errors: ['version'],
    },
    {
      code: "save({ id, ['version']: 3 });",
      options: computed,
      errors: ['version'],
    },
    // `lockTyped` reads types: without a program every `version` is the lock.
    {
      code: 'const v = DeviceInfo.version;',
      options: [{ lockTyped: true }],
      errors: ['version'],
    },
  ],
});
