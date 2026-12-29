import type { ReadingSystem } from '#domain/measure';
import { takesContents } from '#domain/stockAmount';
import type { MeasuringUnit } from '#entities/unit/domain/conversion';
import type { ScannedItem } from '#features/barcode/domain/scannedItem';
import type { ScanAmount } from '#features/barcode/types';
import type {
  ListedChoices,
  ListedProduct,
} from '#features/pantry/domain/scanList';
import {
  formatQuantityForInput,
  formatQuantityWithUnit,
} from '#utils/formatQuantity';
import { parseFractionalInput } from '#utils/fractionUtils';
import { parseDecimalInput } from '#utils/parseDecimalInput';
import {
  labelPieceOf,
  packageUnitFields,
  piecesPerPackage,
  scanAmountDefaults,
  scanAmountOf,
  type ScanAmountValues,
  type UnitChoice,
} from './scanAmount';

/** The product a row is of and what one package of it is counted in. */
export interface ListedAs {
  /** Null for one nobody knows, or not looked up yet. */
  readonly item: ScannedItem | null;
  readonly packageUnit: UnitChoice | null;
  readonly system: ReadingSystem;
}

/** One package, before the person says anything of it. */
const onePackageOf = ({
  item,
  packageUnit,
  system,
}: ListedAs): ScanAmountValues =>
  item
    ? scanAmountDefaults(item, packageUnit, system)
    : {
        quantityInput: '1',
        ...packageUnitFields(packageUnit),
        sizeInput: '',
        sizeUnitDisplay: '',
        sizeUnitId: null,
        sizeUnitType: null,
        expiresOn: null,
      };

/** What a row adds, as its fields hold it. */
export function listedValuesOf(
  { count, amount, size, expiresOn }: ListedProduct,
  as: ListedAs,
): ScanAmountValues {
  return {
    ...onePackageOf(as),
    quantityInput: formatQuantityForInput(
      amount?.quantity ?? count * piecesPerPackage(as.item),
    ),
    ...(amount && {
      unitDisplay: amount.unitText,
      unitId: amount.unitId,
      unitType: amount.unitType,
    }),
    ...(size && {
      sizeInput: size.input,
      sizeUnitDisplay: size.unitText,
      sizeUnitId: size.unitId,
      sizeUnitType: size.unitType,
    }),
    expiresOn: expiresOn ?? null,
  };
}

/** What saving a row records; null while its unit is not known. */
export const listedAmountOf = (
  row: ListedProduct,
  as: ListedAs,
  units: ReadonlyMap<string, MeasuringUnit & { readonly symbol: string }>,
): ScanAmount | null =>
  scanAmountOf(listedValuesOf(row, as), onePackageOf(as), units, {
    labelPiece: as.item && labelPieceOf(as.item),
  });

/**
 * The count and the choices valid fields state. An amount in whole packages is
 * the count, which goes on following what is scanned; any other is the
 * person's own, and one more package adds its share to it.
 */
export function listedAnswerOf(
  values: ScanAmountValues,
  row: ListedProduct,
  as: ListedAs,
): { count: number } & Pick<ListedChoices, 'amount' | 'size' | 'expiresOn'> {
  const one = onePackageOf(as);
  const pieces = piecesPerPackage(as.item);
  const quantity = parseFractionalInput(values.quantityInput) ?? pieces;
  const inPackages = values.unitId === one.unitId;
  const isWhole = inPackages && Number.isInteger(quantity / pieces);
  const isSized =
    values.sizeInput !== one.sizeInput || values.sizeUnitId !== one.sizeUnitId;
  return {
    count: isWhole ? quantity / pieces : row.count,
    ...(!isWhole &&
      values.unitId !== null && {
        amount: {
          quantity,
          perPackage: inPackages ? pieces : quantity / row.count,
          unitId: values.unitId,
          unitText: values.unitDisplay,
          unitType: values.unitType,
        },
      }),
    ...(isSized && {
      size: {
        input: values.sizeInput,
        unitId: values.sizeUnitId,
        unitText: values.sizeUnitDisplay,
        unitType: values.sizeUnitType,
      },
    }),
    ...(values.expiresOn && { expiresOn: values.expiresOn }),
  };
}

/** The amount and each package's size, as fields state them, read as text. */
export const statedTextOf = (
  values: ScanAmountValues,
): { amount: string; size: string | null } => ({
  amount: formatQuantityWithUnit(parseFractionalInput(values.quantityInput), {
    symbol: values.unitDisplay,
  }),
  size:
    takesContents(values.unitType) && values.sizeInput.trim()
      ? formatQuantityWithUnit(
          parseDecimalInput(values.sizeInput),
          { symbol: values.sizeUnitDisplay },
          { notation: 'decimal' },
        )
      : null,
});
