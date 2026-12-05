/**
 * Each table's create defaults, for `scripts/generate-row-tables.mjs`: what a
 * new row holds where its create states a field and the online tier holds
 * none of it. Every value is the schema's own resting value, derived from the
 * row's selection so it cannot fall behind it:
 *
 *   nullable            -> null
 *   list                -> []            (empty is legal for `[T!]!`)
 *   non-null Boolean    -> false
 *   non-null Int/Float  -> 0
 *   non-null String/ID  -> ''
 *   non-null object     -> recurse into the selection
 *   non-null enum       -> NOT derivable: see ENUM_DEFAULTS
 *   non-null union      -> not derivable: fails the run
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
  'ShoppingList.status': 'ACTIVE',
  // The server-side defaults a recipe created without metadata lands on.
  'Recipe.difficulty': 'EASY',
  'Recipe.category': 'MAIN_COURSE',
  // COUNT is the resting kind, a bare "each": the safest to be wrong with.
  'Unit.type': 'COUNT',
  // A local row's readings are stand-ins `currentReading` never shows: their
  // empty `unitId` matches no stored unit.
  'MeasureReading.type': 'COUNT',
  // A local membership is only ever the creator's own, of the home it made.
  'Membership.role': 'OWNER',
  'Membership.status': 'ACTIVE',
  // Every location create states its type; this stands in for none.
  'StorageLocation.type': 'CUSTOM',
  'StorageLocationCount.type': 'CUSTOM',
  'ShoppingListItem.displayFormat': 'AUTO',
  // The API's own answer for a line or item no category places.
  'ShoppingListItem.storeDepartment': 'OTHER',
  'Item.storeDepartment': 'OTHER',
  // "MANUAL unless a flow that adds lines set it"; such a flow states its own.
  'ShoppingListItemSource.addedContext': 'MANUAL',
  // "USER_CREATED when it came from no external source": every local create.
  'Recipe.primarySource': 'USER_CREATED',
  'Recipe.status': 'DRAFT',
  // Every dismissal names its sheet; this stands in for none.
  'DismissedSuggestion.surface': 'SHOPPING',
  // A store the person adds by hand; a receipt's check-in states its own.
  'UsualStore.addedVia': 'PICKED',
  // Every meal-plan and template create states these; they stand in for none.
  'MealPlan.planType': 'CUSTOM',
  'MealPlanItem.mealType': 'DINNER',
  'MealTemplate.category': 'CUSTOM',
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
  let byType = new Map();
  let shapeOnly = 0;

  const merged = (selections, typeName) => {
    const into = new Map();
    for (const set of selections) fieldsOf(set, typeName, into);
    return into;
  };

  function neutralOf(parent, key, { name, selections }, path) {
    const field = parent.getFields()[name];
    if (!field) throw new Error(`${path}: no field ${name} on ${parent.name}`);
    const { type } = field;
    const named = getNamedType(type);
    const isConnection = parent
      .getInterfaces()
      .some(face => face.name === 'Connection');
    // A new row's connection counts none, which its `edges: []` says too.
    if (name === 'totalCount' && isConnection) return 0;

    // A record behind a nullable field or in a list still gets a shape, for a
    // create that names one to be completed from.
    const shapes = !isNonNullType(type) || isListType(type.ofType);
    if (shapes && isObjectType(named) && selections.length > 0) {
      shapeOnly += 1;
      objectNeutral(named, merged(selections, named.name), path);
      shapeOnly -= 1;
    }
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
      if (decided === undefined && shapeOnly > 0) return undefined;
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
    if (shapeOnly > 0) return undefined;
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
    byType.set(type.name, { ...out, ...byType.get(type.name) });
    return out;
  }

  /** One table's defaults, from its merged root fields. */
  function defaultsOf(typeName, fields) {
    byType = new Map();
    const type = schema.getType(typeName);
    const row = {};
    for (const [key, entry] of fields) {
      row[key] = neutralOf(type, key, entry, `${typeName}.${key}`);
    }
    const types = Object.fromEntries(
      [...byType].sort(([a], [b]) => a.localeCompare(b)),
    );
    return { row, byType: types };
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

/** A default as TypeScript, an enum member through its generated enum. */
export function renderValue(value, indent = '') {
  if (value === null) return 'null';
  if (value === true) return 'true';
  if (Array.isArray(value)) return '[]';
  if (typeof value === 'object') {
    if ('__enum' in value) return value.__enum;
    const entries = Object.entries(value);
    if (entries.length === 0) return '{}';
    const inner = entries
      .map(
        ([key, entry]) =>
          `${indent}  ${key}: ${renderValue(entry, `${indent}  `)},`,
      )
      .join('\n');
    return `{\n${inner}\n${indent}}`;
  }
  if (typeof value === 'string') {
    return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  }
  return String(value);
}
