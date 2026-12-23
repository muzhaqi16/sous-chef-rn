import React, { useEffect } from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { barcodeTestIDs } from '#features/barcode/testIDs';
import { translateIn } from '#i18n';
import { ScanAmountSection } from '../ScanAmountSection';
import {
  scanAmountSchema,
  type ScanAmountFormValues,
} from '../scanAmountFormConfig';

const tPantry = translateIn('pantry');

// How the section reads, adds and joins on the scan's card is tested there
// (`SearchResults.test.tsx`); this holds what the card's adds cannot reach.

const oneJar: ScanAmountFormValues = {
  quantityInput: '1',
  unitDisplay: 'jar',
  unitId: 'unit-jar',
  unitType: 'COUNT',
  sizeInput: '3',
  sizeUnitDisplay: 'lb',
  sizeUnitId: 'unit-lb',
  sizeUnitType: 'WEIGHT',
  expiresOn: null,
};

const Harness = ({
  values,
  editing = false,
  joins = null,
  checkOnMount = false,
}: {
  values: ScanAmountFormValues;
  editing?: boolean;
  joins?: { amount: string; unitId: string } | null;
  checkOnMount?: boolean;
}) => {
  const form = useForm<ScanAmountFormValues>({
    resolver: yupResolver(scanAmountSchema),
    defaultValues: values,
  });
  const { trigger } = form;
  useEffect(() => {
    if (checkOnMount) void trigger();
  }, [checkOnMount, trigger]);
  return (
    <ScanAmountSection
      form={form}
      editing={editing}
      onEdit={() => undefined}
      joins={joins}
    />
  );
};

describe("a scan's amount", () => {
  // In another unit the server joins only where facts convert, else it opens
  // a stack of its own, so the summary claims no join.
  it('claims no join in a unit other than the held stack’s', () => {
    renderOnDevice(
      <Harness
        values={oneJar}
        joins={{ amount: '2 can', unitId: 'unit-can' }}
      />,
    );

    expect(screen.getByText('1 jar of 3 lb')).toBeTruthy();
  });

  // The label's date is what a scan most often changes: a field with the
  // amount open as well as closed.
  it('asks for the expiry date with the amount open', () => {
    renderOnDevice(<Harness values={oneJar} editing />);

    expect(screen.getByTestId(barcodeTestIDs.scanExpiry)).toBeTruthy();
  });

  it('asks what each one holds for a count, and not for a measure', () => {
    const { unmount } = renderOnDevice(<Harness values={oneJar} editing />);
    expect(screen.getByTestId(barcodeTestIDs.scanAmountSize)).toBeTruthy();
    unmount();

    renderOnDevice(
      <Harness values={{ ...oneJar, unitType: 'WEIGHT' }} editing />,
    );
    expect(screen.queryByTestId(barcodeTestIDs.scanAmountSize)).toBeNull();
  });

  it('drops the size-unit error once the size is cleared', async () => {
    renderOnDevice(
      <Harness
        values={{ ...oneJar, sizeUnitDisplay: '', sizeUnitId: null }}
        editing
        checkOnMount
      />,
    );
    const unitRequired = tPantry('packageSize.unitRequired');
    // The resolver validates in a promise: act settles it.
    await act(async () => undefined);
    expect(screen.getByText(unitRequired)).toBeTruthy();

    fireEvent.changeText(screen.getByTestId(barcodeTestIDs.scanAmountSize), '');
    await act(async () => undefined);

    expect(screen.queryByText(unitRequired)).toBeNull();
  });
});
