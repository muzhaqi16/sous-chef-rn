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

// `exportForms` reads every way a module exports: a specifier list, an
// anonymous default, the functions an exported object holds, and an exported
// type. `copiedShapes` reads a shape copied from a generated type (`Pick`,
// `Omit`, a spread). Both are off until the config sets them.
const exportForms = [{ exportForms: true }];
const copiedShapes = [{ copiedShapes: true }];
const both = [{ exportForms: true, copiedShapes: true }];

testTypedRule('exposes-no-generated-type', {
  valid: [
    // Off by default: what the rule read before either option.
    code('const useBatch = () => row;\nexport { useBatch };'),
    code('export default () => row;'),
    code('export const batches = { get: (): PantryItemBatchRow => row };'),
    code('export type Batch = PantryItemBatchRow;'),
    code(
      "type Batch = Omit<PantryItemBatchRow, 'version'>;\nexport const useBatch = (): Batch => row;",
    ),
    // The app's own shapes, however exported.
    ...[
      'const useBatchId = () => row.id;\nexport { useBatchId };',
      'export default () => row.id;',
      'export const batches = { count: 3, get: (): string => row.id };',
      'export type Batch = { id: string; unit: UnitType };',
      'export interface Batch { id: string }',
      'const toBatch = (r: PantryItemBatchRow) => ({ id: r.id });\nexport const useBatch = () => toBatch(row);',
    ].map(body => ({ code: code(body), options: both })),
    ...[
      "type Batch = Pick<{ id: string; unit: UnitType }, 'id'>;\nexport const useBatch = (): Batch => ({ id: row.id });",
      'export const useBatch = () => ({ id: row.id });',
    ].map(body => ({ code: code(body), options: copiedShapes })),
  ],
  invalid: [
    ...[
      'const useBatch = () => row;\nexport { useBatch };',
      'const useBatch = () => row;\nexport { useBatch as useHeldBatch };',
      'export default () => row;',
      'export default function () {\n  return row;\n}',
      'export const batches = { get: (): PantryItemBatchRow => row };',
    ].map(body => ({
      code: code(body),
      options: exportForms,
      errors: ['returns'],
    })),
    {
      code: code(
        'export const batches = { save(batch: PantryItemBatchRow) { return batch.id; } };',
      ),
      options: exportForms,
      errors: ['takes'],
    },
    ...[
      'export type Batch = PantryItemBatchRow;',
      'export interface Batch { row: PantryItemBatchRow }',
      'type Batch = PantryItemBatchRow;\nexport type { Batch };',
    ].map(body => ({
      code: code(body),
      options: exportForms,
      errors: ['type'],
    })),
    ...[
      "type Batch = Omit<PantryItemBatchRow, 'version'>;\nexport const useBatch = (): Batch => row;",
      "type Batch = Pick<PantryItemBatchRow, 'id'>;\nexport const useBatch = (): Batch => row;",
      'export const useBatch = (): Partial<PantryItemBatchRow> => row;',
      'export const useBatch = () => ({ ...row, open: true });',
    ].map(body => ({
      code: code(body),
      options: copiedShapes,
      errors: ['returns'],
    })),
    {
      code: code("export type Batch = Omit<PantryItemBatchRow, 'version'>;"),
      options: both,
      errors: ['type'],
    },
  ],
});
