import type { DocumentNode } from 'graphql';
import { makeCache } from '#apollo/cache';
import { operationNameOf } from '#apollo/utils/documentOperation';
import type { PendingWrite } from '#replica/pendingWrite';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import { prepareReplay } from '#apollo/offlineQueue/prepareReplay';
import {
  makeQueuedMutation,
  queuedMutationFor,
} from '#/test-utils/queuedMutation';
import { restrictionsAnswered } from '#/test-utils/builders/restrictions';
import { completeSeed, landListSeed } from '#/test-utils/scopeRowSeed';
import {
  dropReplicaForSeeds,
  landListRows,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import {
  brandListEntryRows,
  brandListRows,
  dietaryRestrictionRows,
  type BrandListEntryFields,
  type DietaryRestrictionFields,
} from '#entities/account/accountRows.generated';
import {
  DISLIKED_FOOD_TABLE,
  dislikedFoodRows,
  type DislikedFoodFields,
} from '#entities/dislikedFood/dislikedFoodRows.generated';
import { dislikeIdOf } from '#features/profile/offline/dislikedFoodRow';
import { UpdateFoodDislikeDocument } from '#features/profile/hooks/useFoodDislikes.generated';
import {
  AddDietaryRestrictionDocument,
  BulkUpdateDietaryRestrictionsDocument,
  RemoveDietaryRestrictionDocument,
  UpdateDietaryRestrictionDocument,
} from '#operations/user/user.generated';
import {
  Diet,
  RestrictionSeverity,
  type RestrictionChangeInput,
} from '#graphql/generated/schemaTypes';
import {
  AddBrandToListDocument,
  CreateBrandListDocument,
  DeleteBrandListDocument,
  RemoveBrandFromListDocument,
} from '#features/profile/hooks/useBrandLists.generated';

let sent = 0;

const writes = () => {
  const held = heldReplicaWrites();
  if (!held) throw new Error('the replica is open');
  return held;
};

const db = () => {
  const store = heldReplica();
  if (!store) throw new Error('the replica is open');
  return rowDb(store);
};

/** A write as the queue sends it, its rows applied at once. */
function begun(
  document: DocumentNode,
  input: Record<string, unknown>,
  inputs: object = {},
): PendingWrite {
  sent += 1;
  const operationName = operationNameOf(document);
  const variables = { input };
  const write: PendingWrite = {
    id: `write-${sent}`,
    operationName,
    document,
    variables,
    inputs: {
      ...inputs,
      ...writes().capture(operationName, variables, {
        given: {},
        cache: makeCache(),
      }),
    },
  };
  writes().begin(write);
  return write;
}

const answered = (write: PendingWrite, data: Record<string, unknown>) => {
  writes().confirm(
    write.id,
    completeSeed(write.document, write.variables, data),
  );
};

const listIds = () =>
  db()
    .select()
    .from(brandListRows)
    .all()
    .map(r => r.id);
const entryIds = () =>
  db()
    .select()
    .from(brandListEntryRows)
    .all()
    .map(r => r.id);
const restrictionIds = () =>
  db()
    .select()
    .from(dietaryRestrictionRows)
    .all()
    .map(r => r.id);

beforeEach(() => {
  openReplicaForSeeds();
  landListSeed({
    __typename: 'BrandList',
    id: 'list-held',
    name: 'Avoid',
    enabled: true,
    entries: [
      {
        __typename: 'BrandListEntry',
        id: 'entry-held',
        reason: null,
        brand: { __typename: 'Brand', id: 'brand-held', name: 'SodaCo' },
      },
    ],
  });
  landListSeed({
    __typename: 'DietaryRestriction',
    id: 'held',
    diet: Diet.Vegetarian,
    intolerance: null,
    healthGoal: null,
    religiousDiet: null,
    item: null,
    severity: RestrictionSeverity.Preference,
  });
});

afterEach(() => {
  dropReplicaForSeeds();
});

describe('a brand list', () => {
  const create = () =>
    begun(
      CreateBrandListDocument,
      { id: 'list-new', name: 'Snacks', enabled: true },
      { row: { id: 'list-new', name: 'Snacks', enabled: true, version: 0 } },
    );

  it('shows a new one at once, and takes it back out when refused', () => {
    const write = create();
    expect(listIds()).toContain('list-new');

    writes().refuse(write.id);

    expect(listIds()).toEqual(['list-held']);
  });

  it('keeps a new one once answered', () => {
    answered(create(), {
      createBrandList: {
        __typename: 'CreateBrandListPayload',
        brandList: { id: 'list-new', name: 'Snacks', enabled: true },
      },
    });

    expect(listIds()).toContain('list-new');
    expect(writes().heldRow('list-new', 'BrandList')).toBeTruthy();
  });

  it('hides a deleted one with its brands, and puts both back when refused', () => {
    const write = begun(DeleteBrandListDocument, { id: 'list-held' });
    expect(listIds()).toEqual([]);
    expect(entryIds()).toEqual([]);

    writes().refuse(write.id);

    expect(listIds()).toEqual(['list-held']);
    expect(entryIds()).toEqual(['entry-held']);
  });

  it('keeps a deleted one gone, brands too, once answered by key', () => {
    answered(begun(DeleteBrandListDocument, { id: 'list-held' }), {
      deleteBrandList: {
        __typename: 'DeleteBrandListPayload',
        brandList: { id: 'list-held' },
      },
    });

    expect(listIds()).toEqual([]);
    expect(entryIds()).toEqual([]);
  });
});

describe('a brand on a list', () => {
  const entry: BrandListEntryFields = {
    id: 'entry-new',
    brandListId: 'list-held',
    reason: 'too salty',
    version: 0,
    brand: {
      __typename: 'Brand',
      id: 'brand-chips',
      name: 'ChipCo',
      version: 1,
    },
  };

  it('shows an added one at once, and takes it off when refused', () => {
    const write = begun(
      AddBrandToListDocument,
      {
        id: 'entry-new',
        brandListId: 'list-held',
        brandId: 'brand-chips',
        reason: 'too salty',
      },
      { row: entry },
    );
    expect(entryIds()).toEqual(['entry-held', 'entry-new']);

    writes().refuse(write.id);

    expect(entryIds()).toEqual(['entry-held']);
  });

  it('hides a removed one, and puts it back when refused', () => {
    const write = begun(RemoveBrandFromListDocument, { id: 'entry-held' });
    expect(entryIds()).toEqual([]);

    writes().refuse(write.id);

    expect(entryIds()).toEqual(['entry-held']);
  });
});

describe('a dietary restriction', () => {
  const vegan: DietaryRestrictionFields = {
    id: 'minted',
    createdAt: '2026-11-10T00:00:00.000Z',
    diet: Diet.Vegan,
    intolerance: null,
    healthGoal: null,
    religiousDiet: null,
    item: null,
    severity: RestrictionSeverity.Preference,
    notes: null,
  };
  const add = (row: DietaryRestrictionFields | undefined) =>
    begun(
      AddDietaryRestrictionDocument,
      {
        id: 'minted',
        restrictionKind: { diet: Diet.Vegan },
        severity: vegan.severity,
      },
      { row },
    );
  const addAnswer = {
    addRestriction: {
      __typename: 'AddRestrictionPayload',
      dietaryRestriction: { ...vegan, __typename: 'DietaryRestriction' },
    },
  };

  it('shows an added one at once, and takes it off when refused', () => {
    const write = add(vegan);
    expect(restrictionIds()).toEqual(['held', 'minted']);

    writes().refuse(write.id);

    expect(restrictionIds()).toEqual(['held']);
  });

  it('waits for the answer to show a food the device cannot name', () => {
    const write = add(undefined);
    expect(restrictionIds()).toEqual(['held']);

    answered(write, addAnswer);

    expect(restrictionIds()).toEqual(['held', 'minted']);
  });

  it('shows a new severity at once, and the old one when refused', () => {
    const severity = () =>
      db().select().from(dietaryRestrictionRows).get()?.severity;
    const write = begun(UpdateDietaryRestrictionDocument, {
      id: 'held',
      severity: RestrictionSeverity.Allergy,
    });
    expect(severity()).toBe(RestrictionSeverity.Allergy);

    writes().refuse(write.id);

    expect(severity()).toBe(RestrictionSeverity.Preference);
  });

  it('takes a removed one off, and puts it back when refused', () => {
    const write = begun(RemoveDietaryRestrictionDocument, { id: 'held' });
    expect(restrictionIds()).toEqual([]);

    writes().refuse(write.id);

    expect(restrictionIds()).toEqual(['held']);
  });

  it('keeps a removed one gone once its answer names it by key', () => {
    answered(begun(RemoveDietaryRestrictionDocument, { id: 'held' }), {
      removeRestriction: {
        __typename: 'RemoveRestrictionPayload',
        converged: false,
        dietaryRestriction: { __typename: 'DietaryRestriction', id: 'held' },
      },
    });

    expect(restrictionIds()).toEqual([]);
  });

  /** Each change that states the severity a restriction was seen at. */
  const changesSeenAt = (expectedSeverity: RestrictionSeverity) => {
    const seen = { id: 'held', expectedSeverity };
    const milder = { ...seen, severity: RestrictionSeverity.Preference };
    const swap = {
      id: 'minted',
      restrictionKind: { diet: Diet.Vegan },
      severity: RestrictionSeverity.Preference,
      replaces: seen,
    };
    return [
      { document: RemoveDietaryRestrictionDocument, input: seen },
      { document: UpdateDietaryRestrictionDocument, input: milder },
      { document: AddDietaryRestrictionDocument, input: swap },
      {
        document: BulkUpdateDietaryRestrictionsDocument,
        input: {
          restrictionChanges: [{ newRestriction: swap }, { removal: seen }],
        },
      },
    ];
  };

  const heldAs = (severity: RestrictionSeverity) =>
    landListSeed({
      __typename: 'DietaryRestriction',
      ...vegan,
      id: 'held',
      severity,
    });
  const shown = () =>
    db()
      .select()
      .from(dietaryRestrictionRows)
      .all()
      .map(({ id, severity }) => [id, severity]);
  const swapInputs = { row: vegan, added: [vegan], rows: [] };

  it('shows as it is held while a change that saw it at another severity waits', () => {
    heldAs('ALLERGY');

    const shownUnder = changesSeenAt('PREFERENCE').map(
      ({ document, input }) => {
        const write = begun(document, input, swapInputs);
        const meanwhile = shown();
        writes().refuse(write.id);
        return meanwhile;
      },
    );

    expect(shownUnder).toEqual(shownUnder.map(() => [['held', 'ALLERGY']]));
  });

  const seenAsGoal = {
    id: 'held',
    expectedSeverity: RestrictionSeverity.Goal,
  };
  const swapSeenAsGoal = {
    id: 'minted',
    restrictionKind: { diet: Diet.Vegan },
    severity: vegan.severity,
    replaces: seenAsGoal,
  };
  const batch = (change: RestrictionChangeInput) => {
    const input = { restrictionChanges: [change] };
    return {
      document: BulkUpdateDietaryRestrictionsDocument,
      input,
      answer: restrictionsAnswered(input),
    };
  };

  it.each([
    [
      'a removal',
      {
        document: RemoveDietaryRestrictionDocument,
        input: seenAsGoal,
        answer: {
          removeRestriction: {
            __typename: 'RemoveRestrictionPayload',
            dietaryRestriction: { id: 'held' },
          },
        },
      },
    ],
    [
      'one in its place',
      {
        document: AddDietaryRestrictionDocument,
        input: swapSeenAsGoal,
        answer: addAnswer,
      },
    ],
    ['a removal in a batch', batch({ removal: seenAsGoal })],
    ['one in its place in a batch', batch({ newRestriction: swapSeenAsGoal })],
  ])(
    'goes once the server takes %s, whatever severity it was seen at',
    (_label, { document, input, answer }) => {
      heldAs('ALLERGY');
      const write = begun(document, input, swapInputs);
      expect(shown()).toEqual([['held', 'ALLERGY']]);

      answered(write, answer);

      expect(restrictionIds()).not.toContain('held');
    },
  );

  // The person was told another device changed it, and chose to go ahead.
  it.each([
    ['is held at by then when the person sends it again', true, 'PREFERENCE'],
    ['was seen at when it replays on its own', false, 'ALLERGY'],
  ] as const)(
    'is changed as of the severity it %s',
    async (_label, overwrites, sentAt) => {
      const resent = await Promise.all(
        changesSeenAt('ALLERGY').map(({ document, input }) =>
          prepareReplay(
            makeQueuedMutation({
              ...queuedMutationFor(document),
              overwrites,
              variables: { input },
            }),
            { unitsRefreshed: false },
          ),
        ),
      );

      expect(resent).toEqual(
        changesSeenAt(sentAt).map(({ input }) => ({ input })),
      );
    },
  );
});

describe('a disliked food', () => {
  const ME = 'user-1';
  const rowOf = (itemId: string, name: string): DislikedFoodFields => ({
    id: dislikeIdOf(ME, itemId),
    itemId,
    food: {
      __typename: 'Item',
      id: itemId,
      name,
      displayNames: [],
      version: 1,
    },
    createdAt: '2026-11-10T00:00:00.000Z',
  });
  const mushrooms = rowOf('mushrooms', 'Mushrooms');
  const held = (row: DislikedFoodFields) =>
    landListRows([{ table: DISLIKED_FOOD_TABLE.name, row: { ...row } }]);
  const dislike = () =>
    begun(
      UpdateFoodDislikeDocument,
      { itemId: 'mushrooms', isDisliked: true },
      { userId: ME, row: mushrooms, fields: { itemName: 'Mushrooms' } },
    );
  const takeOff = () =>
    begun(
      UpdateFoodDislikeDocument,
      { itemId: 'mushrooms', isDisliked: false },
      { userId: ME, fields: { itemName: 'Mushrooms' } },
    );
  const answeredAs = (
    write: PendingWrite,
    itemId: string,
    isDisliked: boolean,
  ) =>
    answered(write, {
      updateFoodDislike: {
        __typename: 'UpdateFoodDislikePayload',
        itemId,
        isDisliked,
      },
    });
  const listed = () =>
    db()
      .select()
      .from(dislikedFoodRows)
      .all()
      .map(({ id, food: { name } }) => [id, name]);

  it('shows an added one at once, and keeps it once answered', () => {
    const write = dislike();
    expect(listed()).toEqual([['user:user-1:mushrooms', 'Mushrooms']]);

    answeredAs(write, 'mushrooms', true);

    expect(listed()).toEqual([['user:user-1:mushrooms', 'Mushrooms']]);
  });

  it('takes one off, puts it back when refused, and keeps it gone once answered', () => {
    held(mushrooms);
    const refused = takeOff();
    expect(listed()).toEqual([]);

    writes().refuse(refused.id);
    expect(listed()).toEqual([['user:user-1:mushrooms', 'Mushrooms']]);

    answeredAs(takeOff(), 'mushrooms', false);
    expect(listed()).toEqual([]);
  });

  it('holds a food answered under another id once, by that id and its own name', () => {
    answeredAs(dislike(), 'fungi', true);
    expect(listed()).toEqual([['user:user-1:fungi', 'Mushrooms']]);

    held(rowOf('fungi', 'Edible fungi'));
    answeredAs(dislike(), 'fungi', true);
    expect(listed()).toEqual([['user:user-1:fungi', 'Edible fungi']]);

    answeredAs(takeOff(), 'fungi', false);
    expect(listed()).toEqual([]);
  });

  it('follows the list as it stands when a change is sent twice', () => {
    answeredAs(dislike(), 'mushrooms', false);
    expect(listed()).toEqual([]);

    held(mushrooms);
    answeredAs(takeOff(), 'mushrooms', true);
    expect(listed()).toEqual([['user:user-1:mushrooms', 'Mushrooms']]);
  });
});
