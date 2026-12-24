import type { ListCollaborator } from '#entities/shoppingList/domain/collaborator';
import type { Translate } from '#i18n/types';
import { firstNonBlank } from '#domain/firstNonBlank';

/** What a row names a person by; the queries that name one select these. */
export type NamedPerson = {
  displayName?: string | null;
  email?: string | null;
  profile?: { displayName?: string | null } | null;
};

/**
 * The name a row shows for a person, or undefined when none is readable.
 * `User.displayName` follows the sharing relationship, so it resolves where a
 * private `profile` comes back null; `email` is only ever the reader's own.
 */
export function personName(
  person: NamedPerson | null | undefined,
): string | undefined {
  return firstNonBlank(
    person?.displayName,
    person?.profile?.displayName,
    person?.email,
  );
}

export type CollaboratorDisplayShape = Pick<
  ListCollaborator,
  'email' | 'collaboratorId' | 'collaborator'
>;

/**
 * `User.displayName` first: it follows the SHARING relationship, so it resolves
 * even when a private `profile` comes back null. Then the profile; the email's
 * local part is the last resort.
 */
export function getCollaboratorDisplayName(
  collaborator: CollaboratorDisplayShape,
  translate: Translate<'common'>,
  currentUserId?: string,
): string {
  if (currentUserId && collaborator.collaboratorId === currentUserId) {
    return translate('homeDetail.youLabel');
  }

  const email = collaborator.collaborator?.email ?? collaborator.email ?? null;

  return (
    firstNonBlank(
      collaborator.collaborator?.displayName,
      collaborator.collaborator?.profile?.displayName,
      email?.split('@')[0],
      email,
    ) ?? translate('labels.unknown')
  );
}
