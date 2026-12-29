import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { RecipeInstructions } from '../RecipeInstructions';

describe('RecipeInstructions', () => {
  it('shows each step with the number the server gave it, under its heading', () => {
    render(
      <RecipeInstructions
        instructions={[
          { number: 1, text: 'Season the chicken', section: null },
          { number: 2, text: 'Heat the oil', section: 'Sauce' },
          { number: 3, text: 'Add the garlic', section: 'Sauce' },
          { number: 4, text: 'Pour it over', section: 'To serve' },
        ]}
      />,
    );

    expect(screen.getByText('Season the chicken')).toBeTruthy();
    expect(screen.getByText('Heat the oil')).toBeTruthy();
    expect(screen.getByText('2.')).toBeTruthy();
    // Steps under one heading show it once, above the first.
    expect(
      screen.getAllByRole('header').map(node => String(node.props.children)),
    ).toEqual(['Instructions', 'Sauce', 'To serve']);
  });

  it('renders nothing for a recipe with no steps', () => {
    render(<RecipeInstructions instructions={[]} />);

    expect(screen.toJSON()).toBeNull();
  });
});
