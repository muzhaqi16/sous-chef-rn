import * as ts from 'typescript';
import {
  calleeName,
  findProperty,
  jsxElementsOf,
  lineOf,
  nodesOf,
  parseSource,
  productionSources,
} from '#/test-utils/sourceAst';

/**
 * A list under `ListWithControls` takes no lead-in: the controls hold the gap
 * to its rows, fixed, so the rows stop short of them while scrolling. A list
 * that also took `useScreenListInset`'s lead-in would sit twice that gap below
 * the controls at rest, as Saved recipes did when it was first moved over.
 */

const sources = productionSources('src/**/*.tsx');

const rendersControls = (source: ts.SourceFile): boolean =>
  jsxElementsOf(source).some(
    element => element.tagName.getText() === 'ListWithControls',
  );

/** Whether a `useScreenListInset(…)` call passes `belowControls: true`. */
const declaresBelowControls = (call: ts.CallExpression): boolean => {
  const [options] = call.arguments;
  return (
    !!options &&
    findProperty(options, 'belowControls')?.initializer.kind ===
      ts.SyntaxKind.TrueKeyword
  );
};

describe('a list under fixed controls', () => {
  const hosts = sources.filter(file => rendersControls(parseSource(file)));

  it('finds the screens with controls above a list', () => {
    expect(hosts.length).toBeGreaterThan(2);
  });

  it('takes no lead-in of its own', () => {
    const offenders = hosts.flatMap(file => {
      const source = parseSource(file);
      return nodesOf(source).flatMap(node =>
        ts.isCallExpression(node) &&
        calleeName(node) === 'useScreenListInset' &&
        !declaresBelowControls(node)
          ? [`${file}:${lineOf(node)}`]
          : [],
      );
    });

    // Pass `useScreenListInset({ belowControls: true })`.
    expect(offenders.sort()).toEqual([]);
  });
});
