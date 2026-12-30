import {
  CollaboratorRole,
  ExpiryKind,
  NotificationType,
} from '#graphql/generated/schemaTypes';
import { getNotificationCopy } from '#features/notifications/utils/notificationHelpers';
import { translateIn } from '#i18n';
import { todayKey } from '#utils/dateUtils';
import { toDateKey } from '#domain/dateKey';
import { getPushTrayCopy } from '#features/notifications/pushCopy';
import type { NotificationCopyData } from '#features/notifications/domain/notification';

// Real i18n instance (auto-initialized on config import) so the test exercises
// the actual locale keys + interpolation rather than a stubbed translator.
const t = translateIn('notifications');
const today = todayKey();

const makeExpiry = (data: NotificationCopyData) => ({
  type: NotificationType.ExpiryReminder,
  data,
});

const messageOf = (type: NotificationType, data: NotificationCopyData | null) =>
  getNotificationCopy({ type, data }, t, today).message;

type CopyMember<Kind extends NotificationCopyData['kind']> = Extract<
  NotificationCopyData,
  { kind: Kind }
>;

const pantryItems = (...names: string[]): CopyMember<'pantryChange'>['items'] =>
  names.map(name => ({ name }));

describe('notificationHelpers', () => {
  // FCM stringifies every value, so a home or item called "1234" arrives as
  // text that reads as a number; it is still the name.
  describe('a name that is all digits, through the push path', () => {
    it('still names the home', () => {
      const copy = getPushTrayCopy({
        type: NotificationType.HomeInvitation,
        inviterName: 'Ana',
        homeName: '1234',
      });
      expect(copy?.body).toContain('1234');
    });

    // The push carries each item's kind beside its name, as the feed does.
    it('hedges a pushed reminder whose every date is a guess', () => {
      const push = (kinds: string[]) =>
        getPushTrayCopy({
          type: NotificationType.ExpiryReminder,
          itemCount: '2',
          itemNames: JSON.stringify(['Chicken', 'Milk']),
          expiryKinds: JSON.stringify(kinds),
        })?.body;

      expect(push(['PERISHABLE_ESTIMATE', 'PERISHABLE_ESTIMATE'])).toBe(
        'Chicken, Milk may expire soon',
      );
      expect(push(['PERISHABLE_ESTIMATE', 'LABEL'])).toBe(
        'Chicken, Milk expire soon',
      );
    });

    // Frozen food's date is when quality drops, so its reminder says that.
    it.each([
      [[true, true], 'Best eaten soon', 'Chicken, Milk are best eaten soon'],
      [[true, false], 'Expiring soon', 'Chicken, Milk expire soon'],
    ])(
      'words a pushed reminder of frozen food %j by quality',
      (flags, title, body) => {
        expect(
          getPushTrayCopy({
            type: NotificationType.ExpiryReminder,
            itemCount: '2',
            itemNames: JSON.stringify(['Chicken', 'Milk']),
            expiryKinds: JSON.stringify(['LABEL', 'LABEL']),
            frozenFlags: JSON.stringify(flags),
          }),
        ).toMatchObject({ title, body });
      },
    );

    it('still names the expiring item', () => {
      const copy = getPushTrayCopy({
        type: NotificationType.ExpiryReminder,
        itemName: '7',
        daysUntilExpiry: '2',
      });
      expect(copy?.body).toContain('7');
    });
  });

  describe('a notification type this build does not know', () => {
    // The server ships new types independently of the app. Rendered through
    // the template branch, an unknown type shows its raw lookup key.
    const unknown = 'SOMETHING_NEWER' as NotificationType;

    it('uses the words the server sent', () => {
      expect(
        getNotificationCopy(
          { type: unknown, data: null, title: 'Weekly recap', message: 'Hi' },
          t,
          today,
        ),
      ).toEqual({ title: 'Weekly recap', message: 'Hi' });
    });

    it('falls back to a generic title, never the key', () => {
      const copy = getNotificationCopy({ type: unknown, data: null }, t, today);
      expect(copy.title).toBe(t('notifications.copy.title.unknown'));
      expect(copy.title).not.toContain('notifications.');
    });
  });

  describe('getNotificationCopy', () => {
    it('titles every type in local copy', () => {
      for (const type of Object.values(NotificationType)) {
        const { title } = getNotificationCopy({ type, data: null }, t, today);
        expect(title).not.toBe('');
        expect(title).not.toContain('notifications.copy');
      }
    });

    describe('an authored announcement', () => {
      // An admin's free text is content a person wrote, like a list's name.
      const authored = {
        type: NotificationType.NewItemAdded,
        data: null,
        isAuthoredContent: true,
        title: 'Scheduled maintenance',
        message: 'The app is read-only on Sunday morning.',
      };

      it('shows the words as written', () => {
        expect(getNotificationCopy(authored, t, today)).toEqual({
          title: 'Scheduled maintenance',
          message: 'The app is read-only on Sunday morning.',
        });
      });

      it('falls back to a local title when the author left none', () => {
        const { title } = getNotificationCopy(
          { ...authored, title: null },
          t,
          today,
        );
        expect(title).toBe('Announcement');
      });

      it('does NOT read the words when the row is not marked authored', () => {
        const copy = getNotificationCopy(
          { ...authored, isAuthoredContent: false },
          t,
          today,
        );
        expect(copy.title).not.toBe('Scheduled maintenance');
        expect(copy.message).not.toBe(
          'The app is read-only on Sunday morning.',
        );
      });

      it('does NOT read the words when the flag is absent', () => {
        const { isAuthoredContent: _omitted, ...unflagged } = authored;
        const copy = getNotificationCopy(unflagged, t, today);
        expect(copy.title).not.toBe('Scheduled maintenance');
      });
    });

    describe('a role change', () => {
      const base: CopyMember<'collaboratorRoleChanged'> = {
        kind: 'collaboratorRoleChanged',
        changerName: 'Ana',
        listNameIfKnown: 'Weekly',
      };

      it('names both roles when the data carries them', () => {
        expect(
          messageOf(NotificationType.CollaboratorRoleChanged, {
            ...base,
            previousRole: CollaboratorRole.Viewer,
            newRole: CollaboratorRole.Editor,
          }),
        ).toBe('Ana changed your role on Weekly from Viewer to Editor');
      });

      it('names the new role alone when there is no previous one', () => {
        expect(
          messageOf(NotificationType.CollaboratorRoleChanged, {
            ...base,
            newRole: CollaboratorRole.Shopper,
          }),
        ).toBe('Ana changed your role on Weekly to Shopper');
      });

      it('omits a role value this build cannot name, never showing it raw', () => {
        const copy = getPushTrayCopy({
          type: NotificationType.CollaboratorRoleChanged,
          changerName: 'Ana',
          listName: 'Weekly',
          newRole: 'QUARTERMASTER',
        });
        expect(copy?.body).toBe('Ana changed your role on Weekly');
        expect(copy?.body).not.toContain('QUARTERMASTER');
      });

      it('falls back to the generic wording without the actor or the list', () => {
        expect(
          messageOf(NotificationType.CollaboratorRoleChanged, {
            kind: 'collaboratorRoleChanged',
            listNameIfKnown: null,
            newRole: CollaboratorRole.Editor,
          }),
        ).toBe('Your role on a shopping list changed');
      });
    });

    it('builds an invitation from the names it carries', () => {
      expect(
        messageOf(NotificationType.HomeInvitation, {
          kind: 'homeInvitation',
          inviterName: 'Ana',
          homeName: 'The Smiths',
        }),
      ).toBe('Ana invited you to join The Smiths');
      expect(
        messageOf(NotificationType.CollaborationInvite, {
          kind: 'collaborationInvite',
          inviterName: 'Ana',
          listName: 'Weekly',
        }),
      ).toBe('Ana invited you to collaborate on Weekly');
    });

    it('names the actor and the list for a collaboration change', () => {
      expect(
        messageOf(NotificationType.CollaboratorRemoved, {
          kind: 'collaboratorRemoved',
          removerName: 'Ana',
          listNameIfKnown: 'Weekly',
        }),
      ).toBe('Ana removed your access to Weekly');
      expect(
        messageOf(NotificationType.CollaborationAccepted, {
          kind: 'collaborationAccepted',
          accepterName: 'Ben',
          listName: 'Weekly',
        }),
      ).toBe('Ben accepted your invitation to Weekly');
    });

    it('reads a completed list from the event type', () => {
      expect(
        getNotificationCopy(
          {
            type: NotificationType.ListUpdated,
            data: {
              kind: 'listUpdated',
              listName: 'Weekly',
              eventType: 'complete',
            },
          },
          t,
          today,
        ),
      ).toEqual({
        title: 'Shopping list completed',
        message: 'The shopping list Weekly is complete',
      });
    });

    // A figure whose unit is not known would read as a count.
    it.each([
      [{ value: 0.5, symbol: 'cup' }, 'Rice is running low (1/2 cup left)'],
      [{ value: 0.5, symbol: '' }, 'Rice is running low'],
      [undefined, 'Rice is running low'],
    ])('words a low-stock alert with %j left', (left, message) => {
      expect(
        messageOf(NotificationType.LowStock, {
          kind: 'lowStock',
          itemName: 'Rice',
          left,
        }),
      ).toBe(message);
    });

    it('summarises a weekly digest by name and count', () => {
      expect(
        getNotificationCopy(
          makeExpiry({
            kind: 'expiryDigest',
            itemCount: 5,
            items: pantryItems('Milk', 'Eggs', 'Kale', 'Tofu', 'Rice'),
          }),
          t,
          today,
        ),
      ).toEqual({
        title: 'Expiring soon',
        message: 'Milk, Eggs, Kale and 2 more expire soon',
      });
      expect(
        messageOf(NotificationType.ExpiryReminder, {
          kind: 'expiryDigest',
          itemCount: 1,
          items: pantryItems('Milk'),
        }),
      ).toBe('Milk expires soon');
    });

    // A guessed date is never stated as fact; one label date among them is.
    it('hedges a reminder whose every date is a guess', () => {
      const digest = (
        ...kinds: (ExpiryKind | null)[]
      ): NotificationCopyData => ({
        kind: 'expiryDigest',
        itemCount: kinds.length,
        items: kinds.map((expiryKind, at) => ({
          name: ['Chicken', 'Feta', 'Milk', 'Kale'][at],
          expiryKind,
        })),
      });

      expect(
        messageOf(
          NotificationType.ExpiryReminder,
          digest(ExpiryKind.PerishableEstimate, ExpiryKind.PerishableEstimate),
        ),
      ).toBe('Chicken, Feta may expire soon');
      expect(
        messageOf(
          NotificationType.ExpiryReminder,
          digest(ExpiryKind.PerishableEstimate, ExpiryKind.Label),
        ),
      ).toBe('Chicken, Feta expire soon');
      // A push names no kinds: as stated, until it does.
      expect(messageOf(NotificationType.ExpiryReminder, digest(null))).toBe(
        'Chicken expires soon',
      );
    });

    it('marks a test notification as a test whatever its type', () => {
      expect(
        getNotificationCopy(
          { type: NotificationType.LowStock, data: null, isTest: true },
          t,
          today,
        ).title,
      ).toBe('Test notification');
    });

    it('falls back to a generic sentence for a row with no data', () => {
      expect(messageOf(NotificationType.HomeInvitation, null)).toBe(
        'You have an invitation to join a home',
      );
      expect(messageOf(NotificationType.CollaboratorRoleChanged, null)).toBe(
        'Your role on a shopping list changed',
      );
      expect(messageOf(NotificationType.ExpiryReminder, null)).toBe(
        'Some pantry items expire soon',
      );
      expect(messageOf(NotificationType.RecipeSaved, null)).toBe(
        'A recipe was saved',
      );
    });

    it('omits the batch qualifier for a single-batch item', () => {
      expect(
        messageOf(NotificationType.ExpiryReminder, {
          kind: 'expiryReminder',
          itemName: 'Lettuce',
          daysUntilExpiry: 3,
          isMultiBatch: false,
        }),
      ).toBe('Lettuce: Expires in 3 days');
    });

    // A reminder read a day after it was sent must not keep its send-time count.
    it('counts days from the expiry date on this phone', () => {
      const inTwoDays = new Date();
      inTwoDays.setDate(inTwoDays.getDate() + 2);
      expect(
        messageOf(NotificationType.ExpiryReminder, {
          kind: 'expiryReminder',
          itemName: 'Kale',
          expiresOn: toDateKey(inTwoDays),
          daysUntilExpiry: 5,
          isMultiBatch: false,
        }),
      ).toBe('Kale: Expires in 2 days');
    });

    it('falls back to the sent count when the date is not a date', () => {
      expect(
        messageOf(NotificationType.ExpiryReminder, {
          kind: 'expiryReminder',
          itemName: 'Kale',
          expiresOn: '2026-09-22T12:00:00Z',
          daysUntilExpiry: 1,
          isMultiBatch: false,
        }),
      ).toBe('Kale: Expires tomorrow');
    });

    it('uses "today" / "tomorrow" wording for 0 and 1 day', () => {
      expect(
        messageOf(NotificationType.ExpiryReminder, {
          kind: 'expiryReminder',
          itemName: 'Baby Spinach',
          daysUntilExpiry: 0,
          isMultiBatch: false,
        }),
      ).toBe('Baby Spinach: Expires today');

      expect(
        messageOf(NotificationType.ExpiryReminder, {
          kind: 'expiryReminder',
          itemName: 'Pitas',
          daysUntilExpiry: 1,
          isMultiBatch: false,
        }),
      ).toBe('Pitas: Expires tomorrow');
    });

    it('qualifies a multi-batch item with the opened date in local time', () => {
      const { message } = getNotificationCopy(
        makeExpiry({
          kind: 'expiryReminder',
          itemName: 'Milk',
          daysUntilExpiry: 1,
          isMultiBatch: true,
          batchOpenedAt: '2026-03-05T12:00:00.000Z',
          batchAddedAt: '2026-03-01T12:00:00.000Z',
        }),
        t,
        today,
      );
      // Date is locale/timezone-formatted, so assert structure not an exact day.
      expect(message).toMatch(/^Milk \(opened .+\): Expires tomorrow$/);
      expect(message).not.toContain('Batch');
    });

    it('falls back to the added date when the batch was never opened', () => {
      const { message } = getNotificationCopy(
        makeExpiry({
          kind: 'expiryReminder',
          itemName: 'Yogurt',
          daysUntilExpiry: 3,
          isMultiBatch: true,
          batchOpenedAt: null,
          batchAddedAt: '2026-03-01T12:00:00.000Z',
        }),
        t,
        today,
      );
      expect(message).toMatch(/^Yogurt \(added .+\): Expires in 3 days$/);
    });
  });

  // The server's scheduled and coalesced notifications, worded from their
  // typed data (`docs/api/notifications.md` § Typed data).
  describe('a server-written summary or reminder', () => {
    it('names who changed a pantry and what', () => {
      expect(
        messageOf(NotificationType.NewItemAdded, {
          kind: 'pantryChange',
          pantryName: 'Kitchen',
          itemCount: 1,
          items: pantryItems('Milk'),
          actorNames: ['Ana'],
          actorCount: 1,
        }),
      ).toBe('Ana added Milk to Kitchen');
      expect(
        messageOf(NotificationType.ItemDeleted, {
          kind: 'pantryChange',
          pantryName: 'Kitchen',
          itemCount: 4,
          items: pantryItems('Milk', 'Eggs'),
          actorNames: ['Ana', 'Ben'],
          actorCount: 2,
        }),
      ).toBe('Ana and Ben removed 4 items from Kitchen');
    });

    it.each<[string, string[], number | undefined]>([
      ['Ana, Ben, Cleo and 2 others', ['Ana', 'Ben', 'Cleo', 'Dan', 'Eve'], 5],
      // A person who gave no name is counted, never named.
      ['Ana and 1 other', ['Ana'], 2],
      ['3 people', [], 3],
      ['Someone', [], 1],
      // One stored before the server counted people answers its names' number.
      ['Someone', [], 0],
      // A push from a server that does not count them.
      ['Ana', ['Ana'], undefined],
    ])(
      'says "%s" of the people it names and counts',
      (who, actorNames, actorCount) => {
        expect(
          messageOf(NotificationType.SharedListChanged, {
            kind: 'sharedListChanged',
            listName: 'Groceries',
            actorNames,
            actorCount,
          }),
        ).toBe(`${who} made changes to "Groceries"`);
        expect(
          messageOf(NotificationType.NewItemAdded, {
            kind: 'pantryChange',
            pantryName: 'Kitchen',
            itemCount: 1,
            items: pantryItems('Milk'),
            actorNames,
            actorCount,
          }),
        ).toBe(`${who} added Milk to Kitchen`);
      },
    );

    it('says who changed a shared list and how much', () => {
      const messageFor = (changeCount: number) =>
        messageOf(NotificationType.SharedListChanged, {
          kind: 'sharedListChanged',
          listName: 'Weekly Groceries',
          actorNames: ['Ana'],
          actorCount: 1,
          changeCount,
        });
      expect(messageFor(4)).toBe('Ana made 4 changes to "Weekly Groceries"');
      expect(messageFor(1)).toBe('Ana made 1 change to "Weekly Groceries"');
      expect(
        getPushTrayCopy({
          type: NotificationType.SharedListChanged,
          listName: 'Weekly Groceries',
          actorNames: JSON.stringify(['Ana']),
          actorCount: '2',
          changeCount: '4',
        }),
      ).toEqual({
        title: 'Shopping list updated',
        body: 'Ana and 1 other made 4 changes to "Weekly Groceries"',
      });
    });

    it("says how much a list's reminder has left to buy", () => {
      expect(
        messageOf(NotificationType.ListReminder, {
          kind: 'listReminder',
          listName: 'Groceries',
          itemCount: 3,
        }),
      ).toBe('Groceries has 3 items to buy');
      expect(
        messageOf(NotificationType.ListReminder, {
          kind: 'listReminder',
          listName: 'Groceries',
          itemCount: 0,
        }),
      ).toBe('Your reminder for Groceries');
    });

    it('names what may run out, counting what it cannot name', () => {
      expect(
        messageOf(NotificationType.RunningLow, {
          kind: 'runningLow',
          itemCount: 2,
          items: [{ name: 'Milk' }, { name: 'Eggs' }],
        }),
      ).toBe('Milk and Eggs may run out soon');
      expect(
        messageOf(NotificationType.RunningLow, {
          kind: 'runningLow',
          itemCount: 4,
          items: [],
        }),
      ).toBe('4 items may run out soon');
      expect(messageOf(NotificationType.RunningLow, null)).toBe(
        'Some pantry items may run out soon',
      );
    });

    it('counts the meals of a reminder that names none', () => {
      expect(
        messageOf(NotificationType.MealPlanReminder, {
          kind: 'mealPlanReminder',
          mealCount: 2,
          meals: [],
        }),
      ).toBe('2 meals planned for today');
    });

    it("names the day's meals, counting the rest", () => {
      expect(
        messageOf(NotificationType.MealPlanReminder, {
          kind: 'mealPlanReminder',
          mealCount: 5,
          meals: ['Oats', 'Salad', 'Soup'].map(name => ({
            name,
          })),
        }),
      ).toBe('Planned today: Oats, Salad, Soup and 2 others');
    });

    it('tells when to start cooking in the reader’s clock', () => {
      expect(
        messageOf(NotificationType.CookingReminder, {
          kind: 'cookingReminder',
          recipeName: 'Lasagna',
          mealTime: '18:30',
        }),
      ).toBe('Start Lasagna now to eat at 6:30 PM');
      expect(
        messageOf(NotificationType.CookingReminder, {
          kind: 'cookingReminder',
          recipeName: 'Lasagna',
        }),
      ).toBe('Start Lasagna now');
    });

    it('lists only the figures a weekly digest has', () => {
      expect(
        messageOf(NotificationType.WeeklyDigest, {
          kind: 'pantryWeeklyDigest',
          itemsAdded: 1,
          itemsUsed: 0,
          itemsWasted: 2,
          itemsExpiringSoon: 3,
        }),
      ).toBe('1 item added, 2 wasted, 3 expiring this week');
    });

    it('words a monthly report from its counts', () => {
      expect(
        messageOf(NotificationType.MonthlyReport, {
          kind: 'monthlyReport',
          purchaseCount: 12,
          recipesCooked: 1,
          wastedItemCount: 0,
        }),
      ).toBe('12 purchases, 1 recipe cooked');
    });

    it('falls back to a sentence when the data names nothing', () => {
      expect(
        messageOf(NotificationType.RecipeRecommendations, {
          kind: 'recipeRecommendations',
          recipes: [],
        }),
      ).toBe("Recipes match what's in your pantry");
      expect(messageOf(NotificationType.WeeklyDigest, null)).toBe(
        'Your weekly pantry summary is ready',
      );
      expect(messageOf(NotificationType.NewItemAdded, null)).toBe(
        'An item was added',
      );
    });

    // Push data is a flat string map: the lists arrive as JSON text.
    it('words the same notification from its push data', () => {
      expect(
        getPushTrayCopy({
          type: NotificationType.LowStock,
          itemName: 'Rice',
          currentQuantity: '2',
          unitSymbol: 'lb',
        }),
      ).toEqual({
        title: 'Low stock',
        body: 'Rice is running low (2 lb left)',
      });
      expect(
        getPushTrayCopy({
          type: NotificationType.RecipeRecommendations,
          recipeCount: '2',
          recipeNames: '["Chili","Tacos"]',
        }),
      ).toEqual({
        title: 'Recipes for your pantry',
        body: 'Your pantry is ready for Chili and Tacos',
      });
    });
  });
});
