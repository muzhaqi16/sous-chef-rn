import React from 'react';
import { View } from 'react-native';
import { screen } from '@testing-library/react-native';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { GranularityButton } from '#features/pantry/components/analyticsTabs/shared';

describe('GranularityButton', () => {
  it('tells a screen reader which period is picked', () => {
    renderOnDevice(
      <View>
        <GranularityButton label="Weekly" isActive onPress={jest.fn()} />
        <GranularityButton
          label="Monthly"
          isActive={false}
          onPress={jest.fn()}
        />
      </View>,
    );

    expect(screen.getByRole('button', { name: 'Weekly' })).toBeSelected();
    expect(screen.getByRole('button', { name: 'Monthly' })).not.toBeSelected();
  });
});
