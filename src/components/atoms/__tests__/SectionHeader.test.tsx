import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { SectionHeader } from '../SectionHeader';

describe('SectionHeader', () => {
  // A screen reader moves through a page by its headings; a section's title is
  // one in either treatment.
  it.each<'title' | 'overline'>(['title', 'overline'])(
    'is a heading as a %s',
    variant => {
      render(<SectionHeader variant={variant}>Ingredients</SectionHeader>);

      expect(
        screen.getByRole('header', { name: 'Ingredients' }),
      ).toBeOnTheScreen();
    },
  );
});
