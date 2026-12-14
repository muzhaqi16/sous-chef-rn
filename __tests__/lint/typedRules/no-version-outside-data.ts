import { testTypedRule } from '#/test-utils/eslintRuleTester';

// `lockTyped` skips a `version` no number can be: a device's, an app's, a
// schema's. The lock is a number, so one that can be stays reported.
const lockTyped = [{ lockTyped: true }];

// Declared through `Record`, so no declaration here is a `version` of its own.
const DECLARED = `
declare const device: Record<'version', string>;
declare const meal: Record<'id', string> & Record<'version', number>;
declare const held: Partial<Record<'version', number | null>>;
declare const loose: any;
declare function save(input: object): void;
`;

const code = (body: string) => `${DECLARED}${body}\n`;

testTypedRule('no-version-outside-data', {
  valid: [
    ...[
      'const v = device.version;',
      "const info = { name: 'app', version: '4.9.0' };",
      'type Build = { version: string };',
      'interface Build { version: `${number}.${number}` }',
    ].map(body => ({ code: code(body), options: lockTyped })),
  ],
  invalid: [
    // Off by default: every `version` is the lock.
    { code: code('const v = device.version;'), errors: ['version'] },
    ...[
      'const v = meal.version;',
      'const v = held.version;',
      'const v = loose.version;',
      'save({ id: meal.id, version: meal.version });',
      'type Props = { version: number };',
      'const { version } = meal;',
    ].map(body => ({
      code: code(body),
      options: lockTyped,
      errors: body.includes('version: meal.version')
        ? ['version', 'version']
        : ['version'],
    })),
  ],
});
