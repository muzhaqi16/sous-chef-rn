/** What a share code opens: a home to join, or a shopping list. */
export type ShareLinkTarget = 'HOME_JOIN' | 'LIST_JOIN';

/** What a share code shows before anyone joins through it. */
export interface ShareLinkPreview {
  readonly targetType: ShareLinkTarget;
  readonly name: string;
  /** How many belong to it, where the server says. */
  readonly memberCount: number | null;
  /** The home a join code opens; null for a list's share code. */
  readonly homeId: string | null;
  /** Whether the person is already in it: the API refuses them the join. */
  readonly isAlreadyMember: boolean;
}

/** What `link` shows, in the app's terms; null for no match. */
export function shareLinkPreview(
  link: ShareLinkPreview | null | undefined,
): ShareLinkPreview | null {
  return link
    ? {
        targetType: link.targetType,
        name: link.name,
        memberCount: link.memberCount,
        homeId: link.homeId,
        isAlreadyMember: link.isAlreadyMember,
      }
    : null;
}

/** The home a join code previews; null for a list's share code or no match. */
export function homeLink(
  link: ShareLinkPreview | null | undefined,
): ShareLinkPreview | null {
  return link?.targetType === 'HOME_JOIN' ? shareLinkPreview(link) : null;
}
