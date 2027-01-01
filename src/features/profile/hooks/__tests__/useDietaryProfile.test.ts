import { act } from '@testing-library/react-native';
import { inLanguage } from '#/test-utils/inLanguage';
import { anAccount } from '#/test-utils/builders/account';
import { drainQueue, relaunch } from '#/test-utils/builders/deviceClient';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import {
  EdgeServer,
  queueDrained,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import {
  holdingRestrictions,
  leftByAnUpdate,
  restrictionSaves,
  restrictionsAnswered,
} from '#/test-utils/builders/restrictions';
import {
  UpdateDietaryProfileDocument,
  AddDietaryRestrictionDocument,
  BulkUpdateDietaryRestrictionsDocument,
  RemoveDietaryRestrictionDocument,
} from '#operations/user/user.generated';
import type { Diet } from '#domain/diet';
import { t } from '#i18n';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { useDietaryProfile } from '../useDietaryProfile';

const PROFILE = {
  id: 'dp-1',
  calorieTarget: 2000,
  proteinTarget: 50,
  carbsTarget: 250,
  fatTarget: 65,
  cooksFor: 2,
  maxCookTimeMinutes: 60,
};

/** The account with a profile and one vegan allergy; none of either with `null`. */
const holding = (profile: typeof PROFILE | null = PROFILE) =>
  anAccount({
    id: 'user-1',
    dietaryProfile: profile,
    restrictions: profile
      ? [{ id: 'r1', diet: 'VEGAN', severity: 'ALLERGY', notes: 'test' }]
      : [],
  });

/** The hook on a device holding `account`, its server answering as `server` does. */
const open = (
  server = new EdgeServer(),
  account: ReturnType<typeof anAccount> | null = holding(),
) =>
  renderHookOnDevice(() => useDietaryProfile(), {
    seed: account ? [account] : [],
    link: server.link,
  }).result;

/** The profile as the server answers a write of it, stating the account's row. */
const profileAnswered = (fields: Partial<typeof PROFILE>) => {
  const { proteinTarget, carbsTarget, fatTarget, ...rest } = {
    ...PROFILE,
    ...fields,
  };
  const written = {
    ...rest,
    proteinTargetGrams: proteinTarget,
    carbsTargetGrams: carbsTarget,
    fatTargetGrams: fatTarget,
    religiousDiet: null,
  };
  return new EdgeServer().answers(UpdateDietaryProfileDocument, {
    updateDietaryProfile: {
      __typename: 'UpdateDietaryProfilePayload',
      dietaryProfile: {
        __typename: 'DietaryProfile',
        ...written,
        // The profile as written carries no restrictions yet.
        restrictions: [],
        user: {
          __typename: 'User',
          id: 'user-1',
          dietaryProfile: { __typename: 'DietaryProfile', ...written },
        },
      },
    },
  });
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useDietaryProfile', () => {
  it('reads the profile and its restrictions as the device holds them, a food by its name in the app’s language', async () => {
    const result = open(
      undefined,
      anAccount({
        id: 'user-1',
        dietaryProfile: PROFILE,
        restrictions: [
          { id: 'r1', diet: 'VEGAN', severity: 'ALLERGY', notes: 'test' },
          {
            id: 'r2',
            item: { id: 'bacon', name: 'Bacon', names: { es: 'Tocino' } },
          },
        ],
      }),
    );

    expect(result.current.loading).toBe(false);
    expect(result.current.profile).toMatchObject({
      id: 'dp-1',
      proteinTarget: 50,
      maxCookTimeMinutes: 60,
    });
    expect(result.current.restrictions).toMatchObject([
      { id: 'r1', diet: 'VEGAN', severity: 'ALLERGY', notes: 'test' },
      { id: 'r2', item: { id: 'bacon', name: 'Bacon' } },
    ]);
    await inLanguage('es', () => {
      expect(result.current.restrictions?.[1]?.item).toEqual({
        id: 'bacon',
        name: 'Tocino',
      });
    });
  });

  // A sign-in lands the account's row before its feed reads the restrictions.
  it.each([
    ['nothing of the account', null],
    [
      'only its row',
      anAccount({ id: 'user-1', dietaryProfile: PROFILE, held: false }),
    ],
  ])(
    'is loading, its restrictions unknown, while the device holds %s',
    (_label, account) => {
      const result = open(new EdgeServer(), account);

      expect(result.current.loading).toBe(true);
      expect(result.current.restrictions).toBeNull();
      expect(result.current.editableProfile).toBeNull();
    },
  );

  it('offers the server defaults to edit when the user has no profile row', () => {
    const result = open(new EdgeServer(), holding(null));

    expect(result.current.loading).toBe(false);
    expect(result.current.profile).toBeNull();
    expect(result.current.editableProfile).toMatchObject({
      restrictions: [],
      maxCookTimeMinutes: null,
    });
  });

  it('creates the profile once, then saves the first restrictions in one request', async () => {
    const server = profileAnswered({ id: 'dp-new' }).answersFrom(
      BulkUpdateDietaryRestrictionsDocument,
      ({ input }) => restrictionsAnswered(input),
    );
    const result = open(server, holding(null));

    const outcomes = await act(() =>
      result.current.saveRestrictions([
        {
          type: 'add',
          id: 'r-vegan',
          restriction: { diet: 'VEGAN' },
          severity: 'ALLERGY',
        },
        {
          type: 'add',
          id: 'r-gluten',
          restriction: { intolerance: 'GLUTEN' },
          severity: 'ALLERGY',
        },
      ]),
    );

    expect(outcomes).toEqual(['saved', 'saved']);
    expect(server.requestsFor(UpdateDietaryProfileDocument)).toHaveLength(1);
    expect(restrictionSaves(server)).toHaveLength(1);
    expect(result.current.profile?.id).toBe('dp-new');
    expect(result.current.restrictions).toMatchObject([
      { id: 'r-vegan', diet: 'VEGAN' },
      { id: 'r-gluten', intolerance: 'GLUTEN' },
    ]);
  });

  it('saves what changes the restrictions held when the profile a new one needs is refused', async () => {
    const server = new EdgeServer().answers(UpdateDietaryProfileDocument, {
      updateDietaryProfile: {
        __typename: 'ValidationError',
        code: 'VALIDATION_FAILED',
        message: 'SERVER PROSE',
        issues: [],
      },
    });
    const held = holdingRestrictions(server, [
      { id: 'r-vegan', diet: 'VEGAN', severity: 'ALLERGY' },
    ]);
    const result = open(
      server,
      anAccount({
        id: 'user-1',
        dietaryProfile: null,
        restrictions: [...held.values()],
      }),
    );

    const outcomes = await act(() =>
      result.current.saveRestrictions([
        {
          type: 'add',
          id: 'r-gluten',
          restriction: { intolerance: 'GLUTEN' },
          severity: 'ALLERGY',
        },
        { type: 'remove', id: 'r-vegan' },
      ]),
    );

    expect(outcomes).toEqual(['failed', 'saved']);
    expect([...held.values()]).toEqual([]);
    expect(result.current.restrictions).toEqual([]);
  });

  // The API reads null as "clear it": a removed limit or target must reach it.
  it('updateDietaryProfile sends null, which clears the field', async () => {
    const server = profileAnswered({ cooksFor: 4 });
    const result = open(server);

    const success = await act(() =>
      result.current.updateDietaryProfile({
        cooksFor: 4,
        calorieTarget: null,
        maxCookTimeMinutes: null,
      }),
    );

    expect(success).toBe(true);
    expect(server.requestsFor(UpdateDietaryProfileDocument)).toEqual([
      { input: { cooksFor: 4, calorieTarget: null, maxCookTimeMinutes: null } },
    ]);
  });

  // The API names each macro target with its unit; a target sent under the
  // app's name would be refused as an unknown field.
  it('updateDietaryProfile sends each macro target in grams', async () => {
    const server = profileAnswered({ proteinTarget: 120, carbsTarget: 300 });
    const result = open(server);

    const success = await act(() =>
      result.current.updateDietaryProfile({
        proteinTarget: 120,
        carbsTarget: 300,
        fatTarget: null,
      }),
    );

    expect(success).toBe(true);
    expect(server.requestsFor(UpdateDietaryProfileDocument)).toEqual([
      {
        input: {
          proteinTargetGrams: 120,
          carbsTargetGrams: 300,
          fatTargetGrams: null,
        },
      },
    ]);
  });

  // A refusal member is `data`, so `!!result.data` read it as success: the
  // sheet closed on a change the server refused, and nothing was said.
  it('updateDietaryProfile reports a refusal as a failure, once', async () => {
    const result = open(
      new EdgeServer().answers(UpdateDietaryProfileDocument, {
        updateDietaryProfile: {
          __typename: 'ValidationError',
          code: 'VALIDATION_FAILED',
          message: 'SERVER PROSE',
          issues: [],
        },
      }),
    );

    const success = await act(() =>
      result.current.updateDietaryProfile({ cooksFor: 5 }),
    );

    expect(success).toBe(false);
    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(alertService.alert).not.toHaveBeenCalledWith(
      expect.anything(),
      'SERVER PROSE',
    );
    // The permanent local write is reverted.
    expect(result.current.profile?.cooksFor).toBe(2);
  });

  // Both callers alert on the false return, and a bulk add would stack one
  // alert per restriction on top of theirs.
  it('saveRestrictions leaves the alert to its caller', async () => {
    const result = open(
      new EdgeServer().answers(AddDietaryRestrictionDocument, {
        addRestriction: {
          __typename: 'ValidationError',
          code: 'VALIDATION_FAILED',
          message: 'SERVER PROSE',
          issues: [],
        },
      }),
    );

    const outcomes = await act(() =>
      result.current.saveRestrictions([
        {
          type: 'add',
          id: 'r-new',
          restriction: { diet: 'VEGAN' },
          severity: 'PREFERENCE',
        },
      ]),
    );

    expect(outcomes).toEqual(['failed']);
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  // Offline the queue answers the local-first add with a null payload, and the
  // onboarding dietary step's Continue still moves on.
  it('saveRestrictions counts a queued add as saved', async () => {
    const server = new EdgeServer().answers(AddDietaryRestrictionDocument, {
      addRestriction: null,
    });
    const result = open(server);

    const outcomes = await act(() =>
      result.current.saveRestrictions([
        {
          type: 'add',
          id: 'r-peanut',
          restriction: { intolerance: 'PEANUT' },
          severity: 'ALLERGY',
          notes: 'No nuts',
        },
      ]),
    );

    expect(outcomes).toEqual(['saved']);
    expect(alertService.alert).not.toHaveBeenCalled();
    // The API takes what a restriction restricts as a one-key `kind`.
    expect(server.requestsFor(AddDietaryRestrictionDocument)).toEqual([
      {
        input: {
          id: 'r-peanut',
          restrictionKind: { intolerance: 'PEANUT' },
          severity: 'ALLERGY',
          notes: 'No nuts',
        },
      },
    ]);
    expect(result.current.restrictions?.at(-1)).toMatchObject({
      intolerance: 'PEANUT',
      severity: 'ALLERGY',
    });
  });

  // The server stores a picked product as its root, so the profile lists the
  // concept the restriction covers, never the one brand that was picked.
  it('lists an avoided product by the root the server stored', async () => {
    const server = new EdgeServer().answers(AddDietaryRestrictionDocument, {
      addRestriction: {
        __typename: 'AddRestrictionPayload',
        dietaryRestriction: {
          id: 'r-bacon',
          diet: null,
          intolerance: null,
          healthGoal: null,
          religiousDiet: null,
          item: { id: 'concept-bacon', name: 'Bacon' },
          severity: 'PREFERENCE',
        },
      },
    });
    const result = open(server);

    await act(() =>
      result.current.saveRestrictions([
        {
          type: 'add',
          id: 'r-minted',
          restriction: { item: 'product-smoked-bacon-16oz' },
          severity: 'PREFERENCE',
        },
      ]),
    );

    expect(server.requestsFor(AddDietaryRestrictionDocument)).toEqual([
      {
        input: expect.objectContaining({
          restrictionKind: { itemId: 'product-smoked-bacon-16oz' },
        }),
      },
    ]);
    expect(
      result.current.restrictions?.find(r => r.id === 'r-bacon')?.item,
    ).toMatchObject({ id: 'concept-bacon', name: 'Bacon' });
  });

  // An add of what the server holds, as of a product whose food is avoided,
  // answers the restriction held, whatever severity was sent.
  it.each([
    ['PREFERENCE', 'ALLERGY', 'ALLERGY', [{ severity: 'ALLERGY' }]],
    // Raised only from what it was held as: one made stricter since stands.
    [
      'PREFERENCE',
      'INTOLERANCE',
      'INTOLERANCE',
      [{ severity: 'INTOLERANCE', expectedSeverity: 'PREFERENCE' }],
    ],
    ['ALLERGY', 'PREFERENCE', 'ALLERGY', []],
  ] as const)(
    'adds a food held as %s for %s: it ends as %s',
    async (held, asked, ends, raises) => {
      const server = new EdgeServer();
      holdingRestrictions(server, [
        {
          id: 'r-bacon',
          item: { id: 'smoked-bacon', name: 'Bacon' },
          severity: held,
        },
      ]);
      const { result } = renderHookOnDevice(() => useDietaryProfile(), {
        seed: [holding()],
        link: server.link,
        realLinks: true,
      });

      const outcomes = await act(() =>
        result.current.saveRestrictions([
          {
            type: 'add',
            id: 'r-minted',
            restriction: { item: 'smoked-bacon' },
            severity: asked,
          },
        ]),
      );
      await queueDrained();

      expect(outcomes).toEqual(['saved']);
      expect(
        result.current.restrictions?.find(({ item }) => item)?.severity,
      ).toBe(ends);
      expect(restrictionSaves(server).slice(1)).toEqual(
        raises.map(raise => [{ severityChange: { id: 'r-bacon', ...raise } }]),
      );
    },
  );

  // With no connection nothing says it is held already until the queue's answer.
  it.each([
    ['alone', [], false],
    ['with another in one request', ['SESAME'], false],
    ['before an update added a column its row lacks', [], true],
  ] as const)(
    'adds with no connection an allergy held as an intolerance, %s: it ends as an allergy',
    async (_, others, isUpdated) => {
      const server = new EdgeServer();
      const held = holdingRestrictions(server, [
        { id: 'r-peanut', intolerance: 'PEANUT', severity: 'INTOLERANCE' },
      ]);
      useStore.setState({ isOnline: false });
      const { result, unmount } = renderHookOnDevice(
        () => useDietaryProfile(),
        { seed: [holding()], link: server.link, realLinks: true },
      );
      await act(() =>
        result.current.saveRestrictions(
          (['PEANUT', ...others] as const).map(intolerance => ({
            type: 'add',
            id: `r-new-${intolerance}`,
            restriction: { intolerance },
            severity: 'ALLERGY',
          })),
        ),
      );
      unmount();
      await act(() => relaunch());
      if (isUpdated) leftByAnUpdate('r-new-PEANUT').land();
      useStore.setState({ isOnline: true });
      await queueDrained();

      expect([...held.values()]).toMatchObject([
        { id: 'r-peanut', severity: 'ALLERGY' },
        ...others.map(intolerance => ({
          id: `r-new-${intolerance}`,
          severity: 'ALLERGY',
        })),
      ]);
      expect(restrictionSaves(server)).toHaveLength(2);
      expect(restrictionSaves(server)[1]).toEqual([
        { severityChange: { id: 'r-peanut', severity: 'ALLERGY' } },
      ]);
    },
  );

  // What the account holds already was never on this screen, so what the person
  // makes of their own add since never lowers it or takes it off.
  const SINCE = [
    { what: 'takes off', asked: 'ALLERGY', since: [{ type: 'remove' }] },
    {
      what: 'makes milder',
      asked: 'ALLERGY',
      since: [{ type: 'severity', severity: 'PREFERENCE' }],
    },
    {
      what: 'makes an allergy and then takes off',
      asked: 'PREFERENCE',
      since: [{ type: 'severity', severity: 'ALLERGY' }, { type: 'remove' }],
    },
    {
      what: 'makes an allergy and then milder',
      asked: 'INTOLERANCE',
      since: [
        { type: 'severity', severity: 'ALLERGY' },
        { type: 'severity', severity: 'PREFERENCE' },
      ],
    },
  ] as const;
  const WHILE = [
    ['INTOLERANCE', 'made with no connection'],
    ['ALLERGY', 'made with no connection'],
    ['INTOLERANCE', 'still on its way'],
    ['ALLERGY', 'still on its way'],
  ] as const;
  const adding = (
    id: string,
    intolerance: 'PEANUT' | 'SESAME',
    severity: 'ALLERGY' | 'INTOLERANCE' | 'PREFERENCE' = 'ALLERGY',
  ) => ({ type: 'add', id, restriction: { intolerance }, severity } as const);
  const staysAsHeld = (what: 'removal' | 'change') => {
    const resource = t('errors.resourceNames.DietaryRestriction');
    return what === 'removal'
      ? t('errors.queuedRemovalKeptResource', { resource })
      : t('errors.queuedChangeMergedResource', { resource });
  };
  it.each(
    SINCE.flatMap(since =>
      WHILE.flatMap(([severity, sent]) =>
        [[], ['SESAME'] as const].map(others => ({
          ...{ ...since, severity, sent, others },
          along: others.length > 0 ? 'beside another' : 'alone',
        })),
      ),
    ),
  )(
    'leaves an $severity as the account holds it, and says so once, when the person $what, $along, what they added, $sent',
    async ({ asked, since, severity, sent, others }) => {
      const server = new EdgeServer();
      const held = holdingRestrictions(server, [
        { id: 'r-peanut', intolerance: 'PEANUT', severity },
      ]);
      const { result } = renderHookOnDevice(() => useDietaryProfile(), {
        seed: [holding()],
        link: server.link,
        realLinks: true,
      });
      const offline = sent === 'made with no connection';
      if (offline) useStore.setState({ isOnline: false });
      else server.holds(AddDietaryRestrictionDocument);
      const saves: Promise<unknown>[] = [];
      const save = (
        ...changes: Parameters<typeof result.current.saveRestrictions>[0]
      ) =>
        act(async () => {
          saves.push(result.current.saveRestrictions(changes));
          await (offline ? saves.at(-1) : undefined);
        });
      await save(adding('r-new', 'PEANUT', asked));
      for (const [at, change] of since.entries()) {
        const isLast = at === since.length - 1;
        await save(
          { ...change, id: 'r-new' },
          ...(isLast ? others : []).map(other => adding('r-other', other)),
        );
      }
      if (offline) useStore.setState({ isOnline: true });
      else await act(() => server.release());
      const outcomes = await act(() => Promise.all(saves));
      await queueDrained();

      const kept = [
        { id: 'r-peanut', severity },
        ...others.map(() => ({ id: 'r-other', severity: 'ALLERGY' })),
      ];
      expect([...held.values()]).toMatchObject(kept);
      expect(
        result.current.restrictions?.filter(row => row.intolerance),
      ).toMatchObject(kept);
      expect(new Set(outcomes.flat())).toEqual(new Set(['saved']));
      expect(jest.mocked(toastService.info).mock.calls).toEqual([
        [staysAsHeld(since.at(-1)?.type === 'remove' ? 'removal' : 'change')],
      ]);
      expect(toastService.error).not.toHaveBeenCalled();
    },
  );

  // Another device may change it before the change beside another lands.
  it.each(SINCE)(
    'keeps what the account holds on screen, as it is changed elsewhere, while what the person $what waits beside another',
    async ({ asked, since }) => {
      const server = new EdgeServer();
      const held = holdingRestrictions(server, [
        { id: 'r-peanut', intolerance: 'PEANUT', severity: 'INTOLERANCE' },
      ]);
      useStore.setState({ isOnline: false });
      const { result } = renderHookOnDevice(() => useDietaryProfile(), {
        seed: [holding()],
        link: server.link,
        realLinks: true,
      });
      await act(() =>
        result.current.saveRestrictions([adding('r-new', 'PEANUT', asked)]),
      );
      for (const [at, change] of since.entries()) {
        const beside =
          at === since.length - 1 ? [adding('r-other', 'SESAME')] : [];
        await act(() =>
          result.current.saveRestrictions([
            { ...change, id: 'r-new' },
            ...beside,
          ]),
        );
      }
      server.holds(BulkUpdateDietaryRestrictionsDocument);
      useStore.setState({ isOnline: true });
      const draining = drainQueue();
      await server.receives(BulkUpdateDietaryRestrictionsDocument);

      expect(
        result.current.restrictions?.find(({ id }) => id === 'r-peanut'),
      ).toMatchObject({ severity: 'INTOLERANCE' });

      held.set('r-peanut', {
        id: 'r-peanut',
        intolerance: 'PEANUT',
        severity: 'GOAL',
      });
      await server.release();
      await act(() => draining);

      expect(held.get('r-peanut')).toMatchObject({ severity: 'GOAL' });
      expect(held.get('r-other')).toMatchObject({ severity: 'ALLERGY' });
    },
  );

  it.each(['made with no connection', 'still on its way'] as const)(
    'ends at what the person made of an allergy they added, held as a preference, %s',
    async sent => {
      const server = new EdgeServer();
      const held = holdingRestrictions(server, [
        { id: 'r-peanut', intolerance: 'PEANUT', severity: 'PREFERENCE' },
      ]);
      const { result } = renderHookOnDevice(() => useDietaryProfile(), {
        seed: [holding()],
        link: server.link,
        realLinks: true,
      });
      const shown = () =>
        result.current.restrictions
          ?.filter(row => row.intolerance)
          .map(row => row.severity);
      const offline = sent === 'made with no connection';
      if (offline) useStore.setState({ isOnline: false });
      else server.holds(AddDietaryRestrictionDocument);
      // What is left of the add goes out, and waits for its answer.
      server.holds(BulkUpdateDietaryRestrictionsDocument);
      const saves: Promise<unknown>[] = [];
      const save = (
        change: Parameters<typeof result.current.saveRestrictions>[0][number],
      ) =>
        act(async () => {
          saves.push(result.current.saveRestrictions([change]));
          await (offline ? saves.at(-1) : undefined);
        });
      await save({
        type: 'add',
        id: 'r-new',
        restriction: { intolerance: 'PEANUT' },
        severity: 'ALLERGY',
      });
      await save({ type: 'severity', id: 'r-new', severity: 'INTOLERANCE' });
      if (offline) useStore.setState({ isOnline: true });
      else await server.release(AddDietaryRestrictionDocument);
      const draining = drainQueue();
      await server.receives(BulkUpdateDietaryRestrictionsDocument);

      expect(shown()).toEqual(['INTOLERANCE']);

      await server.release();
      await act(() => Promise.all([...saves, draining]));

      expect(shown()).toEqual(['INTOLERANCE']);
      expect([...held.values()]).toMatchObject([
        { id: 'r-peanut', severity: 'INTOLERANCE' },
      ]);
    },
  );

  // The server refuses to replace what it holds otherwise than the person saw.
  it.each([
    ['alone', []],
    ['beside another', [adding('r-other', 'SESAME')]],
  ] as const)(
    'shows a diet the account holds as an allergy all the while one picked in its place waits, sent %s',
    async (_label, others) => {
      const server = new EdgeServer();
      const held = holdingRestrictions(server, [
        { id: 'r-vegan', diet: 'VEGAN', severity: 'ALLERGY' },
      ]);
      useStore.setState({ isOnline: false });
      const { result } = renderHookOnDevice(() => useDietaryProfile(), {
        seed: [anAccount({ id: 'user-1', dietaryProfile: PROFILE })],
        link: server.link,
        realLinks: true,
      });
      const shown = () =>
        result.current.restrictions?.flatMap(({ id, diet, severity }) =>
          diet ? [{ id, severity }] : [],
        );
      const pickingDiet = (id: string, diet: Diet, replaces?: string) =>
        ({
          type: 'add',
          id,
          restriction: { diet },
          severity: 'PREFERENCE',
          ...(replaces && { replaces: { id: replaces } }),
        } as const);
      await act(() =>
        result.current.saveRestrictions([pickingDiet('r-new', 'VEGAN')]),
      );
      await act(() =>
        result.current.saveRestrictions([
          pickingDiet('r-veg', 'VEGETARIAN', 'r-new'),
          ...others,
        ]),
      );
      expect(shown()).toEqual([{ id: 'r-veg', severity: 'PREFERENCE' }]);

      const replacing =
        others.length > 0
          ? BulkUpdateDietaryRestrictionsDocument
          : AddDietaryRestrictionDocument;
      server.holds(replacing, {
        when: ({ input }) => JSON.stringify(input).includes('r-veg'),
      });
      useStore.setState({ isOnline: true });
      const draining = drainQueue();
      await server.receives(replacing, others.length > 0 ? 1 : 2);

      const asHeld = [{ id: 'r-vegan', severity: 'ALLERGY' }];
      expect(shown()).toEqual(asHeld);

      await server.release();
      await act(() => draining);

      expect(shown()).toEqual(asHeld);
      expect([...held.values()]).toMatchObject([
        ...asHeld,
        ...others.map(({ id }) => ({ id })),
      ]);
    },
  );

  // NOT_FOUND arrives top-level with no payload, or as the payload.
  const removals: Array<[string, () => EdgeServer]> = [
    [
      'once the server removes it',
      () =>
        new EdgeServer().answers(RemoveDietaryRestrictionDocument, {
          removeRestriction: {
            __typename: 'RemoveRestrictionPayload',
            dietaryRestriction: { id: 'r1' },
          },
        }),
    ],
    [
      'the server says is already gone as a top-level code',
      () =>
        new EdgeServer().fails(
          RemoveDietaryRestrictionDocument,
          aRefusal('NOT_FOUND'),
        ),
    ],
    [
      'the server says is already gone as data',
      () =>
        new EdgeServer().answers(RemoveDietaryRestrictionDocument, {
          removeRestriction: { __typename: 'NotFoundError', code: 'NOT_FOUND' },
        }),
    ],
  ];
  it.each(removals)('takes off a restriction %s', async (_label, server) => {
    const edge = server();
    const result = open(edge);
    expect(result.current.restrictions).toHaveLength(1);

    const outcomes = await act(() =>
      result.current.saveRestrictions([{ type: 'remove', id: 'r1' }]),
    );

    expect(outcomes).toEqual(['saved']);
    expect(edge.requestsFor(RemoveDietaryRestrictionDocument)).toEqual([
      { input: { id: 'r1', expectedSeverity: 'ALLERGY' } },
    ]);
    expect(result.current.restrictions).toHaveLength(0);
    expect(alertService.alert).not.toHaveBeenCalled();
  });
});
