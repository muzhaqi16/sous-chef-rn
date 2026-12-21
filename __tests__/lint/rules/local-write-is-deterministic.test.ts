import { testRule } from '#/test-utils/eslintRuleTester';

const runsInApply = [{ runsInApply: true }];

testRule('local-write-is-deterministic', {
  valid: [
    'export const rows = { capture: () => ({ now: new Date().toISOString(), today: todayKey() }) };',
    'export const rows = { apply: (edit, { inputs }) => edit.patch(TABLE, inputs.id, { at: inputs.now }) };',
    'const later = () => new Date(); export const rows = { apply: () => {} };',
    // Runs once, as the answer lands.
    'export const rows = { commit: () => [{ table: "t", row: { at: Date.now() } }] };',
    "import { viewerId } from '#store/accessors'; export const rows = { capture: () => ({ by: viewerId() }) };",
    // The write's own input, under an accessor's name.
    "import { viewerId } from '#store/accessors'; export const rows = { capture: () => ({ viewerId: viewerId() }), apply: (edit, { inputs: { viewerId } }) => edit.remove(TABLE, viewerId) };",
    // The stores a household shops at, not the app's.
    "import { heldStoreOf } from '#entities/store/heldStores'; export const rows = { apply: edit => heldStoreOf(edit) };",
    // Outside a helper module, only a function that takes the edit is one.
    'const read = (from: RowRead) => todayKey();',
    {
      code: 'export const move = (edit: ListEdit, today: string) => edit.patch(TABLE, "1", { today });',
      options: runsInApply,
    },
  ],
  invalid: [
    ...[
      'export const rows = { apply: () => new Date() };',
      'export const rows = { apply: () => Date.now() };',
      'export const rows = { apply: () => generateEntityId() };',
      'export const rows = { apply: () => todayKey() };',
      "import { useStore } from '#store'; export const rows = { apply: () => useStore.getState() };",
      "import { viewerId } from '#store/accessors'; export const rows = { apply: edit => edit.remove(TABLE, viewerId()) };",
      "import { selectedHomeId as homeId } from '#store/accessors'; export const rows = { apply: () => homeId() };",
      "import { draftOf } from '#features/receipts/store/receiptDraftStore'; export const rows = { apply: () => draftOf() };",
      'export const rows = { apply(edit) { edit.put(TABLE, { at: new Date() }); } };',
      // A function `apply` hands its edit to runs as often.
      'const addTo = (edit: RowEdit, id: string) => edit.patch(TABLE, id, { at: todayKey() });',
      'function addTo(edit: RowEdit) { edit.put(TABLE, { id: generateEntityId() }); }',
    ].map(code => ({ code, errors: ['outsideInput'] })),
    {
      code: 'export const isOld = (row: Row) => row.day < todayKey();',
      options: runsInApply,
      errors: ['outsideInput'],
    },
  ],
});
