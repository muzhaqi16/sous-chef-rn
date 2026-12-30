import { act, screen, userEvent } from '@testing-library/react-native';
import { translateIn } from '#i18n';
import {
  aNotification,
  type NotificationSeed,
  type StatedNotificationData,
} from '#/test-utils/builders/notification';
import {
  EdgeServer,
  renderScreenOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import { DeleteNotificationDocument } from '#features/notifications/graphql/notificationMutations.generated';
import { NotificationDetailDocument } from '#features/notifications/hooks/useNotificationDetail.generated';
import { RecommendedRecipeDocument } from '#features/recipes/offline/recommendedRecipe.generated';
import { DeclineHomeInviteDocument } from '#operations/home/home.generated';
import { alertService } from '#services/alertService';
import { notificationScreens } from '../registration';

const t = translateIn('notifications');

jest.mock('date-fns/format', () => ({
  format: () => 'Jan 1, 2026',
}));

interface Opening {
  seed?: NotificationSeed[];
  server?: EdgeServer;
  /** A reminder's push opened it. */
  checksStock?: boolean;
}

/**
 * The screen opened on a notification's id alone, as a push and the list both
 * open it, over what the device holds.
 */
const openOn = (
  id: string,
  { seed = [], server = new EdgeServer(), checksStock }: Opening = {},
) => {
  renderScreenOnDevice(
    notificationScreens.NotificationDetail,
    { name: 'NotificationDetail', params: { id, checksStock } },
    {
      screens: { Home: standIn, RecipeDetail: standIn },
      seed: seed.map(aNotification),
      link: server.link,
    },
  );
  return server;
};

// The server's English rides along on the row, as it does on the wire.
const worded = (
  type: NotificationSeed['type'],
  data: StatedNotificationData,
  serverWords: { title: string; message: string },
): NotificationSeed => ({ id: 'n-1', type, data, serverWords });

const milkExpiring: StatedNotificationData = {
  kind: 'expiryReminder',
  itemName: 'Milk',
  daysUntilExpiry: 1,
  expiresOn: null,
  isMultiBatch: false,
  batchOpenedAt: null,
  batchAddedAt: null,
};

describe('NotificationDetailScreen', () => {
  it('says not found when the server holds no such notification', async () => {
    const server = openOn('gone', {
      server: new EdgeServer().answers(NotificationDetailDocument, {
        notification: null,
      }),
    });

    await server.answered(NotificationDetailDocument);

    expect(screen.getByText('Notification not found')).toBeTruthy();
  });

  it('renders an expiry reminder from its data', () => {
    const server = {
      title: 'Expiration Reminder',
      message: 'Milk expires in 2 days (Mar 3)',
    };
    openOn('n-1', {
      seed: [worded('EXPIRY_REMINDER', milkExpiring, server)],
    });

    expect(screen.getByText('Expiry reminder')).toBeTruthy();
    expect(screen.getByText('Milk: Expires tomorrow')).toBeTruthy();
    expect(screen.queryByText(server.title)).toBeNull();
    expect(screen.queryByText(server.message)).toBeNull();
  });

  it('falls back to generic copy, not the server text, for data naming no list', () => {
    const server = {
      title: 'Announcement',
      message: 'A message an administrator typed',
    };
    openOn('n-1', {
      seed: [
        worded(
          'LIST_UPDATED',
          {
            kind: 'listUpdated',
            listName: '',
            eventType: 'complete',
          },
          server,
        ),
      ],
    });

    expect(screen.getByText('Shopping list completed')).toBeTruthy();
    expect(screen.getByText('A shared shopping list is complete')).toBeTruthy();
    expect(screen.queryByText(server.message)).toBeNull();
  });

  it("shows the details an authored notification's author attached", () => {
    openOn('n-1', {
      seed: [
        {
          id: 'n-1',
          type: 'LIST_UPDATED',
          authored: {
            title: 'Scheduled maintenance',
            message: 'The app is read-only on Sunday morning.',
          },
          data: {
            kind: 'authored',
            details: 'From 6 to 8 AM.',
          },
        },
      ],
    });

    expect(
      screen.getByText('The app is read-only on Sunday morning.'),
    ).toBeTruthy();
    expect(screen.getByText('From 6 to 8 AM.')).toBeTruthy();
  });

  describe("an expiry reminder's stack action", () => {
    const takeAction = t('notifications.takeAction');

    // Only `pantryItemId` says what stack the server names now.
    const reminder = (pantryItemId: string | null): NotificationSeed => ({
      id: 'n-1',
      type: 'EXPIRY_REMINDER',
      data: milkExpiring,
      pantryItemId,
    });

    it('is not offered, and no error is shown, when the server names no stack', () => {
      openOn('n-1', { seed: [reminder(null)] });

      expect(screen.getByText('Milk: Expires tomorrow')).toBeTruthy();
      expect(screen.queryByText(takeAction)).toBeNull();
      expect(screen.queryByText(t('notifications.notFound'))).toBeNull();
    });

    // The screen reads the row live: what the server says now reaches it.
    it('is offered while the server names the stack, and withdrawn when it stops', () => {
      openOn('n-1', { seed: [reminder('s-1')] });
      expect(screen.getByText(takeAction)).toBeTruthy();

      act(() => {
        seedDevice(aNotification(reminder(null)));
      });

      expect(screen.queryByText(takeAction)).toBeNull();
      expect(screen.getByText('Milk: Expires tomorrow')).toBeTruthy();
    });
  });

  describe('a notification that asks for a decision', () => {
    const invite: NotificationSeed = {
      id: 'n-1',
      type: 'HOME_INVITATION',
      category: 'HOME',
      data: {
        kind: 'homeInvitation',
        homeName: 'Beach house',
        inviterName: 'Sam',
        inviteId: 'invite-1',
        token: 'token-1',
      },
    };

    it('answers an invite over itself, and leaves once it is declined', async () => {
      const edge = openOn('n-1', {
        seed: [invite],
        server: new EdgeServer()
          .answers(DeclineHomeInviteDocument, {
            declineHomeInvite: {
              __typename: 'DeclineHomeInvitePayload',
              homeInvite: { __typename: 'HomeInvite', id: 'invite-1' },
            },
          })
          .answers(DeleteNotificationDocument, { deleteNotification: null }),
      });

      const user = userEvent.setup();
      await user.press(
        screen.getByText(t('notifications.acceptHomeInvitation')),
      );
      await user.press(screen.getByText(t('labels.reject')));
      const [, , buttons] = jest.mocked(alertService.alert).mock.lastCall ?? [];
      await act(async () => {
        buttons?.find(({ style }) => style === 'destructive')?.onPress?.();
      });
      await edge.answered(DeclineHomeInviteDocument);

      expect(screen.getByText('Home')).toBeVisible();
    });

    it('opens on the stock check of the stack a pushed reminder names', () => {
      openOn('n-1', {
        seed: [
          {
            id: 'n-1',
            type: 'EXPIRY_REMINDER',
            data: milkExpiring,
            pantryItemId: 'milk',
          },
        ],
        checksStock: true,
      });

      expect(
        screen.getByText(translateIn('pantry')('pantryScreen.stockCheckTitle')),
      ).toBeTruthy();
    });
  });

  describe('recipe recommendations', () => {
    const server = {
      title: 'Recipes for your pantry',
      message: 'Your pantry is ready for Chili and Tacos',
    };
    const recommendation = worded(
      'RECIPE_RECOMMENDATIONS',
      {
        kind: 'recipeRecommendations',
        recipeCount: 2,
        recipes: [
          {
            recipeId: 'r-1',
            name: 'Chili',
            matchPercentage: 80,
          },
          {
            recipeId: 'r-2',
            name: 'Tacos',
            matchPercentage: 60,
          },
        ],
      },
      server,
    );
    type Recipe = { name: string; servings: number; totalTimeMinutes: number };
    const turkeyChili: Recipe = {
      name: 'Turkey Chili',
      servings: 4,
      totalTimeMinutes: 45,
    };
    /**
     * The API's answer for each recipe id; null is a recipe that is gone,
     * unless the resolver failed reading it (`failed`).
     */
    const recipesNow = (
      now: Record<string, Recipe | null>,
      failed: readonly string[] = [],
    ) =>
      new EdgeServer().answersFrom(
        RecommendedRecipeDocument,
        ({ id }) => {
          const recipe = now[id] ?? null;
          return {
            recipe: recipe && {
              __typename: 'Recipe',
              id,
              imageUrl: null,
              ...recipe,
            },
          };
        },
        {
          errors: ({ id }) =>
            typeof id === 'string' && failed.includes(id)
              ? [{ message: 'Internal error', path: ['recipe'] }]
              : [],
        },
      );
    const openRecommendation = (edge: EdgeServer) =>
      openOn('n-1', { seed: [recommendation], server: edge });

    it('lists each recipe as it is now, with the coverage it was recommended with, and opens it', async () => {
      // Tacos was removed since it was recommended.
      const edge = openRecommendation(
        recipesNow({ 'r-1': turkeyChili, 'r-2': null }),
      );

      await edge.answered(RecommendedRecipeDocument, 2);
      expect(screen.getByText('Turkey Chili')).toBeTruthy();
      expect(screen.getByText(/45 min • 4 servings/)).toBeTruthy();
      expect(
        screen.getByRole('button', {
          name: /80% of its ingredients in your pantry when suggested$/,
        }),
      ).toBeTruthy();
      expect(screen.queryByText('Tacos')).toBeNull();
      expect(screen.queryByText(server.message)).toBeNull();

      await userEvent.setup().press(screen.getByText('Turkey Chili'));

      expect(
        screen.getByText(standInText('RecipeDetail', { recipeId: 'r-1' })),
      ).toBeVisible();
    });

    it('keeps a recipe whose read failed, as it was recommended', async () => {
      const edge = recipesNow({
        'r-2': { ...turkeyChili, name: 'Fish Tacos' },
      }).fails(RecommendedRecipeDocument, new Error('Network request failed'), {
        when: ({ id }) => id === 'r-1',
      });
      openRecommendation(edge);

      await edge.answered(RecommendedRecipeDocument, 2);
      expect(screen.getByText('Fish Tacos')).toBeTruthy();
      expect(screen.getByText('Chili')).toBeTruthy();
      expect(
        screen.getByRole('button', {
          name: /80% of its ingredients in your pantry when suggested$/,
        }),
      ).toBeTruthy();
    });

    // `recipe` is nullable, so a resolver that throws answers null beside its
    // error: a read that failed, not a recipe that is gone.
    it('keeps a recipe the API answered null for with an error', async () => {
      const edge = openRecommendation(
        recipesNow({ 'r-2': { ...turkeyChili, name: 'Fish Tacos' } }, ['r-1']),
      );

      await edge.answered(RecommendedRecipeDocument, 2);
      expect(screen.getByText('Fish Tacos')).toBeTruthy();
      expect(screen.getByText('Chili')).toBeTruthy();
      expect(
        screen.getByRole('button', {
          name: /80% of its ingredients in your pantry when suggested$/,
        }),
      ).toBeTruthy();
    });

    it('shows its message when every recipe is gone', async () => {
      const edge = openRecommendation(recipesNow({}));

      await edge.answered(RecommendedRecipeDocument, 2);
      expect(screen.getByText(server.message)).toBeTruthy();
      expect(screen.queryByText('Chili')).toBeNull();
      expect(screen.queryByText('Tacos')).toBeNull();
    });
  });
});
