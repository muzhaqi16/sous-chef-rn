import React, { useState } from 'react';
import { screen, userEvent } from '@testing-library/react-native';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { translateIn } from '#i18n';
import type { UnitEntry } from '#features/catalog/utils/addItemFormConfig';
import { UnitEntryList } from '../UnitEntryList';

const t = translateIn('catalog');

const reported = jest.fn<void, [UnitEntry[]]>();

/** The list as a form holds it: what it reports is what it shows next. */
function Form({ initial }: { initial: UnitEntry[] }) {
  const [entries, setEntries] = useState(initial);
  return (
    <UnitEntryList
      entries={entries}
      onEntriesChanged={next => {
        setEntries(next);
        reported(next);
      }}
    />
  );
}

const KG: UnitEntry = {
  id: 'entry-1',
  unitName: 'kg',
  packageSize: '1',
  isDefault: true,
};
const LBS: UnitEntry = {
  id: 'entry-2',
  unitName: 'lbs',
  packageSize: '2.2',
  isDefault: false,
};

beforeEach(() => {
  reported.mockClear();
});

describe('UnitEntryList', () => {
  it("shows each unit's size and name, the first as the default", () => {
    renderOnDevice(<Form initial={[KG, LBS]} />);

    expect(screen.getByText('Units')).toBeTruthy();
    expect(screen.getByText('Unit (default)')).toBeTruthy();
    expect(screen.getByDisplayValue('kg')).toBeTruthy();
    expect(screen.getByDisplayValue('1')).toBeTruthy();
    expect(screen.getByDisplayValue('lbs')).toBeTruthy();
    expect(screen.getByDisplayValue('2.2')).toBeTruthy();
  });

  it('adds the first unit as the default, and the next as another', async () => {
    const user = userEvent.setup();
    renderOnDevice(<Form initial={[]} />);
    expect(screen.queryByText('Unit (default)')).toBeNull();

    await user.press(screen.getByText('Add unit'));
    expect(screen.getByText('Unit (default)')).toBeTruthy();
    await user.press(screen.getByText('Add unit'));

    expect(reported.mock.lastCall?.[0]).toEqual([
      expect.objectContaining({ isDefault: true }),
      expect.objectContaining({ isDefault: false }),
    ]);
  });

  it('makes the next unit the default when the default is removed', async () => {
    renderOnDevice(<Form initial={[KG, LBS]} />);

    const [removeKg] = screen.getAllByLabelText(t('labels.remove'));
    await userEvent.setup().press(removeKg!);

    expect(screen.queryByDisplayValue('kg')).toBeNull();
    expect(reported.mock.lastCall?.[0]).toEqual([{ ...LBS, isDefault: true }]);
  });

  it('keeps a typed unit name, and drops the unit picked before it', async () => {
    const user = userEvent.setup();
    renderOnDevice(<Form initial={[{ ...KG, unitId: 'unit-kg' }]} />);

    const unit = screen.getByDisplayValue('kg');
    await user.clear(unit);
    await user.type(unit, 'tin');

    expect(screen.getByDisplayValue('tin')).toBeTruthy();
    expect(reported.mock.lastCall?.[0]).toEqual([
      { ...KG, unitName: 'tin', unitId: undefined },
    ]);
  });
});
