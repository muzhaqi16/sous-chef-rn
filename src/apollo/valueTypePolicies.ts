import type {
  FieldFunctionOptions,
  Reference,
  StoreObject,
} from '@apollo/client';
import type { StrictTypedTypePolicies } from '#graphql/generated/typePolicies.generated';

type Figure = StoreObject | Reference;

const unitOf = (
  figure: Figure,
  readField: FieldFunctionOptions['readField'],
): string | undefined => {
  const unitId = readField<string>('unitId', figure);
  if (unitId !== undefined) return unitId;
  const unit = readField<Reference>('unit', figure);
  return unit ? readField<string>('id', unit) : undefined;
};

/**
 * A `Quantity` has no id, so an answer selecting less of it (a toggle's
 * `{ value unit }`) would replace the readings a fuller reader holds. Its
 * readings follow from its figure: the same figure merges field-wise, and a
 * changed one replaces, keeping no reading of the old figure.
 */
export const valueTypePolicies: StrictTypedTypePolicies = {
  Quantity: {
    merge(existing: Figure | undefined, incoming: Figure, options) {
      if (!existing) return incoming;
      const { readField, mergeObjects } = options;
      const sameValue =
        readField<number>('value', existing) ===
        readField<number>('value', incoming);
      const incomingUnit = unitOf(incoming, readField);
      const sameUnit =
        incomingUnit === undefined ||
        incomingUnit === unitOf(existing, readField);
      return sameValue && sameUnit
        ? mergeObjects(existing, incoming)
        : incoming;
    },
  },
};
