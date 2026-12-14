import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { RecipeInstructions } from '../RecipeInstructions';

describe('RecipeInstructions', () => {
  it('shows each step with the number the server gave it', () => {
    render(
      <RecipeInstructions
        instructions={[
          { number: 1, text: 'Season the chicken' },
          { number: 2, text: 'Heat the oil' },
        ]}
      />,
    );

    expect(screen.getByText('Season the chicken')).toBeTruthy();
    expect(screen.getByText('Heat the oil')).toBeTruthy();
    expect(screen.getByText('2.')).toBeTruthy();
  });

  it('renders nothing for a recipe with no steps', () => {
    render(<RecipeInstructions instructions={[]} />);

    expect(screen.toJSON()).toBeNull();
  });
});
