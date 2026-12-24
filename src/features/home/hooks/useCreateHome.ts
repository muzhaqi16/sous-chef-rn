import type { CreateHomeInputs } from '#features/home/offline/localWrites';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import type { SettledFailure } from '#apollo/utils/settleMutation';
import { generateEntityId } from '#utils/generateEntityId';
import { useUser } from '#store/useAppStore';
import type { NewHome } from '#entities/home/domain/home';
import { useTranslation } from '#i18n';
import { createHomeWrite } from '#features/home/offline/localWrites';

/** A create's verdict, plus the id it minted — the home's id, queued or not. */
export type CreateHomeOutcome =
  | { status: 'ok'; id: string }
  /** `failure` is localized copy the caller presents; never the server's `message`. */
  | { status: 'rejected'; id: string; failure: SettledFailure };

/**
 * The one home create. Local-first: the home and the creator's Owner
 * membership are written under a minted id before firing.
 * `shouldCreateDefaultPantry` is forced OFF — a server-minted pantry id is one no
 * offline pantry write could name as its parent.
 */
export function useCreateHome() {
  const { t } = useTranslation('home');
  const user = useUser();
  const create = useLocalWrite(createHomeWrite, {
    fallback: t('errors.createHomeFailed'),
    present: 'none',
  });

  /** `fallback` is the copy for a failure its code does not describe. */
  const createHome = async (
    home: NewHome,
    fallback: string = t('errors.createHomeFailed'),
  ): Promise<CreateHomeOutcome> => {
    const id = generateEntityId();
    const inputs: CreateHomeInputs = {
      home: {
        id,
        name: home.name,
        description: home.description,
        type: home.type,
        isPublic: home.isPublic,
        isJoinLinkEnabled: home.isJoinLinkEnabled,
        tags: home.tags?.slice(),
        shouldCreateDefaultPantry: false,
      },
      creator: user
        ? { id: user.id, email: user.email, displayName: user.displayName }
        : undefined,
      now: new Date().toISOString(),
    };
    const settled = await create.send({ input: inputs.home }, inputs, {
      settle: { fallback },
    });

    if (settled.failure) {
      return { status: 'rejected', id, failure: settled.failure };
    }
    return { status: 'ok', id };
  };

  return { createHome, creating: create.sending };
}

/** The create this hook returns, for callers that pass it on. */
export type CreateHomeFn = ReturnType<typeof useCreateHome>['createHome'];
