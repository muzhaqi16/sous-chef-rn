import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  appForegrounded,
  EdgeServer,
  renderScreenOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { MealTimesDocument } from '#features/mealPlan/hooks/useMealIsOver.generated';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import { HomeTabs } from '#navigation/stacks/HomeTabs';
import { navigationRef } from '#services/NavigationService';

const showTab = (screen: 'Today' | 'Pantry') => {
  act(() => {
    navigationRef.navigate('Home', { screen });
  });
};

// Today reads its meal times from the server; the flags are the session's,
// read whichever tab shows.
it('leaves a home tab the app hides unread until it is shown', async () => {
  const server = new EdgeServer()
    .answers(MealTimesDocument, {})
    .answers(MyFeatureFlagsDocument, {});
  // The resync reads which tab is on screen from the app's tabs.
  renderScreenOnDevice(
    HomeTabs,
    { name: 'Home' },
    { seed: [anAccount({ id: 'user-1' })], link: server.link, resync: true },
  );
  await server.answered(MealTimesDocument);
  await server.answered(MyFeatureFlagsDocument);
  showTab('Pantry');

  await appForegrounded();
  await server.answered(MyFeatureFlagsDocument, 2);
  expect(server.requestsFor(MealTimesDocument)).toHaveLength(1);

  showTab('Today');
  await server.answered(MealTimesDocument, 2);
});
