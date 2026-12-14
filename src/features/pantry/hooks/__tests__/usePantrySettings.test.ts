import { act } from '@testing-library/react-native';
import { aPantry } from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import {
  MarkPantryAsDefaultDocument,
  UpdatePantryDocument,
} from '#features/pantry/graphql/pantry.generated';
import { usePantrySettings } from '#features/pantry/hooks/usePantrySettings';

/** The settings of a pantry the device holds at version 5. */
const settings = (server: EdgeServer) =>
  renderHookOnDevice(
    () => usePantrySettings({ pantryId: 'pantry-1', homeId: 'home-1' }),
    {
      seed: [
        aPantry({
          id: 'pantry-1',
          homeId: 'home-1',
          name: 'Larder',
          description: 'Cold room',
          version: 5,
        }),
      ],
      link: server.link,
    },
  ).result;

interface Answer {
  answer: string;
  server: () => EdgeServer;
  stuck: boolean;
}

describe('marking the pantry the default', () => {
  // A refusal arrives in `data` with its own `__typename` and no error, and a
  // queued write's payload is null: neither is read from an error's absence.
  it.each<Answer>([
    {
      answer: 'a refusal',
      server: () =>
        new EdgeServer().answers(MarkPantryAsDefaultDocument, {
          markPantryAsDefault: {
            __typename: 'ValidationError',
            code: 'VALIDATION_FAILED',
            issues: [{ path: 'id' }],
          },
        }),
      stuck: false,
    },
    {
      answer: 'not found',
      server: () =>
        new EdgeServer().answers(MarkPantryAsDefaultDocument, {
          markPantryAsDefault: {
            __typename: 'NotFoundError',
            code: 'NOT_FOUND',
          },
        }),
      stuck: false,
    },
    {
      answer: 'queued',
      server: () =>
        new EdgeServer().answers(MarkPantryAsDefaultDocument, {
          markPantryAsDefault: null,
        }),
      stuck: true,
    },
    {
      answer: 'the flag set',
      server: () =>
        new EdgeServer().answers(MarkPantryAsDefaultDocument, {
          markPantryAsDefault: {
            __typename: 'MarkPantryAsDefaultPayload',
            pantry: { id: 'pantry-1', isDefault: true },
          },
        }),
      stuck: true,
    },
  ])(
    'resolves whether the flag stuck when answered $answer',
    async ({ server, stuck }) => {
      const result = settings(server());

      let stood: boolean | undefined;
      await act(async () => {
        stood = await result.current.setDefault('pantry-1');
      });

      expect(stood).toBe(stuck);
    },
  );

  it('sends the flag at the version the device holds', async () => {
    const server = new EdgeServer().answers(MarkPantryAsDefaultDocument, {
      markPantryAsDefault: null,
    });
    const result = settings(server);

    await act(async () => {
      await result.current.setDefault('pantry-1');
    });

    expect(server.requestsFor(MarkPantryAsDefaultDocument)).toEqual([
      { input: { id: 'pantry-1', version: 5 } },
    ]);
  });

  it('sends nothing for a pantry the device holds no version of', async () => {
    const server = new EdgeServer();
    const result = settings(server);

    let stood: boolean | undefined;
    await act(async () => {
      stood = await result.current.setDefault('pantry-unheld');
    });

    expect(stood).toBe(false);
    expect(server.requestsFor(MarkPantryAsDefaultDocument)).toEqual([]);
  });
});

describe('a default toggle and a save inside one round trip', () => {
  // The toggle moves the pantry's version server-side, and a save sent
  // alongside it at the old one was refused as changed elsewhere.
  it('sends the save at the version the toggle answered with', async () => {
    const server = new EdgeServer()
      .holds(MarkPantryAsDefaultDocument)
      .answers(MarkPantryAsDefaultDocument, {
        markPantryAsDefault: {
          __typename: 'MarkPantryAsDefaultPayload',
          pantry: { id: 'pantry-1', isDefault: true, version: 6 },
        },
      });
    const result = settings(server);

    act(() => {
      void result.current.setDefault('pantry-1');
      void result.current.savePantry('pantry-1', {
        name: 'Kitchen',
        description: '',
      });
    });
    await server.receives(MarkPantryAsDefaultDocument);
    // The save waits for the toggle's answer.
    expect(server.requestsFor(UpdatePantryDocument)).toEqual([]);

    await server.release(MarkPantryAsDefaultDocument);
    await server.receives(UpdatePantryDocument);

    expect(server.requestsFor(UpdatePantryDocument)).toEqual([
      {
        input: { id: 'pantry-1', name: 'Kitchen', description: '', version: 6 },
      },
    ]);
  });
});
