import { testTypedRule } from '#/test-utils/eslintRuleTester';

const GENERATED = `
import type { Maybe, UnitType as SchemaUnit } from './src/graphql/generated/schemaTypes';
import type { PantryItemBatchRow } from './src/entities/pantryItem/pantryRows.generated';
import type { UnitType } from './src/domain/measure';
declare const row: PantryItemBatchRow;
`;

const code = (body: string) => `${GENERATED}${body}\n`;

testTypedRule('exposes-no-generated-type', {
  valid: [
    // The app's own types, however deep.
    code(
      'export const usePantryBatch = (id: string): { id: string; unit: UnitType; amounts: readonly number[] } | null => ({ id, unit: "COUNT", amounts: [] });',
    ),
    code(
      'export function BatchRow(props: { unit: UnitType; onPress: (id: string) => void }) {\n  return props.unit;\n}',
    ),
    // Not exported: the data layer maps generated types internally.
    code(
      'const toBatch = (r: PantryItemBatchRow) => ({ id: r.id });\nexport const useBatch = () => toBatch(row);',
    ),
    // A scalar the mapping produced carries no generated name.
    code('export const useBatchId = (): string => row.id;'),
  ],
  invalid: [
    {
      // A hook handing back a row, with no import of it in sight of a caller.
      code: code('export const useBatch = () => row;'),
      errors: ['returns'],
    },
    {
      code: code(
        'export const useBatches = (): { batches: readonly PantryItemBatchRow[] } => ({ batches: [row] });',
      ),
      errors: ['returns'],
    },
    {
      // The alias survives a union with null.
      code: code('export const useUnit = (): SchemaUnit | null => null;'),
      errors: ['returns'],
    },
    {
      code: code('export const useName = (): Maybe<string> => null;'),
      errors: ['returns'],
    },
    {
      code: code(
        'export const saveBatch = (batch: PantryItemBatchRow): string => batch.id;',
      ),
      errors: ['takes'],
    },
    {
      code: code(
        'export function BatchRow({ batch }: { batch: PantryItemBatchRow }) {\n  return batch.id;\n}',
      ),
      errors: ['props'],
    },
    {
      // A callback prop is a way in too.
      code: code(
        'export const BatchRow = (props: { onOpen: (batch: PantryItemBatchRow) => void }) => props;',
      ),
      errors: ['props'],
    },
  ],
});
