/**
 * How a row's selections become its TypeScript shape and its columns, for
 * `scripts/generate-row-tables.mjs`. A leaf field is a column, anything nested
 * a JSON column; a union is the union of its members, each named by
 * `__typename`, which the selection must ask for.
 */
import {
  isEnumType,
  isInterfaceType,
  isLeafType,
  isListType,
  isNonNullType,
  isUnionType,
  Kind,
} from 'graphql';

/** Codegen's scalar map, output side (`codegen.ts`). */
const SCALARS = {
  ID: 'string',
  String: 'string',
  Int: 'number',
  Float: 'number',
  Boolean: 'boolean',
  DateTime: 'string',
  Date: 'string',
  LocalDate: 'string',
  LocalTime: 'string',
  EmailAddress: 'string',
  URL: 'string',
  TimeZone: 'string',
  CountryCode: 'string',
  CurrencyCode: 'string',
  Decimal: 'string',
  JSON: 'JsonValue',
  BigInt: 'string',
  IPv4: 'IPv4',
  FlexibleQuantity: 'string',
};

/**
 * The renderer over one schema and its documents' fragments. `enumsUsed`
 * collects the enums rendered since it was last cleared, for a module's
 * imports.
 */
export function rowTypeRenderer(schema, fragments) {
  const enumsUsed = new Set();

  /** Whether a selection under `condition` applies to `typeName`. */
  function appliesTo(condition, typeName) {
    if (!condition) return true;
    if (condition === typeName) return true;
    const type = schema.getType(condition);
    if (isUnionType(type))
      return type.getTypes().some(t => t.name === typeName);
    if (isInterfaceType(type)) {
      return schema.getPossibleTypes(type).some(t => t.name === typeName);
    }
    return false;
  }

  function fragmentNamed(name) {
    const fragment = fragments.get(name);
    if (!fragment) throw new Error(`No fragment ${name} in the documents`);
    return fragment;
  }

  /** The fields a selection set asks of `typeName`, by response key, merged. */
  function fieldsOf(selectionSet, typeName, into = new Map()) {
    for (const selection of selectionSet?.selections ?? []) {
      if (selection.kind === Kind.FIELD) {
        if (selection.name.value === '__typename') continue;
        const key = selection.alias?.value ?? selection.name.value;
        const held = into.get(key) ?? {
          name: selection.name.value,
          selections: [],
        };
        if (selection.selectionSet)
          held.selections.push(selection.selectionSet);
        into.set(key, held);
      } else if (selection.kind === Kind.INLINE_FRAGMENT) {
        if (appliesTo(selection.typeCondition?.name.value, typeName)) {
          fieldsOf(selection.selectionSet, typeName, into);
        }
      } else if (selection.kind === Kind.FRAGMENT_SPREAD) {
        const fragment = fragmentNamed(selection.name.value);
        if (appliesTo(fragment.typeCondition.name.value, typeName)) {
          fieldsOf(fragment.selectionSet, typeName, into);
        }
      }
    }
    return into;
  }

  /** Whether a selection set asks `__typename` of `typeName`. */
  function selectsTypename(selectionSet, typeName) {
    return (selectionSet?.selections ?? []).some(selection => {
      if (selection.kind === Kind.FIELD) {
        return selection.name.value === '__typename';
      }
      if (selection.kind === Kind.INLINE_FRAGMENT) {
        return (
          appliesTo(selection.typeCondition?.name.value, typeName) &&
          selectsTypename(selection.selectionSet, typeName)
        );
      }
      const fragment = fragmentNamed(selection.name.value);
      return (
        appliesTo(fragment.typeCondition.name.value, typeName) &&
        selectsTypename(fragment.selectionSet, typeName)
      );
    });
  }

  function leafType(named) {
    if (isEnumType(named)) {
      enumsUsed.add(named.name);
      return named.name;
    }
    const mapped = SCALARS[named.name];
    if (!mapped) throw new Error(`No TypeScript type for scalar ${named.name}`);
    return mapped;
  }

  /** The TypeScript type a field's selection answers with. */
  function tsTypeOf(type, selections, label) {
    if (isNonNullType(type)) return tsTypeOf(type.ofType, selections, label);
    if (isListType(type)) {
      const item = isNonNullType(type.ofType)
        ? tsTypeOf(type.ofType.ofType, selections, label)
        : `${tsTypeOf(type.ofType, selections, label)} | null`;
      return `Array<${item}>`;
    }
    if (isLeafType(type)) return leafType(type);
    if (isUnionType(type)) {
      return type
        .getTypes()
        .map(member => {
          if (!selections.some(set => selectsTypename(set, member.name))) {
            throw new Error(
              `${label} selects the union ${type.name} without __typename on ${member.name}`,
            );
          }
          const merged = new Map();
          for (const set of selections) fieldsOf(set, member.name, merged);
          return objectType(member, merged, '  ');
        })
        .join(' | ');
    }
    const merged = new Map();
    for (const set of selections) fieldsOf(set, type.name, merged);
    return objectType(type, merged, '  ');
  }

  function fieldType(parent, key, { name, selections }) {
    const field = parent.getFields()[name];
    if (!field) throw new Error(`${parent.name} has no field ${name}`);
    const { type } = field;
    const label = `${parent.name}.${key}`;
    if (isNonNullType(type)) return tsTypeOf(type.ofType, selections, label);
    return `${tsTypeOf(type, selections, label)} | null`;
  }

  /** An object's TypeScript shape, named by `__typename` as codegen's types are. */
  function objectType(type, merged, indent) {
    const typename = isInterfaceType(type)
      ? schema
          .getPossibleTypes(type)
          .map(possible => `'${possible.name}'`)
          .join(' | ')
      : `'${type.name}'`;
    const lines = [
      `${indent}  __typename: ${typename};`,
      ...[...merged]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, entry]) => {
          const rendered = fieldType(type, key, entry).replace(
            /\n/g,
            `\n${indent}`,
          );
          return `${indent}  ${key}: ${rendered};`;
        }),
    ];
    return `{\n${lines.join('\n')}\n${indent}}`;
  }

  /** How a column stores its field, and whether it may hold null. */
  function columnOf(parent, key, entry) {
    const { type } = parent.getFields()[entry.name];
    const nullable = !isNonNullType(type);
    const bare = isNonNullType(type) ? type.ofType : type;
    if (isListType(bare) || !isLeafType(bare))
      return { kind: 'json', nullable };
    if (isEnumType(bare)) {
      enumsUsed.add(bare.name);
      return { kind: 'text', nullable };
    }
    switch (bare.name) {
      case 'Int':
        return { kind: 'integer', nullable };
      case 'Float':
        return { kind: 'real', nullable };
      case 'Boolean':
        return { kind: 'boolean', nullable };
      default:
        return SCALARS[bare.name] === 'string' || bare.name === 'ID'
          ? { kind: 'text', nullable }
          : { kind: 'json', nullable };
    }
  }

  return { enumsUsed, fieldsOf, fieldType, columnOf };
}
