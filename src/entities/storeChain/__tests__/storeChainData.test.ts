import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { theReference } from '#/test-utils/builders/reference';
import { useStoreChains } from '../storeChainData';

describe('the store chains on the device', () => {
  it('reads the chains', () => {
    const { result } = renderHookOnDevice(useStoreChains, {
      seed: [theReference({ chains: [{ id: 'ch-1', name: 'Conad' }] })],
    });

    expect(result.current).toEqual([{ id: 'ch-1', name: 'Conad' }]);
  });
});
