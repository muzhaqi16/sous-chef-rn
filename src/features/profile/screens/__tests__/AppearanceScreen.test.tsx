import React from 'react';
import { screen, within } from '@testing-library/react-native';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { translateIn } from '#i18n';
import { colors } from '#theme/foundations/colors';
import { useDisplayStore } from '#store/displayStore';
import AppearanceScreen from '../AppearanceScreen';

const t = translateIn('profile');

const swatch = (labelKey: 'labels.default' | 'storageLocationForm.colorBlue') =>
  within(screen.getByLabelText(t('appearance.brandColor'))).getByRole('radio', {
    name: t(labelKey),
  });

describe('each choice under its own heading', () => {
  it.each([
    'appearance.themeSection',
    'appearance.density',
    'appearance.fontScale',
  ] as const)('is a radio group a screen reader names "%s"', key => {
    renderOnDevice(<AppearanceScreen />);

    const group = screen.getByLabelText(t(key));
    expect(group).toHaveProp('accessibilityRole', 'radiogroup');
    expect(within(group).getAllByRole('radio').length).toBeGreaterThan(1);
  });
});

describe('the brand colour swatches', () => {
  it('announce each colour as a radio, the saved one checked', () => {
    useDisplayStore.setState({
      primaryColorOverride: colors.accentSwatches.blue,
    });
    renderOnDevice(<AppearanceScreen />);

    expect(swatch('storageLocationForm.colorBlue')).toBeChecked();
    expect(swatch('labels.default')).not.toBeChecked();
  });

  it('check Default when the saved colour is no longer offered', () => {
    // Teal, removed because no content reads on it at AA.
    useDisplayStore.setState({ primaryColorOverride: '#0D9488' });
    renderOnDevice(<AppearanceScreen />);

    expect(swatch('labels.default')).toBeChecked();
  });
});
