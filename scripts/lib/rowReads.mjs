/**
 * The fragments production code reads out of the local replica's rows, by the
 * name each call states. A row is read whole by its fragment or not at all, so
 * what these select is what the replica's tables must hold.
 */
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { filesUnder } from './tooling.mjs';

// Each hook, and which of its arguments holds the options: a table comes first.
const ROW_READS = new Map([
  ['useRowFragment', 1],
  ['readRowFragment', 1],
  ['useRowFragmentList', 1],
  ['useLineFragment', 0],
  ['useListFragment', 0],
  ['useStackFragment', 0],
  ['useBatchFragment', 0],
]);

const fragmentNameOf = options => {
  if (!options || !ts.isObjectLiteralExpression(options)) return undefined;
  for (const property of options.properties) {
    if (
      ts.isPropertyAssignment(property) &&
      ts.isIdentifier(property.name) &&
      property.name.text === 'fragmentName' &&
      ts.isStringLiteral(property.initializer)
    ) {
      return property.initializer.text;
    }
  }
  return undefined;
};

/** Each fragment a source file reads from rows; a forwarded name is skipped. */
export function rowReadsIn(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const names = [];
  const visit = node => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const at = ROW_READS.get(node.expression.text);
      const name =
        at === undefined ? undefined : fragmentNameOf(node.arguments[at]);
      if (name) names.push(name);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return names;
}

/** Every fragment read from rows under `roots`, tests and generated code aside. */
export function rowReadFragments(roots) {
  const names = new Set();
  for (const root of roots) {
    const files = filesUnder('**/*.{ts,tsx}', {
      cwd: root,
      exclude: [/(^|\/)(generated|__tests__|__mocks__)(\/|$)/, /\.test\.tsx?$/],
    });
    for (const file of files) {
      for (const name of rowReadsIn(file, readFileSync(file, 'utf8'))) {
        names.add(name);
      }
    }
  }
  return [...names].sort();
}
