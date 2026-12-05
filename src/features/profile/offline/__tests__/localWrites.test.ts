import type { DocumentNode } from 'graphql';
import { makeCache } from '#apollo/cache';
import { referenceReaderOf } from '#apollo/pendingWrites/pendingWrites';
import { operationNameOf } from '#apollo/utils/documentOperation';
import type { PendingWrite } from '#replica/pendingWrite';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import {
  completeSeed,
  landListSeed,
  seedQuery,
} from '#/test-utils/apolloMockProvider';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import {
  brandListEntryRows,
  brandListRows,
  dietaryRestrictionRows,
  type BrandListEntryFields,
  type DietaryRestrictionFields,
} from '#entities/user/accountRows.generated';
import {
  AddDietaryRestrictionDocument,
  RemoveDietaryRestrictionDocument,
  UpdateDietaryProfileDocument,
} from '#operations/user/user.generated';
import {
  Diet,
  ReligiousDiet,
  RestrictionSeverity,
} from '#graphql/generated/schemaTypes';
import { RecipeSuggestionsDocument } from '#features/recipes/hooks/useServerRecipeSuggestions.generated';
import { CatalogRecipesByIngredientsDocument } from '#features/recipes/hooks/useCatalogDiscovery.generated';
import {
  AddBrandToListDocument,
  CreateBrandListDocument,
  DeleteBrandListDocument,
  RemoveBrandFromListDocument,
} from '#features/profile/hooks/useBrandLists.generated';
import {
  addDietaryRestrictionWrite,
  removeDietaryRestrictionWrite,
  updateDietaryProfileWrite,
} from '../localWrites';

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
        reference: referenceReaderOf(makeCache()),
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
      { id: 'minted', kind: { diet: Diet.Vegan }, severity: vegan.severity },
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
});

describe('what the server screened by the restrictions before', () => {
  /** The rankings Today and Recipes show, as the server screened them. */
  const withScreenedAnswers = () => {
    const cache = makeCache();
    seedQuery(cache, {
      query: RecipeSuggestionsDocument,
      variables: {
        first: 20,
        today: '2026-11-10',
        homeId: 'home-1',
        excludeDietaryConflicts: true,
      },
      data: { recipeSuggestions: [] },
    });
    seedQuery(cache, {
      query: CatalogRecipesByIngredientsDocument,
      variables: { ingredients: ['milk'], first: 25 },
      data: {
        catalogRecipesByIngredients: { matches: [], catalogAvailable: true },
      },
    });
    return cache;
  };

  const screened = (cache: ReturnType<typeof makeCache>) =>
    Object.keys(cache.extract().ROOT_QUERY ?? {})
      .filter(
        key =>
          key.startsWith('recipeSuggestions') ||
          key.startsWith('catalogRecipesByIngredients'),
      )
      .map(key => key.replace(/[(:].*$/, ''));

  /** The write's Apollo side, as it runs once the server accepts it. */
  const accepted = (
    write:
      | typeof addDietaryRestrictionWrite
      | typeof removeDietaryRestrictionWrite
      | typeof updateDietaryProfileWrite,
    document: DocumentNode,
    input: Record<string, unknown>,
  ) => {
    const cache = withScreenedAnswers();
    write.write.online?.commit?.(
      cache,
      {
        id: 'write-1',
        operationName: operationNameOf(document),
        document,
        variables: { input },
        inputs: { fields: {} },
      },
      null,
    );
    return screened(cache);
  };

  it('drops them once an added restriction is accepted', () => {
    expect(
      accepted(addDietaryRestrictionWrite, AddDietaryRestrictionDocument, {
        id: 'minted',
        kind: { diet: Diet.Vegan },
      }),
    ).toEqual([]);
  });

  it('drops them once a removal is accepted', () => {
    expect(
      accepted(
        removeDietaryRestrictionWrite,
        RemoveDietaryRestrictionDocument,
        {
          id: 'held',
        },
      ),
    ).toEqual([]);
  });

  it('drops them once a religious diet is set, and keeps them for any other field', () => {
    expect(
      accepted(updateDietaryProfileWrite, UpdateDietaryProfileDocument, {
        religiousDiet: ReligiousDiet.Halal,
      }),
    ).toEqual([]);
    expect(
      accepted(updateDietaryProfileWrite, UpdateDietaryProfileDocument, {
        cooksFor: 4,
      }),
    ).toEqual(['recipeSuggestions', 'catalogRecipesByIngredients']);
  });
});
