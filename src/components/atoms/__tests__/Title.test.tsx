import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { Title } from '../Title';

describe('Title', () => {
  it('renders children text', () => {
    render(<Title>My Title</Title>);
    expect(screen.getByText('My Title')).toBeTruthy();
  });

  it('renders different text', () => {
    render(<Title>Settings</Title>);
    expect(screen.getByText('Settings')).toBeTruthy();
  });
});
