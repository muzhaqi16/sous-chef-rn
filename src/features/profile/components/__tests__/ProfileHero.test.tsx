import React from 'react';
import { render, screen, userEvent } from '@testing-library/react-native';
import { useSharedValue } from 'react-native-reanimated';
import { logger } from '#utils/environment';
import {
  ProfileHero,
  type ProfileHeroProps,
} from '#features/profile/components/ProfileHero';

// The device cannot load a picture: the native image view fails as it mounts.
jest.mock('react-native-turbo-image', () => {
  const R = jest.requireActual<typeof import('react')>('react');
  const { View } = require('react-native');
  class FailingImage extends R.Component<{
    onFailure?: (event: object) => void;
  }> {
    override componentDidMount() {
      this.props.onFailure?.({ nativeEvent: { error: 'unreachable' } });
    }
    override render() {
      return R.createElement(View, this.props);
    }
  }
  return { __esModule: true, default: FailingImage };
});

const Hero = (props: Omit<ProfileHeroProps, 'scrollY'>) => {
  const scrollY = useSharedValue(0);
  return <ProfileHero {...props} scrollY={scrollY} />;
};

describe('ProfileHero', () => {
  const defaultProps = {
    name: 'John Doe',
    onAvatarPress: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders the name and the subtitle', () => {
    render(<Hero {...defaultProps} subtitle="john@example.com" />);
    expect(screen.getByText('John Doe')).toBeVisible();
    expect(screen.getByText('john@example.com')).toBeVisible();
  });

  it('omits the subtitle when none is given', () => {
    render(<Hero {...defaultProps} />);
    expect(screen.queryByText('john@example.com')).toBeNull();
  });

  it('carries no navigation controls of its own', () => {
    render(<Hero {...defaultProps} />);
    expect(screen.queryByLabelText('Go back')).toBeNull();
    expect(screen.queryByLabelText('More options')).toBeNull();
  });

  it('opens the photo flow from the avatar', async () => {
    const user = userEvent.setup();
    render(<Hero {...defaultProps} />);
    await user.press(screen.getByRole('button', { name: 'Change photo' }));
    expect(defaultProps.onAvatarPress).toHaveBeenCalledTimes(1);
  });

  it('reports an avatar that fails to load, and still offers a new photo', () => {
    render(
      <Hero {...defaultProps} avatarUrl="https://example.com/broken.jpg" />,
    );

    expect(logger.warn).toHaveBeenCalledWith(
      'Avatar image failed to load:',
      'https://example.com/broken.jpg',
    );
    expect(screen.getByRole('button', { name: 'Change photo' })).toBeVisible();
  });
});
