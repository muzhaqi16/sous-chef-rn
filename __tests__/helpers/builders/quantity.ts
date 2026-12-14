import { UnitType } from '#graphql/generated/schemaTypes';

export const PIECE_ID = 'unit-pc';

/** `value` pieces as the API states a quantity, read the same in both systems. */
export const piecesOf = (value: number) => {
  const reading = {
    __typename: 'QuantityReading',
    value,
    unitId: PIECE_ID,
    symbol: 'pc',
    localizedSymbol: 'pc',
    isDisplayedAsFraction: false,
    type: UnitType.Count,
  } as const;
  return {
    __typename: 'Quantity',
    value,
    unitId: PIECE_ID,
    unit: { __typename: 'Unit', id: PIECE_ID },
    metric: reading,
    imperial: reading,
  } as const;
};
