import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import type { MembershipRole } from '#entities/home/domain/home';
import { translateIn } from '#i18n';
import { aHome } from '#/test-utils/builders/home';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { HomeMemberCard } from '../HomeMemberCard';
import type { HomeViewer } from '#features/home/domain/homePermissions';

const t = translateIn('home');

const viewerAs = (
  role: MembershipRole,
  flags: Partial<HomeViewer> = {},
): HomeViewer => ({
  role,
  canManageHome: false,
  canViewPantry: true,
  canEditPantry: false,
  canAddItems: true,
  canRemoveItems: false,
  canInviteOthers: false,
  ...flags,
});

function renderCard(
  transferDisabled: boolean,
  onTransfer: () => void,
  viewer: HomeViewer = viewerAs('OWNER'),
  memberRole: MembershipRole = 'MEMBER',
) {
  const onChangeRole = jest.fn();
  const onRemove = jest.fn();
  renderOnDevice(
    <HomeMemberCard
      memberId="member-home-1-user-2"
      displayName="Jane"
      isCurrentUser={false}
      viewer={viewer}
      onUpdatePermission={jest.fn()}
      onChangeRole={onChangeRole}
      onRemove={onRemove}
      onTransferOwnership={onTransfer}
      transferDisabled={transferDisabled}
    />,
    {
      seed: [
        aHome({
          id: 'home-1',
          members: [{ userId: 'user-2', name: 'Jane', role: memberRole }],
        }),
      ],
    },
  );
  const row = memberRow();
  if (row) fireEvent.press(row);
  return { onChangeRole, onRemove };
}

const memberRow = () => screen.queryByRole('button', { name: /Jane/ });

describe('HomeMemberCard', () => {
  it('offers "Make Owner" to the owner when no transfer is running', () => {
    const onTransfer = jest.fn();
    renderCard(false, onTransfer);

    const makeOwner = screen.getByRole('button', { name: /Make Owner/ });
    expect(makeOwner).toBeEnabled();
    fireEvent.press(makeOwner);
    expect(onTransfer).toHaveBeenCalledTimes(1);
  });

  it('disables "Make Owner" while another transfer is in flight', () => {
    const onTransfer = jest.fn();
    renderCard(true, onTransfer);

    const makeOwner = screen.getByRole('button', { name: /Make Owner/ });
    expect(makeOwner).toBeDisabled();
    fireEvent.press(makeOwner);
    expect(onTransfer).not.toHaveBeenCalled();
  });

  it('sets a role from the sheet, and not the one the member holds', () => {
    const { onChangeRole } = renderCard(false, jest.fn());

    fireEvent.press(screen.getByText(t('labels.guest')));
    expect(onChangeRole).toHaveBeenCalledWith('GUEST');

    onChangeRole.mockClear();
    fireEvent.press(screen.getAllByText(t('labels.member')).at(-1)!);
    expect(onChangeRole).not.toHaveBeenCalled();
  });

  it('removes from the sheet', () => {
    const { onRemove } = renderCard(false, jest.fn());

    fireEvent.press(screen.getByRole('button', { name: t('labels.remove') }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  // The API's roster ceiling: below OWNER a manager reaches only roles under
  // their own, and switches on only flags they hold.
  it('lets an admin manage a member', () => {
    renderCard(false, jest.fn(), viewerAs('ADMIN'));

    expect(memberRow()).toBeOnTheScreen();
    expect(screen.getByText(t('labels.role'))).toBeOnTheScreen();
    expect(screen.queryByText(t('homeDetail.makeOwner'))).toBeNull();
  });

  it('does not let an admin manage another admin', () => {
    renderCard(false, jest.fn(), viewerAs('ADMIN'), 'ADMIN');

    expect(memberRow()).toBeNull();
    expect(screen.queryByText(t('labels.role'))).toBeNull();
  });

  it('does not let a member holding canManageHome manage a peer', () => {
    renderCard(false, jest.fn(), viewerAs('MEMBER', { canManageHome: true }));

    expect(memberRow()).toBeNull();
  });

  it("disables switching on a flag the admin doesn't hold", () => {
    renderCard(false, jest.fn(), viewerAs('ADMIN'));

    expect(
      screen.getByRole('switch', { name: t('homeDetail.permInviteOthers') }),
    ).toBeDisabled();
    expect(
      screen.getByRole('switch', { name: t('labels.canAddItems') }),
    ).toBeEnabled();
  });
});
