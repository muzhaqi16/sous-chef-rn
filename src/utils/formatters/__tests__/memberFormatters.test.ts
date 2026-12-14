import type { CollaboratorDisplayShape } from '../memberFormatters';
import { getCollaboratorDisplayName, personName } from '../memberFormatters';
import { t } from '#i18n';

type CollaboratorUser = NonNullable<CollaboratorDisplayShape['collaborator']>;
type CollaboratorProfile = NonNullable<CollaboratorUser['profile']>;

function makeProfile(
  overrides: Partial<CollaboratorProfile> = {},
): CollaboratorProfile {
  return {
    id: 'p1',
    displayName: null,
    avatar: null,
    ...overrides,
  };
}

function makeUser(overrides: Partial<CollaboratorUser> = {}): CollaboratorUser {
  return {
    id: 'u1',
    email: 'user@example.com',
    displayName: null,
    profile: null,
    ...overrides,
  };
}

function makeCollaborator(
  overrides: Partial<CollaboratorDisplayShape> = {},
): CollaboratorDisplayShape {
  return {
    email: null,
    collaboratorId: null,
    collaborator: null,
    ...overrides,
  };
}

describe('getCollaboratorDisplayName', () => {
  it('returns "You" when collaboratorId matches current user', () => {
    const collab = makeCollaborator({
      collaboratorId: 'u1',
      collaborator: makeUser({
        email: 'me@example.com',
        profile: makeProfile({ displayName: 'Me' }),
      }),
    });
    expect(getCollaboratorDisplayName(collab, t, 'u1')).toBe('You');
  });

  // The reported defect: the API withholds `profile` for a private user, so the
  // name fell through to the invite email's local part ("artanmuzhaqi" where
  // "Tani" belonged). `User.displayName` is the field that crosses.
  it('reads the sharing-gated name when the private profile is withheld', () => {
    const collaborator = makeCollaborator({
      email: 'artanmuzhaqi@gmail.com',
      collaboratorId: 'u1',
      collaborator: makeUser({ email: null, displayName: 'Tani' }),
    });

    expect(getCollaboratorDisplayName(collaborator, t)).toBe('Tani');
  });

  it('skips a blank collaborator displayName', () => {
    const collab = makeCollaborator({
      email: 'invite@example.com',
      collaborator: makeUser({
        email: null,
        displayName: '',
        profile: makeProfile({ displayName: 'Artan M' }),
      }),
    });
    expect(getCollaboratorDisplayName(collab, t)).toBe('Artan M');
  });

  it('prefers collaborator.profile.displayName', () => {
    const collab = makeCollaborator({
      email: 'invite@example.com',
      collaboratorId: 'u2',
      collaborator: makeUser({
        id: 'u2',
        email: 'real@example.com',
        profile: makeProfile({ displayName: 'Artan M' }),
      }),
    });
    expect(getCollaboratorDisplayName(collab, t)).toBe('Artan M');
  });

  it('falls back to email username when collaborator user has no displayName', () => {
    const collab = makeCollaborator({
      email: 'invite@example.com',
      collaboratorId: 'u2',
      collaborator: makeUser({
        id: 'u2',
        email: 'john.doe@example.com',
        profile: makeProfile({ displayName: null }),
      }),
    });
    expect(getCollaboratorDisplayName(collab, t)).toBe('john.doe');
  });

  it('uses top-level email username for pending invites (no linked user)', () => {
    const collab = makeCollaborator({
      email: 'artan@muzhaqi.com',
      collaboratorId: null,
      collaborator: null,
    });
    expect(getCollaboratorDisplayName(collab, t)).toBe('artan');
  });

  it('returns "Unknown" when no email or collaborator info exists', () => {
    const collab = makeCollaborator();
    expect(getCollaboratorDisplayName(collab, t)).toBe('Unknown');
  });

  it('does not return "You" when no currentUserId provided', () => {
    const collab = makeCollaborator({
      collaboratorId: 'u1',
      collaborator: makeUser({ email: 'test@example.com' }),
    });
    expect(getCollaboratorDisplayName(collab, t)).not.toBe('You');
  });

  it('does not return "You" when collaboratorId does not match current user', () => {
    const collab = makeCollaborator({
      collaboratorId: 'u1',
      collaborator: makeUser({ email: 'test@example.com' }),
    });
    expect(getCollaboratorDisplayName(collab, t, 'different-id')).not.toBe(
      'You',
    );
  });
});

describe('personName', () => {
  // A private profile comes back null to the people the user shares with;
  // `User.displayName` is the name they are owed.
  it('names a person whose profile is private by their shared displayName', () => {
    expect(personName({ displayName: 'Tani', profile: null })).toBe('Tani');
  });

  it("falls back to the profile's name, then the reader's own email", () => {
    expect(
      personName({ displayName: ' ', profile: { displayName: 'John' } }),
    ).toBe('John');
    expect(personName({ displayName: null, email: 'me@example.com' })).toBe(
      'me@example.com',
    );
  });

  it('names no one when nothing is readable', () => {
    expect(personName({ displayName: null, profile: null })).toBeUndefined();
    expect(personName(null)).toBeUndefined();
  });
});
