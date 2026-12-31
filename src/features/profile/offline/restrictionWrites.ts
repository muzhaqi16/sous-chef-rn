import { useApolloClient } from '@apollo/client/react';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { isGoneCode } from '#apollo/utils/settleMutation';
import { isVersionConflictCode } from '#apollo/utils/versionConflict';
import { restrictionLabel, restrictionLabelKey } from '#domain/dietary';
import type { DietaryRestrictionFields } from '#entities/account/accountRows.generated';
import type { RestrictionSeverity } from '#entities/account/domain/dietaryRestriction';
import type {
  RestrictionChange,
  RestrictionOutcome,
  SeenRestriction,
} from '#features/profile/domain/restrictionChange';
import type {
  AddRestrictionInput,
  RemoveRestrictionInput,
  RestrictionChangeInput,
  UpdateRestrictionInput,
} from '#graphql/generated/schemaTypes';
import { readFeedAgain } from '#hooks/data/feedState';
import { useCatalogName } from '#hooks/data/useCatalogName';
import { useTranslation } from '#i18n';
import { chunked } from '#utils/chunked';
import {
  addDietaryRestrictionWrite,
  bulkUpdateDietaryRestrictionsWrite,
  removeDietaryRestrictionWrite,
  updateDietaryRestrictionWrite,
} from './localWrites';
import { raisesLeft, severityChangeInput } from './restrictionRaises';
import { newRestrictionRow, restrictionKindInputOf } from './restrictionRow';

/** The API's cap on the changes one request makes. */
const CHANGES_PER_SAVE = 100;

/** A restriction as the person sees it. */
type HeldRestriction = Parameters<typeof restrictionLabel>[0] & {
  readonly id: string;
  readonly severity: RestrictionSeverity;
};

/** A change as it is sent, and what the device shows and calls it meanwhile. */
type ReadyChange = { itemName?: string } & (
  | {
      add: AddRestrictionInput & { id: string };
      row?: DietaryRestrictionFields;
    }
  | { change: UpdateRestrictionInput }
  | { removal: RemoveRestrictionInput }
);

/** What the server made of one change. */
interface Answer {
  /** Set for one it did not take. */
  refusal?: { code: string | null };
  /** What stands for a new one, which may be another held already. */
  stands?: { id: string; severity: RestrictionSeverity } | null;
}

const listedAs = (ready: ReadyChange): RestrictionChangeInput => {
  if ('add' in ready) return { newRestriction: ready.add };
  if ('change' in ready) return { severityChange: ready.change };
  return { removal: ready.removal };
};

const rowIdOf = (ready: ReadyChange): string => {
  if ('add' in ready) return ready.add.id;
  return 'change' in ready ? ready.change.id : ready.removal.id;
};

const refusedAs = (code: string | null = null): Answer => ({
  refusal: { code },
});

/** Another device took the restriction off, unseen here. */
const isGone = ({ refusal }: Answer): boolean =>
  !!refusal && isGoneCode(refusal.code);

/** Another device changed the restriction, unseen here. */
const isChanged = ({ refusal }: Answer): boolean =>
  !!refusal && isVersionConflictCode(refusal.code);

/**
 * Sends changes to what the person restricts: one as its own write, several in
 * one request, each settling by itself. Nothing is told here: a caller says
 * what failed in its words. `held` names the ones changed.
 */
export function useRestrictionWrites(held: readonly HeldRestriction[]) {
  const { t } = useTranslation('profile');
  const client = useApolloClient();
  const nameOf = useCatalogName();
  const fallback = t('errors.codes.genericRetry');
  const adding = useLocalWrite(addDietaryRestrictionWrite, {
    fallback,
    present: 'none',
  });
  const changing = useLocalWrite(updateDietaryRestrictionWrite, {
    fallback,
    present: 'none',
  });
  const removing = useLocalWrite(removeDietaryRestrictionWrite, {
    fallback,
    removal: true,
    present: 'none',
  });
  const changingMany = useLocalWrite(bulkUpdateDietaryRestrictionsWrite, {
    fallback,
    present: 'none',
  });

  // A restriction is changed or removed only as the person saw it: an allergy
  // another device made of it since stands.
  const seenOf = ({ id, seen }: SeenRestriction) =>
    seen ?? held.find(row => row.id === id)?.severity;
  const asSeen = (change: SeenRestriction): RemoveRestrictionInput => ({
    id: change.id,
    expectedSeverity: seenOf(change),
  });

  const readied = (change: RestrictionChange): ReadyChange => {
    if (change.type !== 'add') {
      const changed = held.find(({ id }) => id === change.id);
      const itemName = changed && restrictionLabel(changed, t);
      return change.type === 'remove'
        ? { itemName, removal: asSeen(change) }
        : { itemName, change: severityChangeInput(change, seenOf(change)) };
    }
    const { id, restriction, severity, notes, replaces } = change;
    const row = newRestrictionRow(
      client.cache,
      id,
      restriction,
      severity,
      notes,
    );
    const food = row?.item && nameOf(row.item);
    return {
      itemName:
        restriction.item === undefined
          ? t(restrictionLabelKey(restriction))
          : food ?? undefined,
      row,
      add: {
        id,
        restrictionKind: restrictionKindInputOf(restriction),
        severity,
        notes,
        replaces: replaces && asSeen(replaces),
      },
    };
  };

  const sendOne = async (ready: ReadyChange): Promise<Answer> => {
    const fields = { itemName: ready.itemName };
    if ('add' in ready) {
      const { status, data, failure } = await adding.send(
        { input: ready.add },
        { row: ready.row, fields },
      );
      if (status === 'failed') return refusedAs(failure?.code);
      const answer = data?.addRestriction;
      return {
        stands:
          answer?.__typename === 'AddRestrictionPayload'
            ? answer.dietaryRestriction
            : null,
      };
    }
    const { status, failure } =
      'change' in ready
        ? await changing.send({ input: ready.change }, { fields })
        : await removing.send({ input: ready.removal }, { fields });
    return status === 'failed' ? refusedAs(failure?.code) : {};
  };

  const sendMany = async (page: readonly ReadyChange[]): Promise<Answer[]> => {
    const { status, data, refusedElements } = await changingMany.send(
      { input: { restrictionChanges: page.map(listedAs) } },
      {
        added: page.flatMap(ready => ('row' in ready ? ready.row ?? [] : [])),
        rows: page.map(ready => ({
          id: rowIdOf(ready),
          itemName: ready.itemName,
        })),
      },
    );
    const answer = data?.bulkUpdateRestrictions;
    const results =
      answer?.__typename === 'BulkUpdateRestrictionsPayload'
        ? answer.results
        : [];
    return page.map((_ready, at): Answer => {
      const refused = refusedElements?.get(at);
      if (status === 'failed' || refused) return refusedAs(refused?.code);
      const result = results.find(({ index }) => index === at);
      return { stands: result?.dietaryRestriction };
    });
  };

  const send = async (changes: readonly ReadyChange[]): Promise<Answer[]> => {
    const answers: Answer[] = [];
    for (const page of chunked(changes, CHANGES_PER_SAVE)) {
      const [only, ...others] = page;
      if (only && others.length === 0) answers.push(await sendOne(only));
      else answers.push(...(await sendMany(page)));
    }
    return answers;
  };

  /** What became of each change, in their order. */
  const save = async (
    changes: readonly RestrictionChange[],
  ): Promise<RestrictionOutcome[]> => {
    const ready = changes.map(readied);
    const answers = await send(ready);
    // A write still queued has no answer: its replay raises what is left.
    const raises = raisesLeft(
      answers.flatMap(({ stands }, at) => {
        const sent = ready[at];
        return stands && sent && 'add' in sent
          ? [{ at, asked: sent.add, stands, itemName: sent.itemName }]
          : [];
      }),
    );
    const raised = await send(
      raises.map(({ input, adds: [{ itemName }] }) => ({
        itemName,
        change: input,
      })),
    );
    const settled = answers.map(
      (answer, at) =>
        raised.find(
          ({ refusal }, place) =>
            refusal && raises[place]?.adds.some(add => add.at === at),
        ) ?? answer,
    );
    const isStale = settled.some(answer => isGone(answer) || isChanged(answer));
    const latest = isStale ? await readFeedAgain() : null;
    return settled.map((answer, at) => {
      if (!answer.refusal) return 'saved';
      if (isChanged(answer) && !latest?.error) return 'changed';
      return changes[at]?.type === 'severity' && isGone(answer)
        ? 'gone'
        : 'failed';
    });
  };

  return { save };
}
