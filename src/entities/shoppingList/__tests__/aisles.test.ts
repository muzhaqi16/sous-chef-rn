import { StoreDepartment } from '#graphql/generated/schemaTypes';
import { AISLES } from '../domain/aisle';

// A line's department reaches the app as its aisle as it stands.
it('knows every department the server names as an aisle, and no other', () => {
  expect([...AISLES].sort()).toEqual(Object.values(StoreDepartment).sort());
});
