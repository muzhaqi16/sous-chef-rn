import { testRule } from '#/test-utils/eslintRuleTester';

testRule('local-write-is-deterministic', {
  valid: [
    'export const rows = { capture: () => ({ now: new Date().toISOString() }) };',
    'export const rows = { apply: (edit, { inputs }) => edit.patch(TABLE, inputs.id, { at: inputs.now }) };',
    'const later = () => new Date(); export const rows = { apply: () => {} };',
    // Runs once, as the answer lands.
    'export const rows = { commit: () => [{ table: "t", row: { at: Date.now() } }] };',
  ],
  invalid: [
    {
      code: 'export const rows = { apply: () => new Date() };',
      errors: ['outsideInput'],
    },
    {
      code: 'export const rows = { apply: () => Date.now() };',
      errors: ['outsideInput'],
    },
    {
      code: 'export const rows = { apply: () => generateEntityId() };',
      errors: ['outsideInput'],
    },
    {
      code: 'export const rows = { apply: () => useStore.getState() };',
      errors: ['outsideInput'],
    },
    {
      code: 'export const rows = { apply(edit) { edit.put(TABLE, { at: new Date() }); } };',
      errors: ['outsideInput'],
    },
  ],
});
