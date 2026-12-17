'use no memo';
import React from 'react';
import { render } from '@testing-library/react-native';
import { CardLeftSlot } from '../CardLeftSlot';

describe('CardLeftSlot', () => {
  it('renders the image when there is a URL', () => {
    const { toJSON } = render(
      <CardLeftSlot imageUrl="https://example.com/img.jpg" />,
    );
    expect(toJSON()).not.toBeNull();
  });

  it('renders nothing when there is no photo: no placeholder, no stand-in', () => {
    const { toJSON } = render(<CardLeftSlot imageUrl={null} />);
    expect(toJSON()).toBeNull();
  });
});
