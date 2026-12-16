import { useEffect, useEffectEvent } from 'react';
import { act, renderHook } from '@testing-library/react-native';

/**
 * Pins what `react.md`'s ref rule rests on: on the installed React, compiled
 * by the React Compiler as app code is, an Effect Event reads the latest props
 * and doesn't re-run the Effect that calls it when only those props change.
 */

type Listener = () => void;

function createEmitter() {
  const listeners = new Set<Listener>();
  return {
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    emit() {
      listeners.forEach(listener => {
        listener();
      });
    },
  };
}

type Emitter = ReturnType<typeof createEmitter>;

const seen = jest.fn<void, [string]>();
const subscribed = jest.fn<void, []>();

function useLabelOnEmit({
  emitter,
  label,
}: {
  emitter: Emitter;
  label: string;
}) {
  const onEmit = useEffectEvent(() => {
    seen(label);
  });
  useEffect(() => {
    subscribed();
    return emitter.subscribe(() => {
      onEmit();
    });
  }, [emitter]);
}

function useLabelOnUnmount({ label }: { label: string }) {
  const onUnmount = useEffectEvent(() => {
    seen(label);
  });
  useEffect(() => () => onUnmount(), []);
}

beforeEach(() => {
  seen.mockReset();
  subscribed.mockReset();
});

describe('an Effect Event', () => {
  it('reads the latest props when its Effect calls it', () => {
    const emitter = createEmitter();
    const { rerender } = renderHook(useLabelOnEmit, {
      initialProps: { emitter, label: 'first' },
    });

    rerender({ emitter, label: 'second' });
    act(() => {
      emitter.emit();
    });

    expect(seen).toHaveBeenCalledTimes(1);
    expect(seen).toHaveBeenLastCalledWith('second');
  });

  it("doesn't re-run the Effect when only the props it reads change", () => {
    const emitter = createEmitter();
    const { rerender } = renderHook(useLabelOnEmit, {
      initialProps: { emitter, label: 'first' },
    });

    rerender({ emitter, label: 'second' });
    rerender({ emitter, label: 'third' });

    expect(subscribed).toHaveBeenCalledTimes(1);
  });

  it("reads the latest props from its Effect's cleanup on unmount", () => {
    const { rerender, unmount } = renderHook(useLabelOnUnmount, {
      initialProps: { label: 'first' },
    });

    rerender({ label: 'second' });
    unmount();

    expect(seen).toHaveBeenCalledTimes(1);
    expect(seen).toHaveBeenLastCalledWith('second');
  });

  it('re-runs the Effect when a dependency changes', () => {
    const emitter = createEmitter();
    const { rerender } = renderHook(useLabelOnEmit, {
      initialProps: { emitter, label: 'first' },
    });

    rerender({ emitter: createEmitter(), label: 'first' });

    expect(subscribed).toHaveBeenCalledTimes(2);
  });
});
