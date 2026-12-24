// Kept rule test (data loss): docs/rules/README.md § Kept rule tests.
import {
  getNamedType,
  getNullableType,
  isEnumType,
  isListType,
  isObjectType,
  type GraphQLNamedType,
  type GraphQLOutputType,
} from 'graphql';
import { deviceClient } from '#/test-utils/builders/deviceClient';
import { signedInFromThePhone } from '#/test-utils/builders/deviceProfile';
import { EdgeServer } from '#/test-utils/builders/edgeServer';
import { getBaseSchema } from '#/test-utils/schemaCompletion';
import {
  PANTRY_ITEM_BATCH_TABLE,
  PANTRY_ITEM_TABLE,
} from '#entities/pantryItem/pantryRows.generated';
import { RECIPE_TABLE } from '#entities/recipe/recipeRows.generated';
import { FEATURE_DEVICE_UPLOADS } from '#features/registry.data';
import { PantryItemUploadStateDocument } from '#features/pantry/offline/deviceUpload.generated';
import { ShoppingListUploadStateDocument } from '#features/shoppingList/offline/deviceUpload.generated';
import { ListStatus, StorageState } from '#graphql/generated/schemaTypes';
import type { SqlRow } from '#platform/ports';
import { decodeRow, encodeRow, type RowTable } from '#replica/rowTables';
import {
  TABLE_SHAPES,
  type PhoneMadeTable,
} from '#replica/tableShapes.generated';
import type { UploadContext } from '../deviceUploads';

/** What no table sends: the account dates its own copy, and counts its versions. */
const LEFT_OUT_OF_EVERY_TABLE = ['createdAt', 'updatedAt', 'version'];

/** Which of two values a detail holds: changed, one that is sent changes a request. */
type Held = 'first' | 'other';

interface Detail {
  /** Its column, then its path inside a JSON one, as `leavesOut` names it. */
  path: string;
  /** The same with `0` for a list's entry. */
  steps: readonly string[];
  valueOf(held: Held): unknown;
}

const isUnder = (path: string, key: string): boolean =>
  path === key || path.startsWith(`${key}.`);

/** The two values of the field at `path`, of the type the schema gives it. */
function valuesAt(typename: string, path: string, kind: string) {
  let field: GraphQLOutputType | undefined;
  let owner: GraphQLNamedType | undefined = getBaseSchema().getType(typename);
  for (const name of path.split('.')) {
    field = isObjectType(owner) ? owner.getFields()[name]?.type : undefined;
    owner = field && getNamedType(field);
  }
  const isList = field !== undefined && isListType(getNullableType(field));
  const pairOf = (): readonly unknown[] => {
    if (isEnumType(owner)) return owner.getValues().map(({ value }) => value);
    switch (owner?.name ?? kind) {
      case 'Boolean':
      case 'boolean':
        return [true, false];
      case 'Int':
      case 'Float':
      case 'integer':
      case 'real':
        return [2, 3];
      case 'Decimal':
        return ['2', '3'];
      default:
        return ['first', 'other'];
    }
  };
  const [first, other] = pairOf();
  return (held: Held) => {
    const value = held === 'first' ? first : other;
    return isList ? [value] : value;
  };
}

/** Every detail a row of `table` stores: a column, or each leaf of a JSON one. */
function detailsOf({ name, typename }: RowTable<unknown, unknown>): Detail[] {
  const shape = TABLE_SHAPES.find(({ table }) => table === name);
  return (shape?.columns ?? []).flatMap(({ name: column, kind, nested }) => {
    const paths = (nested ?? ['']).map(path => {
      const raw = `${column}.${path}`.replaceAll('[]', '.0');
      return raw.split('.').filter(Boolean);
    });
    const leaves = paths.filter(
      steps =>
        !paths.some(
          other =>
            other.length > steps.length &&
            isUnder(other.join('.'), steps.join('.')),
        ),
    );
    return leaves.map(steps => {
      const path = steps.filter(step => step !== '0').join('.');
      return { path, steps, valueOf: valuesAt(typename, path, kind) };
    });
  });
}

type Fields = Record<string, unknown>;

/** Values by a detail's path. */
type Stated = Readonly<Record<string, unknown>>;

function put(into: Fields, [step, ...rest]: readonly string[], value: unknown) {
  if (step === undefined) return;
  if (rest.length === 0) {
    into[step] = value;
    return;
  }
  // A list holds one entry, so its `0` reads as any other step.
  const held = into[step] ?? (rest[0] === '0' ? [] : {});
  into[step] = held;
  put(held as Fields, rest, value);
}

/** A row of `table` with every detail set, those `changed` finds to its other value. */
function rowOf(
  table: RowTable<unknown, unknown>,
  stated: Stated = {},
  changed: (path: string) => boolean = () => false,
): SqlRow {
  const fields: Fields = {};
  for (const { path, steps, valueOf } of detailsOf(table)) {
    put(fields, steps, valueOf(changed(path) ? 'other' : 'first'));
  }
  for (const [path, value] of Object.entries(stated)) {
    put(fields, path.split('.'), value);
  }
  return encodeRow(table, { ...fields, id: String(fields.id) });
}

interface Sample {
  /** What the row holds where its details can't all be set at once. */
  stated?: Stated;
  /** The rows beside it, by table. */
  beside?: Partial<Record<PhoneMadeTable, readonly SqlRow[]>>;
}

const NO_NOTES = { notes: null };

/** The rows that between them reach each thing a table's upload can send. */
const SAMPLES: Partial<Record<PhoneMadeTable, readonly Sample[]>> = {
  dietary_restriction: [
    {},
    { stated: { diet: null } },
    { stated: { diet: null, healthGoal: null } },
  ],
  meal_plan_item: [{}, { stated: { recipe: null } }],
  meal_template_item: [{}, { stated: { recipe: null } }],
  pantry_item: [{}, { stated: { storageState: StorageState.Frozen } }],
  // One a restock states; one of another size, half used; one that joins the
  // stack another package opened; one in the freezer.
  pantry_item_batch: [
    { beside: { pantry_item: [rowOf(PANTRY_ITEM_TABLE)] } },
    {
      stated: { 'packageSize.value': 4, 'remaining.value': 2 },
      beside: { pantry_item: [rowOf(PANTRY_ITEM_TABLE)] },
    },
    {
      stated: { ...NO_NOTES, batchNumber: 2 },
      beside: {
        pantry_item: [rowOf(PANTRY_ITEM_TABLE)],
        pantry_item_batch: [
          {
            ...rowOf(PANTRY_ITEM_BATCH_TABLE, { ...NO_NOTES, batchNumber: 1 }),
            id: 'opening',
          },
        ],
      },
    },
    {
      beside: {
        pantry_item: [
          rowOf(PANTRY_ITEM_TABLE, { storageState: StorageState.Frozen }),
        ],
      },
    },
  ],
  // The save of a recipe held under either name it takes.
  saved_recipe: [
    {
      beside: {
        recipe: ['first', 'other'].map(id => ({ ...rowOf(RECIPE_TABLE), id })),
      },
    },
  ],
  shopping_list: [
    {},
    { stated: { status: ListStatus.Completed } },
    { stated: { status: ListStatus.Template } },
    { stated: { status: ListStatus.Archived } },
  ],
  usual_store: [{}, { stated: { store: null } }],
};

/** The account's copy of a list just created. */
const NEW_LIST = {
  version: 1,
  status: ListStatus.Active,
  isRecurring: false,
  isPriceTrackingEnabled: true,
  targetStore: null,
  budgetAmount: null,
};

/** The account's copy of a stack just created with food frozen past its date. */
const NEW_STACK = { version: 1, storageState: StorageState.Refrigerated };

/** The paths of `table`'s details that change what the upload sends. */
async function pathsSent(
  name: PhoneMadeTable,
  explained: readonly string[],
): Promise<ReadonlySet<string>> {
  const upload = FEATURE_DEVICE_UPLOADS[name];
  if (upload.kind === 'leftOut') return new Set();
  const whole =
    upload.kind === 'sent' ? upload : FEATURE_DEVICE_UPLOADS[upload.within];
  if (whole.kind !== 'sent') throw new Error(`${name} is sent inside nothing`);

  const server = new EdgeServer()
    .answersMatching(
      () => true,
      () => ({}),
    )
    .answers(ShoppingListUploadStateDocument, { shoppingList: NEW_LIST })
    .answers(PantryItemUploadStateDocument, { pantryItem: NEW_STACK });
  deviceClient({ server, seed: [signedInFromThePhone()] });

  const requestsFor = async (
    { stated, beside }: Sample,
    changed?: (path: string) => boolean,
  ): Promise<string> => {
    const row = rowOf(upload.table, stated, changed);
    const context: UploadContext = {
      account: 'new',
      rowsOf: table =>
        [
          ...(beside?.[table.name as PhoneMadeTable] ?? []),
          ...(table.name === name ? [row] : []),
        ].map(held => decodeRow(table, held)),
      isWhole: () => true,
    };
    const sent = upload === whole ? row : rowOf(whole.table);
    const { create, details } = whole.sends(sent, context);
    const from = server.received.length;
    for (const send of [create, ...details, ...whole.finish(sent, context)]) {
      await send?.run({});
    }
    return JSON.stringify(
      server.received
        .slice(from)
        .map(({ operation, variables }) => [operation, variables]),
    );
  };

  const paths = detailsOf(upload.table).map(({ path }) => path);
  // Those one reason covers are changed together: none of them may be sent.
  const alone = paths.filter(
    path => !explained.some(key => isUnder(path, key)),
  );
  const found = new Set<string>();
  for (const sample of SAMPLES[name] ?? [{}]) {
    const before = await requestsFor(sample);
    for (const key of [...alone, ...explained]) {
      if (found.has(key)) continue;
      const after = await requestsFor(sample, path => isUnder(path, key));
      if (after !== before) found.add(key);
    }
  }
  return found;
}

const parentOf = (path: string): string =>
  path.slice(0, Math.max(0, path.lastIndexOf('.')));

/**
 * Whether what is sent already says it: the rest of a row named by its id, the
 * id or version of an object sent by value, or an amount in another unit.
 */
function isSaidBy(sent: ReadonlySet<string>, path: string): boolean {
  for (let owner = parentOf(path); owner; owner = parentOf(owner)) {
    if (sent.has(`${owner}.id`)) return true;
  }
  const parent = parentOf(path);
  if (!parent) return false;
  if (/\.(id|version)$/.test(path)) {
    const named = parent.replace(/\.unit$/, '');
    if ([...sent].some(other => isUnder(other, named))) return true;
  }
  const amount = path.replace(/\.(imperial|metric)\.\w+$/, '');
  return amount !== path && sent.has(`${amount}.value`);
}

const TABLES = Object.entries(FEATURE_DEVICE_UPLOADS).flatMap(
  ([table, upload]) =>
    upload.kind === 'leftOut'
      ? []
      : [{ table: table as PhoneMadeTable, leavesOut: upload.leavesOut }],
);

it.each(TABLES)(
  'sends each detail of $table, or says why not',
  async ({ table, leavesOut }) => {
    const upload = FEATURE_DEVICE_UPLOADS[table];
    if (upload.kind === 'leftOut') return;
    const paths = detailsOf(upload.table).map(({ path }) => path);
    const explained = Object.keys(leavesOut);

    const sent = await pathsSent(table, explained);

    const unexplained = paths.filter(
      path =>
        !sent.has(path) &&
        !LEFT_OUT_OF_EVERY_TABLE.includes(path) &&
        !explained.some(key => isUnder(path, key)) &&
        !isSaidBy(sent, path),
    );
    expect(unexplained).toEqual([]);
    // A reason goes once its detail is sent, or is stored no more.
    const outdated = explained.filter(
      key => sent.has(key) || !paths.some(path => isUnder(path, key)),
    );
    expect(outdated).toEqual([]);
  },
);
