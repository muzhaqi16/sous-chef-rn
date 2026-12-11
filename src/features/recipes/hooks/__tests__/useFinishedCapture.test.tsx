import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useFinishedCapture } from '../useFinishedCapture';
import { RecipeCaptureDocument } from '../useRecipeCapture.generated';

/** A server the device cannot reach for the capture. */
const unreachable = () =>
  new EdgeServer().fails(RecipeCaptureDocument, new Error('no route to host'));

describe('useFinishedCapture', () => {
  it('says the capture could not be read, rather than holding no draft, and reads it again on retry', async () => {
    const server = unreachable();
    const { result } = renderHookOnDevice(
      () => useFinishedCapture('capture-1'),
      { link: server.link },
    );
    await server.answered(RecipeCaptureDocument);

    expect(result.current.capture).toBeNull();
    expect(result.current.state).toBe('error');

    act(() => {
      result.current.retry();
    });
    await server.answered(RecipeCaptureDocument, 2);

    expect(server.requestsFor(RecipeCaptureDocument)).toEqual([
      { id: 'capture-1' },
      { id: 'capture-1' },
    ]);
  });

  it('reads nothing, and fails nothing, with no capture named', () => {
    const server = unreachable();

    const { result } = renderHookOnDevice(() => useFinishedCapture(undefined), {
      link: server.link,
    });

    expect(server.requestsFor(RecipeCaptureDocument)).toEqual([]);
    expect(result.current.state).toBe('empty');
  });
});
