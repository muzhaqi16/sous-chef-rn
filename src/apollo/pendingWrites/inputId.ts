import type { OperationVariables } from '@apollo/client';
import { isRecord } from '#utils/isRecord';

/** The row a write's `input.id` names, read from the variables the queue keeps current. */
export const inputIdOf = ({
  input,
}: OperationVariables): string | undefined => {
  const value: unknown = input;
  return isRecord(value) && typeof value.id === 'string' ? value.id : undefined;
};

/** The rows a write names: its `input.id`, or each of a batch's `input.ids`. */
export const inputIdsOf = (variables: OperationVariables): string[] => {
  const id = inputIdOf(variables);
  if (id !== undefined) return [id];
  const input: unknown = variables.input;
  const ids: unknown = isRecord(input) ? input.ids : undefined;
  return Array.isArray(ids)
    ? ids.filter((entry: unknown) => typeof entry === 'string')
    : [];
};
