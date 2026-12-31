import React, { useState } from 'react';
import { act, screen, userEvent } from '@testing-library/react-native';
import { MembershipRole } from '#graphql/generated/schemaTypes';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { aMealTemplate } from '#/test-utils/builders/mealPlan';
import {
  EdgeServer,
  renderOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import {
  CreateMealTemplateDocument,
  DeleteMealTemplateDocument,
} from '#features/mealPlan/graphql/mealTemplate.generated';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';
import { alertService } from '#services/alertService';
import { TemplateSheets } from '../TemplateSheets';

/** A screen offering templates: its browser open until one is picked. */
function Templates() {
  const [browsing, setBrowsing] = useState(true);
  return (
    <TemplateSheets
      browserVisible={browsing}
      onCloseBrowser={() => setBrowsing(false)}
    />
  );
}

/** `home-1`, where the person is only a guest. */
const guestOfHome = aHome({
  id: 'home-1',
  name: 'Family',
  role: MembershipRole.Guest,
});

const weeklyHealthy = aMealTemplate({ id: 'tmpl-1', name: 'Weekly Healthy' });

/** Picks `Weekly Healthy` in the browser, opening its preview. */
const pick = async (
  seed: Seed[] = [weeklyHealthy],
  server = new EdgeServer(),
) => {
  const user = userEvent.setup();
  renderOnDevice(<Templates />, {
    seed: [anAccount({ id: 'user-1' }), ...seed],
    link: server.link,
    screens: { MealTemplateBuilder: standIn },
  });
  await user.press(screen.getByText('Weekly Healthy'));
  return user;
};

const shown = (testID: string) => screen.queryByTestId(testID) !== null;

describe('TemplateSheets', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('opens a picked template in place of the browser, offering its owner every action', async () => {
    await pick();

    expect(screen.queryByText('Browse templates')).toBeNull();
    expect(shown(mealPlanTestIDs.templatePreviewEditButton)).toBe(true);
    expect(shown(mealPlanTestIDs.templatePreviewDuplicateButton)).toBe(true);
    expect(shown(mealPlanTestIDs.templatePreviewDeleteButton)).toBe(true);
  });

  it('offers only duplicate on a home template the user may only view', async () => {
    await pick([
      guestOfHome,
      aMealTemplate({
        id: 'tmpl-1',
        name: 'Weekly Healthy',
        homeId: 'home-1',
        ownerId: 'someone-else',
      }),
    ]);

    expect(shown(mealPlanTestIDs.templatePreviewEditButton)).toBe(false);
    expect(shown(mealPlanTestIDs.templatePreviewDeleteButton)).toBe(false);
    expect(shown(mealPlanTestIDs.templatePreviewDuplicateButton)).toBe(true);
  });

  it('closes the preview and opens the builder on edit', async () => {
    const user = await pick();

    await user.press(
      screen.getByTestId(mealPlanTestIDs.templatePreviewEditButton),
    );

    expect(
      screen.getByText(
        standInText('MealTemplateBuilder', { templateId: 'tmpl-1' }),
      ),
    ).toBeVisible();
    // Closed, not just hidden under the builder.
    expect(
      screen.queryByTestId(mealPlanTestIDs.templatePreviewEditButton, {
        includeHiddenElements: true,
      }),
    ).toBeNull();
  });

  it('deletes only once asked, closing the preview and sending the delete', async () => {
    const server = new EdgeServer();
    const user = await pick([weeklyHealthy], server);

    await user.press(
      screen.getByTestId(mealPlanTestIDs.templatePreviewDeleteButton),
    );
    const [title, message, buttons] =
      jest.mocked(alertService.alert).mock.lastCall ?? [];
    expect(title).toBe('Delete template');
    expect(message).toContain('Weekly Healthy');

    act(() => buttons?.find(b => b.style === 'cancel')?.onPress?.());
    expect(server.requestsFor(DeleteMealTemplateDocument)).toEqual([]);
    expect(shown(mealPlanTestIDs.templatePreviewDeleteButton)).toBe(true);

    act(() => buttons?.find(b => b.style === 'destructive')?.onPress?.());
    await server.receives(DeleteMealTemplateDocument);

    expect(server.requestsFor(DeleteMealTemplateDocument)).toEqual([
      { input: expect.objectContaining({ id: 'tmpl-1' }) },
    ]);
    expect(shown(mealPlanTestIDs.templatePreviewDeleteButton)).toBe(false);
  });

  it('copies under the name given, and closes the preview once the copy settles', async () => {
    const server = new EdgeServer().answers(CreateMealTemplateDocument, {
      createMealTemplate: { __typename: 'CreateMealTemplatePayload' },
    });
    const user = await pick([weeklyHealthy], server);

    await user.press(
      screen.getByTestId(mealPlanTestIDs.templatePreviewDuplicateButton),
    );
    const name = screen.getByTestId(mealPlanTestIDs.templateDuplicateNameInput);
    expect(name.props.value).toBe('Weekly Healthy (copy)');
    await user.clear(name);
    await user.type(name, '  Spring Week ');
    await user.press(
      screen.getByTestId(mealPlanTestIDs.templateDuplicateConfirmButton),
    );
    await server.answered(CreateMealTemplateDocument);
    await act(async () => undefined);

    expect(server.requestsFor(CreateMealTemplateDocument)).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({ name: 'Spring Week' }),
      }),
    ]);
    expect(shown(mealPlanTestIDs.templateDuplicateNameInput)).toBe(false);
    expect(shown(mealPlanTestIDs.templatePreviewDuplicateButton)).toBe(false);
  });
});
