/**
 * Each table's create defaults, for `scripts/generate-row-tables.mjs`: what a
 * new row holds where its create states a field and the online tier holds
 * none of it, and the neutral record a create completes where it names one in
 * a field resting at null or empty. Every value is the schema's own resting
 * value, derived from the row's selection so it cannot fall behind it:
 *
 *   nullable            -> null
 *   list                -> []            (empty is legal for `[T!]!`)
 *   non-null Boolean    -> false
 *   non-null Int/Float  -> 0
 *   non-null String/ID  -> ''
 *   non-null object     -> recurse into the selection
 *   non-null enum       -> NOT derivable: see ENUM_DEFAULTS
 *   non-null union      -> not derivable: fails the run
 *   the row's `version` -> NEW_ROW_VERSION, the API's create default
 *
 * Built here rather than at run time, which would ship the schema.
 */
import {
  getNamedType,
  isEnumType,
  isListType,
  isNonNullType,
  isObjectType,
  isScalarType,
} from 'graphql';

/**
 * Non-null enum fields, by `Type.field`, with the value a brand-new row has.
 * Decisions, not defaults: the schema offers no neutral member, so a person
 * says which one an entity starts life in, written once and reviewed. A field
 * missing here fails the run, naming every one, rather than guessing.
 */
const ENUM_DEFAULTS = {
  'DietaryRestriction.severity': 'PREFERENCE',
  'PantryItem.condition': 'GOOD',
  'PantryItem.acquisitionMethod': 'PURCHASED',
  'PantryItem.storageState': 'NONE',
  // A package starts in use.
  'PantryItemBatch.status': 'ACTIVE',
  'ShoppingList.status': 'ACTIVE',
  // The server-side defaults a recipe created without metadata lands on.
  'Recipe.difficulty': 'EASY',
  'Recipe.recipeCategory': 'MAIN_COURSE',
  // COUNT is the resting kind, a bare "each": the safest to be wrong with.
  'Unit.type': 'COUNT',
  // A local row's readings are stand-ins `currentReading` never shows: their
  // empty `unitId` matches no stored unit.
  'QuantityReading.type': 'COUNT',
  // A local membership is only ever the creator's own, of the home it made.
  'Membership.role': 'OWNER',
  'Membership.status': 'ACTIVE',
  // Every location create states its type; this stands in for none.
  'StorageLocation.type': 'CUSTOM',
  'StorageLocationCount.type': 'CUSTOM',
  'ShoppingListItem.displayFormat': 'AUTO',
  // "LOW when unset", the API's own answer for a line created without one.
  'ShoppingListItem.priority': 'LOW',
  // The API's own answer for a line or item no category places.
  'ShoppingListItem.storeDepartment': 'OTHER',
  'Item.storeDepartment': 'OTHER',
  // The API's own answer for an item nothing says how to keep.
  'Item.storageState': 'AMBIENT',
  // "MANUAL unless a flow that adds lines set it"; such a flow states its own.
  'ShoppingListItemSource.addedContext': 'MANUAL',
  // "USER_CREATED when it came from no external source": every local create.
  'Recipe.primarySource': 'USER_CREATED',
  'Recipe.status': 'DRAFT',
  // Every dismissal names its sheet; this stands in for none.
  'DismissedSuggestion.surface': 'SHOPPING',
  // A store the person adds by hand; a receipt's check-in states its own.
  'UsualStore.addedVia': 'PICKED',
  // The API's own defaults for a new account.
  'UserSettings.preferredUnitSystem': 'SYSTEM',
  'UserSettings.deviceUnitSystem': 'METRIC',
  'PantryItemOrderPreference.field': 'ADDED_AT',
  'PantryItemOrderPreference.direction': 'DESC',
  'UserProfile.profileVisibility': 'PRIVATE',
  // Every meal-plan and template create states these; they stand in for none.
  'MealPlan.planType': 'CUSTOM',
  'MealPlanItem.mealType': 'DINNER',
  'MealTemplate.templateCategory': 'CUSTOM',
  'MealTemplateItem.mealType': 'DINNER',
};

const pascalCase = value =>
  value
    .split('_')
    .map(part => part.charAt(0) + part.slice(1).toLowerCase())
    .join('');

/**
 * The defaults renderer over one schema, with the row renderer's `fieldsOf`
 * for merging a field's selections. `enumValues` collects the enums a default
 * names, for the module's value imports.
 */
export function rowDefaultsRenderer(schema, fieldsOf) {
  const enumValues = new Set();
  const undecided = new Set();

  const merged = (selections, typeName) => {
    const into = new Map();
    for (const set of selections) fieldsOf(set, typeName, into);
    return into;
  };

  function neutralOf(parent, key, { name, selections }, path) {
    const field = parent.getFields()[name];
    if (!field) throw new Error(`${path}: no field ${name} on ${parent.name}`);
    const { type } = field;
    const isConnection = parent
      .getInterfaces()
      .some(face => face.name === 'Connection');
    // A new row's connection counts none, which its `edges: []` says too.
    if (name === 'totalCount' && isConnection) return 0;

    if (!isNonNullType(type)) return null;
    const inner = type.ofType;
    if (isListType(inner)) return [];
    if (isScalarType(inner)) {
      if (inner.name === 'Boolean') return false;
      if (inner.name === 'Int' || inner.name === 'Float') return 0;
      return '';
    }
    if (isEnumType(inner)) {
      const decided = ENUM_DEFAULTS[`${parent.name}.${name}`];
      if (decided === undefined) {
        undecided.add(
          `  "${parent.name}.${name}": one of ${inner
            .getValues()
            .map(v => v.name)
            .join(', ')}`,
        );
        return undefined;
      }
      enumValues.add(inner.name);
      return { __enum: `${inner.name}.${pascalCase(decided)}` };
    }
    if (isObjectType(inner)) {
      return objectNeutral(inner, merged(selections, inner.name), path);
    }
    throw new Error(`${path}: no neutral for non-null ${inner.toString()}`);
  }

  function objectNeutral(type, fields, path) {
    const out = { __typename: type.name };
    for (const [key, entry] of [...fields].sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      const value = neutralOf(type, key, entry, `${path}.${key}`);
      if (value !== undefined) out[key] = value;
    }
    return out;
  }

  /**
   * The record a root field resting at null or empty holds once a create
   * names one: a nullable object, or a list's entry.
   */
  function recordOf(parent, { name, selections }, path) {
    const { type } = parent.getFields()[name];
    const named = getNamedType(type);
    const rests = !isNonNullType(type) || isListType(type.ofType);
    return rests && isObjectType(named) && selections.length > 0
      ? objectNeutral(named, merged(selections, named.name), path)
      : undefined;
  }

  /** The record at a dotted path into a root field: `recordOf` its last field. */
  function nestedRecordOf(parent, fields, path) {
    const [key, ...rest] = path.split('.');
    const entry = fields.get(key);
    if (!entry || rest.length === 0) {
      return entry && recordOf(parent, entry, path);
    }
    const type = getNamedType(parent.getFields()[entry.name].type);
    return nestedRecordOf(
      type,
      merged(entry.selections, type.name),
      rest.join('.'),
    );
  }

  /** One table's defaults, from its merged root fields, with `recordKeys`' records. */
  function defaultsOf(typeName, fields, recordKeys = []) {
    const type = schema.getType(typeName);
    const row = {};
    for (const [key, entry] of fields) {
      row[key] = neutralOf(type, key, entry, `${typeName}.${key}`);
    }
    const records = {};
    const nested = {};
    for (const key of recordKeys) {
      const record = nestedRecordOf(type, fields, key);
      if (!record) {
        throw new Error(`${typeName}.${key} holds no record that rests empty`);
      }
      (key.includes('.') ? nested : records)[key] = record;
    }
    // A decision the SDL cannot state: the API creates every versioned row at
    // 1. A record names another row, whose version stays unknown at 0.
    if ('version' in row) row.version = { __expr: 'NEW_ROW_VERSION' };
    return { row, records, nested };
  }

  /** Fails the run while a non-null enum has no decided default. */
  function assertDecided() {
    if (undecided.size === 0) return;
    throw new Error(
      `Non-null enums with no neutral member; add each to ENUM_DEFAULTS in scripts/lib/rowDefaults.mjs:\n${[
        ...undecided,
      ].join('\n')}`,
    );
  }

  return { enumValues, defaultsOf, assertDecided };
}

/**
 * A default as TypeScript, an enum member through its generated enum and a
 * constant through its name.
 */
export function renderValue(value, indent = '') {
  if (value === null) return 'null';
  if (value === true) return 'true';
  if (Array.isArray(value)) return '[]';
  if (typeof value === 'object') {
    if ('__enum' in value) return value.__enum;
    if ('__expr' in value) return value.__expr;
    const entries = Object.entries(value);
    if (entries.length === 0) return '{}';
    const inner = entries
      .map(
        ([key, entry]) =>
          `${indent}  ${key.includes('.') ? `'${key}'` : key}: ${renderValue(
            entry,
            `${indent}  `,
          )},`,
      )
      .join('\n');
    return `{\n${inner}\n${indent}}`;
  }
  if (typeof value === 'string') {
    return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  }
  return String(value);
}
