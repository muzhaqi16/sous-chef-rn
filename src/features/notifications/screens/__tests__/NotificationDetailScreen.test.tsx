import React from 'react';
import { GraphQLError } from 'graphql';
import { act, screen, userEvent } from '@testing-library/react-native';
import { t } from '#i18n';
import { renderWithApollo } from '#/test-utils/apolloMockProvider';
import { operationLog } from '#/test-utils/operationLog';
import {
  aNotification,
  type NotificationSeed,
} from '#/test-utils/builders/notification';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import type { NotificationData } from '#features/notifications/domain/notification';
import { NotificationDetailDocument } from '#features/notifications/hooks/useNotificationDetail.generated';
import { RecommendedRecipeDocument } from '#features/recipes/offline/recommendedRecipe.generated';
import { NotificationDetailScreen } from '../NotificationDetailScreen';

const mockToRecipeDetail = jest.fn();
jest.mock('#hooks/navigation/useAppNavigation', () => ({
  useAppNavigation: () => ({
    goBack: jest.fn(),
    toRecipeDetail: mockToRecipeDetail,
  }),
}));

jest.mock('date-fns/format', () => ({
  format: () => 'Jan 1, 2026',
}));

type DetailRoute = React.ComponentProps<
  typeof NotificationDetailScreen
>['route'];

const routeTo = (id: string) => ({ params: { id } } as DetailRoute);

interface Opening {
  seed?: NotificationSeed[];
  server?: EdgeServer;
}

/**
 * The screen opened on a notification's id alone, as a push and the list both
 * open it, over what the device holds.
 */
const openOn = (
  id: string,
  { seed = [], server = new EdgeServer() }: Opening = {},
) => {
  renderOnDevice(<NotificationDetailScreen route={routeTo(id)} />, {
    seed: seed.map(aNotification),
    link: server.link,
  });
  return server;
};

// The server's English rides along on the row, as it does on the wire.
const worded = (
  type: NotificationSeed['type'],
  data: NotificationData,
  serverWords: { title: string; message: string },
): NotificationSeed => ({ id: 'n-1', type, data, serverWords });

const milkExpiring: NotificationData = {
  __typename: 'ExpiryReminderNotificationData',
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
            __typename: 'ListUpdatedNotificationData',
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
            __typename: 'AuthoredNotificationData',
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

  describe('recipe recommendations', () => {
    const server = {
      title: 'Recipes for your pantry',
      message: 'Your pantry is ready for Chili and Tacos',
    };
    const recommendation = worded(
      'RECIPE_RECOMMENDATIONS',
      {
        __typename: 'RecipeRecommendationsNotificationData',
        recipeCount: 2,
        recipes: [
          {
            __typename: 'NotificationRecommendedRecipe',
            recipeId: 'r-1',
            name: 'Chili',
            matchPercentage: 80,
          },
          {
            __typename: 'NotificationRecommendedRecipe',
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
    /** The API's answer for each recipe id; null is a recipe that is gone. */
    const recipesNow = (now: Record<string, Recipe | null>) =>
      new EdgeServer().answersFrom(RecommendedRecipeDocument, ({ id }) => {
        const recipe = now[id] ?? null;
        return {
          recipe: recipe && {
            __typename: 'Recipe',
            id,
            imageUrl: null,
            ...recipe,
          },
        };
      });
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
      expect(screen.getByText('80%')).toBeTruthy();
      expect(screen.queryByText('Tacos')).toBeNull();
      expect(screen.queryByText(server.message)).toBeNull();

      await userEvent.setup().press(screen.getByText('Turkey Chili'));

      expect(mockToRecipeDetail).toHaveBeenCalledWith({ recipeId: 'r-1' });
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
      expect(screen.getByText('80%')).toBeTruthy();
    });

    // `recipe` is nullable, so a resolver that throws answers null beside its
    // error: a read that failed, not a recipe that is gone. EdgeServer sends no
    // data beside errors, so Apollo's mock answers it.
    it('keeps a recipe the API answered null for with an error', async () => {
      const log = operationLog();
      seedDevice(aNotification(recommendation));
      renderWithApollo(<NotificationDetailScreen route={routeTo('n-1')} />, {
        links: [log.link],
        operationMocks: [
          {
            request: {
              query: RecommendedRecipeDocument,
              variables: { id: 'r-1' },
            },
            result: {
              data: { recipe: null },
              errors: [
                new GraphQLError('Internal error', { path: ['recipe'] }),
              ],
            },
          },
          {
            request: {
              query: RecommendedRecipeDocument,
              variables: { id: 'r-2' },
            },
            result: {
              data: {
                recipe: {
                  __typename: 'Recipe',
                  id: 'r-2',
                  imageUrl: null,
                  ...turkeyChili,
                  name: 'Fish Tacos',
                },
              },
            },
          },
        ],
      });

      await log.landed(RecommendedRecipeDocument);

      expect(screen.getByText('Fish Tacos')).toBeTruthy();
      expect(screen.getByText('Chili')).toBeTruthy();
      expect(screen.getByText('80%')).toBeTruthy();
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
