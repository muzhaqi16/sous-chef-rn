import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { theReference } from '#/test-utils/builders/reference';
import { useChainIndex } from '../storeChainData';

describe('the store chains on the device', () => {
  it('reads the chains by id', () => {
    const { result } = renderHookOnDevice(useChainIndex, {
      seed: [theReference({ chains: [{ id: 'ch-1', name: 'Conad' }] })],
    });

    expect(result.current.get('ch-1')).toEqual({ id: 'ch-1', name: 'Conad' });
  });
});
