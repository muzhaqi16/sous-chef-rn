import type { UpdateSettingsInput } from '#graphql/generated/schemaTypes';
import { settingsLeftToSend } from '../accountWrites';

const sending = (input: UpdateSettingsInput) => ({ input });

describe('what an earlier unsent settings write still sends', () => {
  it('keeps the tutorial keys it adds and removes, which no later write replaces', () => {
    const earlier = {
      variables: sending({
        tutorialProgress: {
          addTutorialProgressKeys: ['mobile:hint:a'],
          removeTutorialProgressKeys: ['mobile:hint:b'],
          lastUnpromptedTutorialAt: '2026-12-14T09:00:00.000Z',
        },
      }),
      inputs: { userId: 'user-1', fields: {} },
    };

    const left = settingsLeftToSend(
      earlier,
      sending({
        tutorialProgress: {
          addTutorialProgressKeys: ['mobile:hint:c'],
          lastUnpromptedTutorialAt: '2026-12-14T10:00:00.000Z',
        },
      }),
    );

    expect(left?.variables).toEqual(
      sending({
        tutorialProgress: {
          addTutorialProgressKeys: ['mobile:hint:a'],
          removeTutorialProgressKeys: ['mobile:hint:b'],
        },
      }),
    );
  });

  it('is the earlier write itself when the later one replaces none of it', () => {
    const earlier = {
      variables: sending({ ui: { isTutorialsEnabled: true } }),
      inputs: { userId: 'user-1', fields: { isTutorialsEnabled: true } },
    };

    expect(
      settingsLeftToSend(
        earlier,
        sending({ regional: { preferredUnitSystem: 'IMPERIAL' } }),
      ),
    ).toBe(earlier);
  });
});
