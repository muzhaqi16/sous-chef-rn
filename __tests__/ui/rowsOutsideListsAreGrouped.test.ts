import { readFileSync } from 'fs';
import * as ts from 'typescript';
import {
  lineOf,
  nodesOf,
  parseSource,
  productionSources,
} from '#/test-utils/sourceAst';

/**
 * Rows stacked outside a virtualized list sit in a `RowGroup`. A row card
 * carries its list's `layout.rowGap` below itself, because FlashList positions
 * cells and no container gap reaches them; in a plain stack that gap would add
 * to the stack's own after the last row (Today's sections read 8pt looser than
 * the rest), and a `gap` around the rows would double it between them.
 */

const sources = productionSources('src/**/*.tsx').filter(
  file => !file.includes('/__perf__/'),
);

/** Exported component names declared in a file. */
const exportsOf = (text: string): string[] =>
  [...text.matchAll(/export (?:const|function) ([A-Z]\w*)/g)].flatMap(
    ([, name]) => (name ? [name] : []),
  );

/** Whether `node` sits inside a `.map(…)` call. */
const insideMap = (node: ts.Node): boolean => {
  for (let up = node.parent; up !== undefined; up = up.parent) {
    if (
      ts.isCallExpression(up) &&
      ts.isPropertyAccessExpression(up.expression) &&
      up.expression.name.text === 'map'
    ) {
      return true;
    }
  }
  return false;
};

/**
 * The row components: `RowCard`, and what renders one as itself (not a list of
 * them: a section that maps its rows is a stack, not a row), by import. Two
 * steps reach every card the app stacks (`ItemCard` over `BaseItemCard`).
 */
function rowComponents(): Set<string> {
  const rows = new Set(['RowCard']);
  for (let step = 0; step < 2; step += 1) {
    for (const file of sources) {
      if (/\/screens\//.test(file)) continue;
      const rendersOneRow = nodesOf(parseSource(file)).some(
        node =>
          (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
          rows.has(node.tagName.getText()) &&
          !insideMap(node),
      );
      if (rendersOneRow) {
        for (const name of exportsOf(readFileSync(file, 'utf8'))) {
          rows.add(name);
        }
      }
    }
  }
  return rows;
}

/** A list prop whose content a virtualized list positions itself. */
const LIST_CONTENT =
  /^(renderItem|ListHeaderComponent|ListFooterComponent|ListEmptyComponent)$/;

describe('rows outside a list are grouped', () => {
  const rows = rowComponents();

  it('finds the row components', () => {
    expect(rows.has('ItemCard')).toBe(true);
    expect(rows.size).toBeGreaterThan(5);
  });

  it('wraps every stack of rows outside a virtualized list in RowGroup', () => {
    const offenders = sources.flatMap(file => {
      const source = parseSource(file);
      return nodesOf(source).flatMap(node => {
        if (
          !ts.isCallExpression(node) ||
          !ts.isPropertyAccessExpression(node.expression) ||
          node.expression.name.text !== 'map'
        ) {
          return [];
        }
        const rendered = [...rows].find(name =>
          new RegExp(`<${name}\\b`).test(node.getText()),
        );
        if (!rendered) return [];
        for (let up = node.parent; up !== undefined; up = up.parent) {
          if (ts.isJsxAttribute(up) && LIST_CONTENT.test(up.name.getText())) {
            return [];
          }
          if (
            ts.isJsxElement(up) &&
            up.openingElement.tagName.getText() === 'RowGroup'
          ) {
            return [];
          }
        }
        return [`${file}:${lineOf(node)} <${rendered}>`];
      });
    });

    // Wrap the rows in `RowGroup` (`#components/atoms/RowGroup`); never give
    // their container a `gap`, which would land between the rows.
    expect(offenders.sort()).toEqual([]);
  });
});
