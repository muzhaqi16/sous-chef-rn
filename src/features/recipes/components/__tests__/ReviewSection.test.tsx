import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  aRecipe,
  aRecipeAnswer,
  aReviewsAnswer,
  theHelpfulVotes,
  theReviews,
  type ReviewSeed,
} from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { CreateUserReportDocument } from '#features/profile/hooks/useReportContent.generated';
import { profileTestIDs } from '#features/profile/testIDs';
import {
  GetRecipeDocument,
  GetRecipeReviewsDocument,
} from '#features/recipes/graphql/recipe.generated';
import {
  CreateRecipeReviewDocument,
  DeleteRecipeReviewDocument,
  UpdateReviewHelpfulDocument,
  UpdateRecipeReviewDocument,
} from '#features/recipes/graphql/recipeReview.generated';
import { useRecipeData } from '#features/recipes/hooks/useRecipeData';
import { useRecipeReviews } from '#features/recipes/hooks/useRecipeReviews';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { ReviewSection } from '../ReviewSection';

const t = translateIn('recipes');

const ME = { id: 'user-1', name: 'Me' };
const BO = { id: 'user-2', name: 'Bo' };
const CY = { id: 'user-3', name: 'Cy' };

/** Bo's five stars, which three people found helpful. */
const BOS: ReviewSeed = {
  id: 'rev-1',
  recipeId: 'r1',
  author: BO,
  rating: 5,
  comment: 'Lovely',
  helpfulCount: 3,
};
/** The person's own three stars, at the server's second version. */
const MINE: ReviewSeed = {
  id: 'rev-2',
  recipeId: 'r1',
  author: ME,
  rating: 3,
  comment: 'Fine',
  version: 2,
};

/** Soup, held, rated as the reviews given rate it. */
const soupRatedBy = (...reviews: ReviewSeed[]): Seed[] => [
  aRecipe({
    id: 'r1',
    name: 'Soup',
    status: 'PUBLISHED',
    ratings: reviews.map(review => review.rating ?? 4),
  }),
  theReviews(...reviews),
];

/** The reviews as the recipe's page shows them, under its recipe's read. */
function RecipeReviews({ recipeId }: { recipeId: string }) {
  const { backendRecipe } = useRecipeData({
    recipeId,
    hint: undefined,
    openFailure: null,
  });
  const { state, actions } = useRecipeReviews({
    recipeId,
    recipe: backendRecipe ?? null,
  });
  return <ReviewSection {...state} {...actions} />;
}

function openReviews(
  seed: Seed[],
  {
    recipeId = 'r1',
    server = new EdgeServer(),
  }: { recipeId?: string; server?: EdgeServer } = {},
) {
  renderOnDevice(<RecipeReviews recipeId={recipeId} />, {
    seed: [anAccount({ id: ME.id }), ...seed],
    link: server.link,
  });
  return server;
}

/** The reviewers' names, in the order the section lists them. */
const reviewers = () =>
  screen
    .queryAllByText(/^(Me|Bo|Cy|Deleted user)$/)
    .map(node => String(node.props.children));

const press = (
  element: Parameters<ReturnType<typeof userEvent.setup>['press']>[0],
) => userEvent.setup().press(element);

const pressLabel = (label: string) => press(screen.getByLabelText(label));

/** The section's write button; an open sheet's title says the same. */
async function openTheSheet() {
  const [button] = screen.getAllByText(t('recipes.writeReview'));
  if (!button) throw new Error('no write button');
  await press(button);
}

/** Presses a button of the last alert raised. */
async function answerAlert(text: string) {
  const [, , buttons] = jest.mocked(alertService.alert).mock.lastCall ?? [];
  const onPress = buttons?.find(button => button.text === text)?.onPress;
  if (!onPress) throw new Error(`no "${text}" in the last alert`);
  await act(async () => {
    onPress();
  });
}

const reportButton = (reviewId: string) =>
  screen.queryByTestId(recipesTestIDs.reviewReportButton(reviewId));

/** The section's summary: the average and how many reviews it counts. */
const summary = (average: string, count: number) => {
  expect(screen.getByText(average)).toBeOnTheScreen();
  expect(
    screen.getByText(t('recipes.reviewCount', { count })),
  ).toBeOnTheScreen();
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('a recipe the device holds', () => {
  it('lists its reviews most helpful first, each by its author, and offers to write one', () => {
    openReviews([
      ...soupRatedBy(
        BOS,
        {
          id: 'rev-3',
          recipeId: 'r1',
          author: CY,
          rating: 3,
          writtenAt: '2026-11-02T10:00:00.000Z',
        },
        { id: 'rev-4', recipeId: 'r1', author: null, rating: 4 },
      ),
    ]);

    expect(reviewers()).toEqual(['Bo', 'Cy', 'Deleted user']);
    expect(screen.getByText('Lovely')).toBeOnTheScreen();
    expect(
      screen.getByText(t('recipes.helpfulWithCount', { count: 3 })),
    ).toBeOnTheScreen();
    summary('4.0', 3);
    expect(screen.getByText(t('recipes.writeReview'))).toBeOnTheScreen();
    // A review is reported by its author, so one whose author is gone is not.
    expect(reportButton('rev-1')).toBeOnTheScreen();
    expect(reportButton('rev-4')).toBeNull();
  });

  it("shows the person's own review apart, with no write or report on it", () => {
    openReviews(soupRatedBy(BOS, MINE));

    expect(screen.getByText(t('recipes.yourReview'))).toBeOnTheScreen();
    expect(screen.queryByText(t('recipes.writeReview'))).toBeNull();
    expect(reportButton('rev-2')).toBeNull();
    expect(reportButton('rev-1')).toBeOnTheScreen();
  });

  it("shows nothing on the person's own recipe", () => {
    openReviews([aRecipe({ id: 'r1', author: ME, ratings: [] })]);

    expect(screen.queryByText(t('recipes.reviews'))).toBeNull();
  });

  it('takes no first review while unpublished, says why, and shows those it has', () => {
    const draft = aRecipe({ id: 'r1', name: 'Soup', status: 'DRAFT' });
    openReviews([draft, theReviews(BOS)]);

    expect(reviewers()).toEqual(['Bo']);
    expect(
      screen.getByRole('button', {
        name: `${t('recipes.writeReview')}, ${t(
          'recipes.reviewOncePublished',
        )}`,
      }),
    ).toBeDisabled();
    expect(screen.getByText(t('recipes.reviewOncePublished'))).toBeVisible();
  });

  it('shows nothing while unpublished with no reviews', () => {
    openReviews([
      aRecipe({ id: 'r1', name: 'Soup', status: 'DRAFT' }),
      theReviews(),
    ]);

    expect(screen.queryByText(t('recipes.reviews'))).toBeNull();
  });

  it('writes a review: a rating is asked for on the field, then it shows at once', async () => {
    const server = new EdgeServer().answers(CreateRecipeReviewDocument, {
      createRecipeReview: null,
    });
    openReviews(soupRatedBy(), { server });
    expect(screen.getByText(t('recipes.noReviews'))).toBeOnTheScreen();

    await openTheSheet();
    expect(screen.getByText(t('recipes.commentOptional'))).toHaveProp(
      'nativeID',
      screen.getByPlaceholderText(t('recipes.reviewPlaceholder')).props
        .accessibilityLabelledBy,
    );
    await pressLabel(t('recipes.submitReview'));
    expect(screen.getByText(t('recipes.ratingRequired'))).toBeOnTheScreen();
    expect(server.requestsFor(CreateRecipeReviewDocument)).toEqual([]);

    await pressLabel(t('a11y.rateStars', { count: 4 }));
    fireEvent.changeText(
      screen.getByPlaceholderText(t('recipes.reviewPlaceholder')),
      '  Lovely  ',
    );
    await pressLabel(t('recipes.submitReview'));
    await server.answered(CreateRecipeReviewDocument);

    expect(server.requestsFor(CreateRecipeReviewDocument)).toEqual([
      {
        input: {
          id: expect.any(String),
          recipeId: 'r1',
          rating: 4,
          comment: 'Lovely',
        },
      },
    ]);
    expect(screen.getByText(t('recipes.yourReview'))).toBeOnTheScreen();
    expect(screen.getByText('Lovely')).toBeOnTheScreen();
    expect(screen.queryByText(t('recipes.noReviews'))).toBeNull();
    summary('4.0', 1);
    expect(toastService.success).toHaveBeenCalledWith(
      t('recipes.reviewSubmitted'),
    );
    expect(
      screen.queryByPlaceholderText(t('recipes.reviewPlaceholder')),
    ).toBeNull();
  });

  it('opens the sheet fresh: what was typed goes with the closing', async () => {
    openReviews(soupRatedBy());
    await openTheSheet();
    fireEvent.changeText(
      screen.getByPlaceholderText(t('recipes.reviewPlaceholder')),
      'Half done',
    );
    await pressLabel(t('recipes.submitReview'));

    await pressLabel(t('labels.close'));
    await answerAlert(t('labels.discard'));
    await openTheSheet();

    expect(
      screen.getByPlaceholderText(t('recipes.reviewPlaceholder')),
    ).toHaveDisplayValue('');
    expect(screen.queryByText(t('recipes.ratingRequired'))).toBeNull();
  });

  describe('an edit of the own review', () => {
    /** Opens the edit on what the review says, picks `stars` and sends it. */
    async function editTo(stars: number, server: EdgeServer, comment?: string) {
      openReviews(soupRatedBy(BOS, MINE), { server });
      await pressLabel(t('recipes.editReviewA11y'));
      expect(
        screen.getByPlaceholderText(t('recipes.reviewPlaceholder')),
      ).toHaveDisplayValue('Fine');
      await pressLabel(t('a11y.rateStars', { count: stars }));
      if (comment !== undefined) {
        fireEvent.changeText(
          screen.getByPlaceholderText(t('recipes.reviewPlaceholder')),
          comment,
        );
      }
      await pressLabel(t('recipes.updateReview'));
      await server.answered(UpdateRecipeReviewDocument);
    }

    it('sends the whole form at the version the device holds, and shows at once', async () => {
      const server = new EdgeServer().answers(UpdateRecipeReviewDocument, {
        updateRecipeReview: null,
      });

      await editTo(5, server);

      expect(server.requestsFor(UpdateRecipeReviewDocument)).toEqual([
        {
          input: {
            id: 'rev-2',
            version: 2,
            rating: 5,
            comment: 'Fine',
          },
        },
      ]);
      summary('5.0', 2);
      expect(toastService.success).toHaveBeenCalledWith(
        t('recipes.reviewUpdated'),
      );
    });

    it('takes the comment away when it is emptied', async () => {
      const server = new EdgeServer().answers(UpdateRecipeReviewDocument, {
        updateRecipeReview: null,
      });

      await editTo(3, server, '  ');

      expect(server.requestsFor(UpdateRecipeReviewDocument)).toEqual([
        { input: { id: 'rev-2', version: 2, rating: 3, comment: null } },
      ]);
      expect(screen.queryByText('Fine')).toBeNull();
    });

    it('shows the review as it stood when the server holds a newer one', async () => {
      const server = new EdgeServer().answers(UpdateRecipeReviewDocument, {
        updateRecipeReview: {
          __typename: 'ConflictError',
          code: ErrorCode.VersionConflict,
          message: 'stale',
        },
      });

      await editTo(1, server);

      summary('4.0', 2);
      expect(toastService.error).toHaveBeenCalledTimes(1);
      expect(toastService.success).not.toHaveBeenCalled();
    });
  });

  describe('deleting the own review, once confirmed', () => {
    async function deleteMine(server: EdgeServer) {
      openReviews(soupRatedBy(BOS, MINE), { server });
      await pressLabel(t('recipes.deleteReviewA11y'));
      await answerAlert(t('labels.delete'));
      await server.answered(DeleteRecipeReviewDocument);
    }

    it('takes it away at once, with the counts moved', async () => {
      const server = new EdgeServer().answers(DeleteRecipeReviewDocument, {
        deleteRecipeReview: null,
      });

      await deleteMine(server);

      expect(server.requestsFor(DeleteRecipeReviewDocument)).toEqual([
        { input: { id: 'rev-2' } },
      ]);
      expect(reviewers()).toEqual(['Bo']);
      expect(screen.getByText(t('recipes.writeReview'))).toBeOnTheScreen();
      summary('5.0', 1);
      expect(toastService.success).toHaveBeenCalledWith(
        t('recipes.reviewDeleted'),
      );
    });

    it('puts it back when the server refuses', async () => {
      const server = new EdgeServer().answers(DeleteRecipeReviewDocument, {
        deleteRecipeReview: {
          __typename: 'ForbiddenError',
          code: ErrorCode.Forbidden,
          message: 'no',
        },
      });

      await deleteMine(server);

      expect(screen.getByText(t('recipes.yourReview'))).toBeOnTheScreen();
      summary('4.0', 2);
      expect(toastService.error).toHaveBeenCalledTimes(1);
    });
  });

  it.each([
    {
      name: 'a vote, kept once the server answers with the vote alone',
      voted: false,
      shown: 4,
      server: () =>
        new EdgeServer().answers(UpdateReviewHelpfulDocument, {
          updateReviewHelpful: {
            __typename: 'UpdateReviewHelpfulPayload',
            converged: false,
            reviewHelpful: {
              id: 'user:user-1:rev-1',
              reviewId: 'rev-1',
              isHelpful: true,
            },
          },
        }),
    },
    // The server held the vote already, so the count moved here is not its
    // count: the held one stands until the next pull.
    {
      name: 'nothing, once the server answers that it held the vote already',
      voted: false,
      shown: 3,
      server: () =>
        new EdgeServer().answers(UpdateReviewHelpfulDocument, {
          updateReviewHelpful: {
            __typename: 'UpdateReviewHelpfulPayload',
            converged: true,
            reviewHelpful: {
              id: 'user:user-1:rev-1',
              reviewId: 'rev-1',
              isHelpful: true,
            },
          },
        }),
    },
    {
      name: 'a vote taken back, while the server queues it',
      voted: true,
      shown: 2,
      server: () =>
        new EdgeServer().answers(UpdateReviewHelpfulDocument, {
          updateReviewHelpful: null,
        }),
    },
  ])('moves the helpful count by $name', async ({ voted, shown, ...edge }) => {
    const server = edge.server();
    openReviews(
      [
        ...soupRatedBy(BOS),
        ...(voted ? [theHelpfulVotes(ME.id, 'rev-1')] : []),
      ],
      { server },
    );

    await press(screen.getByText(t('recipes.helpfulWithCount', { count: 3 })));
    await server.answered(UpdateReviewHelpfulDocument);

    expect(server.requestsFor(UpdateReviewHelpfulDocument)).toEqual([
      {
        input: {
          reviewId: 'rev-1',
          isHelpful: !voted,
        },
      },
    ]);
    expect(
      screen.getByText(t('recipes.helpfulWithCount', { count: shown })),
    ).toBeOnTheScreen();
  });

  it("reports someone else's review with the reason chosen", async () => {
    const server = openReviews(soupRatedBy(BOS));

    const button = reportButton('rev-1');
    if (!button) throw new Error('no report button on Bo’s review');
    await press(button);
    await press(screen.getByTestId(profileTestIDs.reportReason('SPAM')));
    await press(screen.getByTestId(profileTestIDs.reportSendButton));
    await server.receives(CreateUserReportDocument);

    expect(server.requestsFor(CreateUserReportDocument)).toEqual([
      {
        input: {
          reportedUserId: BO.id,
          contentType: 'RECIPE_REVIEW',
          contentId: 'rev-1',
          type: 'SPAM',
        },
      },
    ]);
  });
});

describe('a recipe no held scope reaches', () => {
  const ITS_REVIEW = {
    id: 'rev-9',
    author: BO,
    rating: 5,
    helpfulCount: 2,
  };

  /** The server answers the recipe, and its reviews as given. */
  const serverWith = (reviews: Omit<ReviewSeed, 'recipeId'>[]) =>
    new EdgeServer()
      .answers(
        GetRecipeDocument,
        aRecipeAnswer({ id: 'r9', status: 'PUBLISHED' }),
      )
      .answers(GetRecipeReviewsDocument, aReviewsAnswer('r9', reviews));

  it("reads its reviews online, and the person's vote from the device", async () => {
    const server = serverWith([ITS_REVIEW]).answers(
      UpdateReviewHelpfulDocument,
      { updateReviewHelpful: null },
    );
    openReviews([theHelpfulVotes(ME.id, 'rev-9')], {
      recipeId: 'r9',
      server,
    });
    await server.answered(GetRecipeReviewsDocument);

    expect(reviewers()).toEqual(['Bo']);
    await press(screen.getByText(t('recipes.helpfulWithCount', { count: 2 })));
    await server.receives(UpdateReviewHelpfulDocument);

    expect(server.requestsFor(UpdateReviewHelpfulDocument)).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({
          reviewId: 'rev-9',
          isHelpful: false,
        }),
      }),
    ]);
  });

  it('reads its reviews again once a write applies', async () => {
    const server = serverWith([ITS_REVIEW]).answers(
      CreateRecipeReviewDocument,
      {
        createRecipeReview: {
          __typename: 'CreateRecipeReviewPayload',
          recipeReview: { id: 'rev-new', recipeId: 'r9', rating: 5 },
          recipe: null,
        },
      },
    );
    openReviews([], { recipeId: 'r9', server });
    await server.answered(GetRecipeReviewsDocument);
    server.answers(
      GetRecipeReviewsDocument,
      aReviewsAnswer('r9', [
        { id: 'rev-new', author: ME, rating: 5 },
        ITS_REVIEW,
      ]),
    );

    await openTheSheet();
    await pressLabel(t('a11y.rateStars', { count: 5 }));
    await pressLabel(t('recipes.submitReview'));
    await server.answered(GetRecipeReviewsDocument, 2);

    expect(screen.getByText(t('recipes.yourReview'))).toBeOnTheScreen();
    expect(reviewers()).toEqual(['Me', 'Bo']);
  });

  it('says a read that failed failed, offers no write, and a retry reads them', async () => {
    const server = serverWith([ITS_REVIEW]).fails(
      GetRecipeReviewsDocument,
      new Error('down'),
      { times: 1 },
    );
    openReviews([], { recipeId: 'r9', server });
    await server.answered(GetRecipeReviewsDocument);

    expect(screen.getByText(t('dataState.errorTitle'))).toBeOnTheScreen();
    expect(screen.queryByText(t('recipes.noReviews'))).toBeNull();
    // Unread, a review the person already wrote cannot be told from none.
    expect(screen.queryByText(t('recipes.writeReview'))).toBeNull();

    await press(screen.getByText(t('labels.tryAgain')));
    await server.answered(GetRecipeReviewsDocument, 2);

    expect(reviewers()).toEqual(['Bo']);
    expect(screen.queryByText(t('dataState.errorTitle'))).toBeNull();
  });
});
