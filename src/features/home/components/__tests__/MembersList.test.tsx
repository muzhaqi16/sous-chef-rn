import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { MembersList } from '../MembersList';
import type { InviteStatus } from '#entities/home/domain/home';
import { lightTheme } from '#theme/themes';

describe('MembersList', () => {
  it.each<[InviteStatus, string, string]>([
    ['PENDING', 'Invited', lightTheme.colors.warning],
    ['ACCEPTED', 'Accepted', lightTheme.colors.success],
    ['DECLINED', 'Declined', lightTheme.colors.danger],
    ['REVOKED', 'Revoked', lightTheme.colors.textTertiary],
  ])(
    'paints a %s invite chip, name and status, in its tone',
    (status, label, color) => {
      render(
        <MembersList
          members={[]}
          invites={[
            {
              id: 'invite-1',
              email: 'alice@example.com',
              recipientName: 'Alice',
              status,
            },
          ]}
        />,
      );

      expect(screen.getByText('Alice')).toHaveStyle({ color });
      expect(screen.getByText(label)).toHaveStyle({ color });
    },
  );
});
