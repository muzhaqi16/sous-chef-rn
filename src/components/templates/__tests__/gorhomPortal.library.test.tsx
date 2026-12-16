/**
 * The INSTALLED @gorhom/portal, which `BottomSheetModal` renders every sheet
 * through. An add sheet reads the data an add changes inside its content
 * (`AddItemSheet`), and passes its owner's context in as props, for the
 * reasons below; a failure here means that reason is stale.
 */

import { fireEvent, render, screen } from '@testing-library/react-native';
import React, {
  createContext,
  Profiler,
  useContext,
  useState,
  type ReactNode,
} from 'react';
import { Text } from '#components/atoms/Text';
import { Pressable } from '#components/atoms/themedComponents';

// The package's `react-native` entry is TypeScript source jest does not
// transform; the CommonJS build is the same code.
const { Portal, PortalProvider } = jest.requireActual<{
  Portal: React.ComponentType<{ children: ReactNode }>;
  PortalProvider: React.ComponentType<{ children: ReactNode }>;
}>('@gorhom/portal/lib/commonjs');

const Where = createContext('above the host');

function Owned({ label }: { label: string }) {
  return <Text role="body">{label}</Text>;
}

function Counter() {
  const [count, setCount] = useState(0);
  return (
    <Pressable onPress={() => setCount(count + 1)}>
      <Text role="body">{`count ${count}`}</Text>
    </Pressable>
  );
}

function Reader() {
  return <Text role="body">{useContext(Where)}</Text>;
}

/** Records every commit under the provider, the host's included. */
const committing = (commits: string[], children: ReactNode) => (
  <Profiler id="app" onRender={(_id, phase) => commits.push(phase)}>
    <PortalProvider>{children}</PortalProvider>
  </Profiler>
);

describe('content sent through a gorhom portal', () => {
  it('reaches the host a commit after its owner re-renders it', () => {
    const commits: string[] = [];
    const sheet = (label: string) =>
      committing(
        commits,
        <Portal>
          <Owned label={label} />
        </Portal>,
      );
    const view = render(sheet('before'));
    commits.length = 0;

    view.rerender(sheet('after'));

    expect(screen.getByText('after')).toBeOnTheScreen();
    expect(commits).toEqual(['update', 'update']);
  });

  it('changes state of its own in one commit', () => {
    const commits: string[] = [];
    render(
      committing(
        commits,
        <Portal>
          <Counter />
        </Portal>,
      ),
    );
    commits.length = 0;

    fireEvent.press(screen.getByText('count 0'));

    expect(screen.getByText('count 1')).toBeOnTheScreen();
    expect(commits).toEqual(['update']);
  });

  it('sees only the providers above the host, not its owner’s', () => {
    render(
      <PortalProvider>
        <Where.Provider value="the owner's">
          <Portal>
            <Reader />
          </Portal>
        </Where.Provider>
      </PortalProvider>,
    );

    expect(screen.getByText('above the host')).toBeOnTheScreen();
  });
});
