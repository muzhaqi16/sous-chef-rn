import * as ts from 'typescript';
import { jsxElementsOf, parseSource } from '#/test-utils/sourceAst';

/**
 * The toast rests at the top inset — the same band every screen header
 * occupies — so it always overlaps a header. What decides whether it is
 * READABLE there is native view order: iOS 26's liquid-glass material
 * composites above sibling RN views whatever their `zIndex`, so a toast
 * mounted inside the navigator's subtree renders behind any glass it overlaps.
 * Lint holds the rest: it mounts after the global backdrop (`toastBeforeBackdrop`)
 * and exposes no context (`toastHostContext`).
 */

/** Each element named `tag`, as whether it wraps children and where it starts. */
const mountsOf = (source: ts.SourceFile, tag: string) =>
  jsxElementsOf(source)
    .filter(element => element.tagName.getText() === tag)
    .map(element => ({
      wraps: ts.isJsxOpeningElement(element),
      at: element.getStart(),
    }));

const app = parseSource('App.tsx');

it('catches a provider that wraps the tree, props and all', () => {
  const planted = parseSource(
    'planted.tsx',
    `const App = () => (
      <ToastProvider position="top">
        <RootNavigator />
      </ToastProvider>
    );`,
  );

  expect(mountsOf(planted, 'ToastProvider')).toEqual([
    { wraps: true, at: expect.any(Number) },
  ]);
});

it('mounts the toast once, as a leaf, not as a wrapper around the navigator', () => {
  // Wrapping is what put it below every header.
  expect(mountsOf(app, 'ToastProvider').map(mount => mount.wraps)).toEqual([
    false,
  ]);
});
