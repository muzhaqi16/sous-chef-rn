import { testRule } from '#/test-utils/eslintRuleTester';

testRule('no-version-outside-data', {
  valid: [
    'const v = Platform.Version;',
    'const { id } = meal;',
    'save({ id: meal.id });',
    'const all = process.versions;',
  ],
  invalid: [
    { code: 'const v = meal.version;', errors: ['version'] },
    { code: 'save({ id, version: 3 });', errors: ['version'] },
    { code: 'const { version } = meal;', errors: ['version'] },
    { code: 'type Props = { version: number };', errors: ['version'] },
    { code: 'interface Props { version: number }', errors: ['version'] },
  ],
});
