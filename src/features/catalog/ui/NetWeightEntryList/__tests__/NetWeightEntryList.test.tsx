import React, { useState } from 'react';
import { screen, userEvent } from '@testing-library/react-native';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { NetWeightEntry } from '#features/catalog/utils/addItemFormConfig';
import { NetWeightEntryList } from '../NetWeightEntryList';

const reported = jest.fn<void, [NetWeightEntry[]]>();

/** The list as a form holds it: what it reports is what it shows next. */
function Form({
  initial,
  maxEntries,
}: {
  initial: NetWeightEntry[];
  maxEntries?: number;
}) {
  const [entries, setEntries] = useState(initial);
  return (
    <NetWeightEntryList
      entries={entries}
      maxEntries={maxEntries}
      onEntriesChanged={next => {
        setEntries(next);
        reported(next);
      }}
    />
  );
}

beforeEach(() => {
  reported.mockClear();
});

describe('NetWeightEntryList', () => {
  it("shows each net weight's amount and unit", () => {
    renderOnDevice(
      <Form initial={[{ id: 'e1', value: '3.4', unitName: 'oz' }]} />,
    );

    expect(screen.getByText('Net weights')).toBeTruthy();
    expect(screen.getByText('Weight')).toBeTruthy();
    expect(screen.getByDisplayValue('3.4')).toBeTruthy();
    expect(screen.getByText('Unit')).toBeTruthy();
    expect(screen.getByDisplayValue('oz')).toBeTruthy();
  });

  it('adds net weights until it holds the most it may', async () => {
    renderOnDevice(<Form initial={[]} maxEntries={1} />);
    expect(screen.queryByText('Weight')).toBeNull();

    await userEvent.setup().press(screen.getByText('Add net weight'));

    expect(screen.getByText('Weight')).toBeTruthy();
    expect(screen.queryByText('Add net weight')).toBeNull();
    expect(reported.mock.lastCall?.[0]).toEqual([{ id: expect.any(String) }]);
  });

  // A typed unit that is never picked from the dropdown still reaches the
  // submitted entry, without the unit picked before the keystroke.
  it('keeps a typed unit name when no suggestion is picked', async () => {
    const user = userEvent.setup();
    renderOnDevice(
      <Form initial={[{ id: 'e1', unitId: 'u-old', unitName: 'lb' }]} />,
    );

    const unit = screen.getByDisplayValue('lb');
    await user.clear(unit);
    await user.type(unit, 'oz');

    expect(screen.getByDisplayValue('oz')).toBeTruthy();
    expect(reported.mock.lastCall?.[0]).toEqual([
      { id: 'e1', unitName: 'oz', unitId: undefined },
    ]);
  });
});
