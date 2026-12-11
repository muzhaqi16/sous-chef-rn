import { getMemberDisplayName, type Member } from '../memberName';
import { t } from '#i18n';

function makeMember(overrides: Partial<Member> = {}): Member {
  return {
    id: 'm1',
    role: 'MEMBER',
    status: 'ACTIVE',
    ...overrides,
  };
}

describe('getMemberDisplayName', () => {
  it('returns "You" for current user', () => {
    const member = makeMember({
      user: { id: 'u1', email: 'test@example.com' },
    });
    expect(getMemberDisplayName(member, t, 'u1')).toBe('You');
  });

  it('prefers member.displayName', () => {
    const member = makeMember({
      displayName: 'Custom Name',
      user: {
        id: 'u2',
        email: 'test@example.com',
        profile: { displayName: 'Profile Name' },
      },
    });
    expect(getMemberDisplayName(member, t, 'different-user')).toBe(
      'Custom Name',
    );
  });

  // `User.displayName` follows the SHARING relationship, so it survives a
  // private profile where `profile` comes back null. Without reading it, a
  // housemate who keeps their profile private is rendered as their email's
  // local part — an account id where a person's name belongs.
  it('prefers the sharing-gated user displayName over the email', () => {
    const member = makeMember({
      displayName: null,
      user: {
        id: 'u1',
        email: 'artanmuzhaqi@gmail.com',
        displayName: 'Tani',
        profile: null,
      },
    });

    expect(getMemberDisplayName(member, t)).toBe('Tani');
  });

  // The server accepts a blank display name, so `''` must not win over a real one.
  it('skips a blank member displayName', () => {
    const member = makeMember({
      displayName: '',
      user: { id: 'u1', email: 'test@example.com', displayName: '  ' },
    });

    expect(getMemberDisplayName(member, t)).toBe('test');
  });

  it('falls back to profile displayName', () => {
    const member = makeMember({
      user: {
        id: 'u2',
        email: 'test@example.com',
        profile: { displayName: 'Profile Name' },
      },
    });
    expect(getMemberDisplayName(member, t)).toBe('Profile Name');
  });

  it('falls back to email username part', () => {
    const member = makeMember({
      user: {
        id: 'u2',
        email: 'john.doe@example.com',
        profile: null,
      },
    });
    expect(getMemberDisplayName(member, t)).toBe('john.doe');
  });

  it('falls back to full email when no @ present', () => {
    const member = makeMember({
      user: {
        id: 'u2',
        email: 'noemail',
        profile: null,
      },
    });
    // 'noemail'.split('@')[0] = 'noemail' which is truthy, so it returns that
    expect(getMemberDisplayName(member, t)).toBe('noemail');
  });

  it('falls back to the shared unknown label when no info available', () => {
    const member = makeMember({
      user: null,
    });
    expect(getMemberDisplayName(member, t)).toBe('Unknown');
  });

  it('does not return "You" when no currentUserId provided', () => {
    const member = makeMember({
      user: { id: 'u1', email: 'test@example.com' },
    });
    const result = getMemberDisplayName(member, t);
    expect(result).not.toBe('You');
  });

  it('does not return "You" when user IDs do not match', () => {
    const member = makeMember({
      user: { id: 'u1', email: 'test@example.com' },
    });
    expect(getMemberDisplayName(member, t, 'different-id')).not.toBe('You');
  });
});
