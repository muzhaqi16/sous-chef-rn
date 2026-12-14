import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { useStore } from '#store';
import { useBudgetAndPricesEnabled } from '../useBudgetAndPricesEnabled';

const given = ({
  offered,
  answer,
}: {
  offered: boolean;
  answer: boolean | null;
}) => {
  useStore.setState({ isBudgetAndPricesEnabled: answer });
  return renderHookOnDevice(() => useBudgetAndPricesEnabled(), {
    buildFlags: { budgetAndPrices: offered },
  }).result.current;
};

describe('useBudgetAndPricesEnabled', () => {
  // Prices stay hidden until there is enough price data and the user says yes.
  it('is off for an account that never answered', () => {
    expect(given({ offered: true, answer: null })).toBe(false);
  });

  it('is on once the account turns it on', () => {
    expect(given({ offered: true, answer: true })).toBe(true);
  });

  it('is off after "Not now"', () => {
    expect(given({ offered: true, answer: false })).toBe(false);
  });

  it('stays off where the build withholds it, whatever the account chose', () => {
    expect(given({ offered: false, answer: true })).toBe(false);
  });
});
