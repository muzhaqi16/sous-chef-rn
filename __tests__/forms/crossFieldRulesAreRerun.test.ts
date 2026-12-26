// Kept rule test (data loss): docs/rules/README.md § Kept rule tests.
import * as ts from 'typescript';
import {
  calleeName,
  nodesOf,
  parseSource,
  productionSources,
  propertyName,
} from '#/test-utils/sourceAst';

const endsWith = (expression: ts.Expression, name: string) =>
  new RegExp(`(^|\\.)${name}\\??$`).test(expression.getText());

/**
 * A cross-field rule is re-run by the form that resolves it.
 *
 * react-hook-form runs the whole schema on a change but writes back only
 * `errors[name]`, and `setValue(f, v, { shouldValidate: true })` triggers only
 * `f`. So a rule whose message lands on a DIFFERENT field than the one edited
 * needs an explicit `trigger([...])` — or, where a `Controller` owns the write,
 * a `deps` array, which react-hook-form turns into the same `trigger` call.
 *
 * Edit Pantry Item shipped without one and with the unit id it reads held in
 * `useState`, so "Please select a unit" could never clear.
 */

interface CrossFieldRule {
  /** The field the message lands on. */
  reporter: string;
  /** The sibling fields the rule reads. */
  reads: string[];
}

/** The schema object a declaration builds, through any call chain on it. */
const schemaObjectOf = (
  init: ts.Expression,
): ts.ObjectLiteralExpression | undefined => {
  for (const node of nodesOf(init)) {
    if (!ts.isCallExpression(node)) continue;
    const name = calleeName(node) ?? '';
    const [first] = node.arguments;
    if (
      (name === 'object' ||
        name.endsWith('.object') ||
        name.endsWith('.shape')) &&
      first &&
      ts.isObjectLiteralExpression(first)
    ) {
      return first;
    }
  }
  return undefined;
};

/** The siblings a field's rule reads: `context.parent.x`, `.when('x')`, `ref('x')`. */
const siblingsRead = (rule: ts.Node): string[] =>
  nodesOf(rule).flatMap(node => {
    if (
      ts.isPropertyAccessExpression(node) &&
      endsWith(node.expression, 'parent') &&
      /(^|\.)(context|this)\.parent$/.test(node.expression.getText())
    ) {
      return [node.name.text];
    }
    if (ts.isCallExpression(node)) {
      const name = calleeName(node) ?? '';
      const [first] = node.arguments;
      if (
        (name.endsWith('.when') || name === 'ref') &&
        first &&
        ts.isStringLiteral(first)
      ) {
        return [first.text];
      }
    }
    return [];
  });

/** Cross-field rules per exported schema in one module. */
function crossFieldRules(
  file: string,
  text?: string,
): Map<string, CrossFieldRule[]> {
  const bySchema = new Map<string, CrossFieldRule[]>();
  for (const statement of parseSource(file, text).statements) {
    if (
      !ts.isVariableStatement(statement) ||
      !statement.modifiers?.some(
        modifier => modifier.kind === ts.SyntaxKind.ExportKeyword,
      )
    ) {
      continue;
    }
    for (const declaration of statement.declarationList.declarations) {
      const schema =
        declaration.initializer && schemaObjectOf(declaration.initializer);
      if (!schema) continue;
      const rules = schema.properties.flatMap(property => {
        const reporter = ts.isPropertyAssignment(property)
          ? propertyName(property.name)
          : undefined;
        if (!reporter || !ts.isPropertyAssignment(property)) return [];
        // A `$name` is yup context the form passes, not a field it holds.
        const reads = [...new Set(siblingsRead(property.initializer))].filter(
          field => field !== reporter && !field.startsWith('$'),
        );
        return reads.length > 0 ? [{ reporter, reads }] : [];
      });
      if (rules.length > 0) bySchema.set(declaration.name.getText(), rules);
    }
  }
  return bySchema;
}

/**
 * The ONE form file that resolves each schema carrying a cross-field rule.
 * Per file, not per feature: a sibling form rendering the same field name used
 * to vouch for one that did not.
 */
const FORM_OWNERS: Record<string, string> = {
  editItemSchema: 'src/features/pantry/components/form/PantryItemForm.tsx',
  addPantryItemSchema:
    'src/features/pantry/components/modals/AddToPantrySheet/AddDetailsSheet.tsx',
  shoppingItemSchema:
    'src/features/shoppingList/hooks/useShoppingListItemForm.ts',
  moveToPantrySchema:
    'src/features/shoppingList/components/moveToPantry/useMoveToPantryForm.ts',
  resetPasswordSchema: 'src/features/auth/screens/ResetPasswordScreen.tsx',
  changePasswordSchema: 'src/features/profile/screens/ChangePasswordScreen.tsx',
  templateItemSchema:
    'src/features/mealPlan/screens/MealTemplateBuilderScreen.tsx',
  // Resolved by SearchResults; its fields are written and re-run here.
  scanAmountSchema: 'src/features/barcode/components/ScanAmountSection.tsx',
  receiptLineSchema: 'src/features/receipts/components/ReceiptLineSheet.tsx',
  restockSchema:
    'src/features/pantry/components/modals/RestockPantryItemModal.tsx',
  generateShoppingListSchema:
    'src/features/mealPlan/components/GenerateShoppingListSheet.tsx',
  correctWeightSchema:
    'src/features/pantry/components/modals/CorrectPackageSizeModal.tsx',
  packageSizeSchema: 'src/features/recipes/components/PackageSizeSheet.tsx',
  reportContentSchema: 'src/features/profile/ui/ReportContentSheet.tsx',
};

describe('cross-field rules are re-run by their form', () => {
  const schemas = new Map<string, CrossFieldRule[]>();
  beforeAll(() => {
    for (const file of productionSources()) {
      for (const [name, rules] of crossFieldRules(file)) {
        schemas.set(name, rules);
      }
    }
  });

  it('reads a rule however its schema is built', () => {
    const planted = `export const unitSchema = yup
      .object({
        quantity: string().when('unitId', ([unitId], rule) => rule),
        unitId: string(),
      })
      .test('one', 'msg', () => true);`;

    expect([...crossFieldRules('planted.ts', planted)]).toEqual([
      ['unitSchema', [{ reporter: 'quantity', reads: ['unitId'] }]],
    ]);
  });

  // Derived from the tree, so a new cross-field schema cannot ship unowned.
  it('every schema with a cross-field rule names its form', () => {
    expect(schemas.size).toBeGreaterThan(0);
    const unowned = [...schemas.keys()].filter(name => !FORM_OWNERS[name]);
    expect(unowned).toEqual([]);
  });

  it.each(Object.entries(FORM_OWNERS))('%s', (schema, owner) => {
    const rules = schemas.get(schema);
    expect(rules).toBeDefined();
    const form = nodesOf(parseSource(owner));
    const strings = new Set(
      form.filter(ts.isStringLiteral).map(literal => literal.text),
    );

    for (const { reporter, reads } of rules ?? []) {
      for (const field of reads) {
        // 1. Nothing shadows a schema field. The pantry bug: the unit id the
        //    rule reads lived in `useState`, so it never reached the resolver.
        const shadowed = form.some(
          node =>
            ts.isVariableDeclaration(node) &&
            ts.isArrayBindingPattern(node.name) &&
            !!node.initializer &&
            ts.isCallExpression(node.initializer) &&
            /(^|\.)useState$/.test(calleeName(node.initializer) ?? '') &&
            node.name.elements[0]?.getText() === field,
        );
        expect(
          `${owner}: ${shadowed ? `${field} is held in useState` : 'ok'}`,
        ).toBe(`${owner}: ok`);

        // 2. The form names the field, so it can be written at all.
        const named = strings.has(field);
        expect(`${owner}: ${named ? 'ok' : `${field} is never named`}`).toBe(
          `${owner}: ok`,
        );
      }

      // 3. Something re-runs the field the message lands on.
      const names = (node: ts.Node) =>
        nodesOf(node).some(
          inner => ts.isStringLiteral(inner) && inner.text === reporter,
        );
      const triggered = form.some(
        node =>
          (ts.isCallExpression(node) &&
            /(^|\.)trigger$/.test(calleeName(node) ?? '') &&
            node.arguments.some(names)) ||
          (ts.isPropertyAssignment(node) &&
            propertyName(node.name) === 'deps' &&
            names(node.initializer)),
      );
      expect(
        `${owner}: ${triggered ? 'ok' : `nothing re-runs ${reporter}`}`,
      ).toBe(`${owner}: ok`);
    }
  });
});
