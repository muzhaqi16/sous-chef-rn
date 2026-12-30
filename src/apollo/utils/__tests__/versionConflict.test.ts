import { isVersionConflictCode } from '../versionConflict';

it.each([
  ['VERSION_CONFLICT', true],
  // A refusal on state (already completed, already a member) is no stale row.
  ['CONFLICT', false],
  [undefined, false],
])('reads the code %s as a row changed elsewhere: %s', (code, isConflict) => {
  expect(isVersionConflictCode(code)).toBe(isConflict);
});
