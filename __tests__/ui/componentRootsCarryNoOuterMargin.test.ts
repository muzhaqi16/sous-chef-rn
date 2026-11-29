import * as ts from 'typescript';
import {
  lineOf,
  nodesOf,
  parseSource,
  productionSources,
  propertyName,
} from '#/test-utils/sourceAst';

/**
 * A component's root carries no outer vertical margin, kit or feature: the
 * parent that stacks it owns the space between blocks (`Screen` and `DetailTemplate` with
 * `layout.sectionGap`; `FormScreen`, `Sheet`, `DialogBody` and
 * `DynamicFormFields` with `layout.stackGap`). A margin on the root collides
 * with whatever sits beside it, which is how one screen came to read 25, 14,
 * 29 and 17 between four blocks.
 *
 * Two shapes are not spacing between blocks: a negative pull that extends a
 * touch target, and a list row's `layout.rowGap` (FlashList positions its
 * cells itself, so no container gap reaches a row).
 */

const VERTICAL_MARGINS = new Set([
  'margin',
  'marginTop',
  'marginBottom',
  'marginVertical',
]);

/** The value of a margin is spacing between blocks, not a pull or a row gap. */
const spacesBlocks = (value: ts.Expression): boolean => {
  const text = value.getText();
  return (
    !text.startsWith('-') &&
    !/^0$/.test(text) &&
    !text.includes('layout.rowGap')
  );
};

/** Each `StyleSheet.create` key and whether it puts a margin between blocks. */
function marginKeys(source: ts.SourceFile): Set<string> {
  const keys = new Set<string>();
  for (const node of nodesOf(source)) {
    if (
      !ts.isCallExpression(node) ||
      node.expression.getText() !== 'StyleSheet.create'
    ) {
      continue;
    }
    const [arg] = node.arguments;
    if (!arg) continue;
    const sheet = nodesOf(arg).find(ts.isObjectLiteralExpression);
    if (!sheet) continue;
    for (const property of sheet.properties) {
      if (!ts.isPropertyAssignment(property)) continue;
      const key = propertyName(property.name);
      if (!key) continue;
      const margins = nodesOf(property.initializer).filter(
        (inner): inner is ts.PropertyAssignment =>
          ts.isPropertyAssignment(inner) &&
          VERTICAL_MARGINS.has(propertyName(inner.name) ?? '') &&
          spacesBlocks(inner.initializer),
      );
      if (margins.length > 0) keys.add(key);
    }
  }
  return keys;
}

type FunctionLike =
  | ts.ArrowFunction
  | ts.FunctionExpression
  | ts.FunctionDeclaration;

const isFunctionLike = (node: ts.Node): node is FunctionLike =>
  ts.isArrowFunction(node) ||
  ts.isFunctionExpression(node) ||
  ts.isFunctionDeclaration(node);

const hasExport = (node: ts.Node): boolean =>
  ts.canHaveModifiers(node) &&
  (ts.getModifiers(node) ?? []).some(
    modifier => modifier.kind === ts.SyntaxKind.ExportKeyword,
  );

/** The exported components' functions: `export const X = …` or `export function X`. */
function exportedComponents(source: ts.SourceFile): FunctionLike[] {
  const out: FunctionLike[] = [];
  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) && hasExport(statement)) {
      out.push(statement);
    }
    if (ts.isVariableStatement(statement) && hasExport(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        const name = declaration.name.getText();
        if (!/^[A-Z]/.test(name) || !declaration.initializer) continue;
        // `memo(…)` and `forwardRef(…)` wrap the function they export.
        const fn = nodesOf(declaration.initializer).find(isFunctionLike);
        if (fn) out.push(fn);
      }
    }
  }
  return out;
}

/** The JSX a function returns from its own body, nested functions excluded. */
function returnedJsx(fn: FunctionLike): ts.Node[] {
  const out: ts.Node[] = [];
  const unwrap = (node: ts.Node): ts.Node =>
    ts.isParenthesizedExpression(node) ? unwrap(node.expression) : node;
  if (fn.body && !ts.isBlock(fn.body)) out.push(unwrap(fn.body));
  const visit = (node: ts.Node) => {
    if (node !== fn && isFunctionLike(node)) return;
    if (ts.isReturnStatement(node) && node.expression) {
      out.push(unwrap(node.expression));
    }
    ts.forEachChild(node, visit);
  };
  if (fn.body) ts.forEachChild(fn.body, visit);
  return out;
}

/** The root elements a returned expression renders: a fragment's children count. */
function rootsOf(node: ts.Node): ts.JsxOpeningLikeElement[] {
  if (ts.isConditionalExpression(node)) {
    return [...rootsOf(node.whenTrue), ...rootsOf(node.whenFalse)];
  }
  if (ts.isJsxSelfClosingElement(node)) return [node];
  if (ts.isJsxElement(node)) return [node.openingElement];
  if (ts.isJsxFragment(node)) {
    return node.children.flatMap(child =>
      ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child)
        ? rootsOf(child)
        : [],
    );
  }
  return [];
}

/** The `styles.x` / `variantStyles.x` keys an element's `style` reads. */
function styleKeysOf(element: ts.JsxOpeningLikeElement): string[] {
  const style = element.attributes.properties.find(
    (attr): attr is ts.JsxAttribute =>
      ts.isJsxAttribute(attr) && attr.name.getText() === 'style',
  );
  if (!style?.initializer) return [];
  return nodesOf(style.initializer).flatMap(node =>
    ts.isPropertyAccessExpression(node) &&
    /^(styles|variantStyles\d*)$/.test(node.expression.getText())
      ? [node.name.text]
      : [],
  );
}

describe('components carry no outer margin', () => {
  const sources = productionSources('src/**/*.tsx');

  it('finds the components', () => {
    expect(sources.length).toBeGreaterThan(300);
  });

  it('leaves the space around each root to the parent that stacks it', () => {
    const offenders = sources.flatMap(file => {
      const source = parseSource(file);
      const margined = marginKeys(source);
      if (margined.size === 0) return [];
      return exportedComponents(source).flatMap(fn =>
        returnedJsx(fn)
          .flatMap(rootsOf)
          .flatMap(root =>
            styleKeysOf(root)
              .filter(key => margined.has(key))
              .map(key => `${file}:${lineOf(root)} styles.${key}`),
          ),
      );
    });

    // Space between blocks belongs to the parent's `gap` (`layout.sectionGap`
    // or `layout.stackGap`); inside the component, pad or gap its own children.
    expect(offenders.sort()).toEqual([]);
  });
});
