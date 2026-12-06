const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const SCHEMA_TYPES = path.join(
  __dirname,
  '..',
  '..',
  'src',
  'graphql',
  'generated',
  'schemaTypes.ts',
);

let enums;

/**
 * The generated enums, `name → [{ member, value }]`, parsed once per process
 * from `schemaTypes.ts`.
 */
function readCodegenEnums() {
  if (enums) return enums;
  enums = new Map();
  const source = ts.createSourceFile(
    SCHEMA_TYPES,
    fs.readFileSync(SCHEMA_TYPES, 'utf8'),
    ts.ScriptTarget.Latest,
    /* setParentNodes */ false,
    ts.ScriptKind.TS,
  );

  // Codegen emits each enum as `export const E = { Member: 'VALUE' } as const`
  // beside `export type E = …` (`enumsAsConst`).
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      const init = declaration.initializer;
      if (
        !ts.isIdentifier(declaration.name) ||
        !init ||
        !ts.isAsExpression(init) ||
        !ts.isObjectLiteralExpression(init.expression)
      ) {
        continue;
      }
      enums.set(
        declaration.name.text,
        init.expression.properties.flatMap(property =>
          ts.isPropertyAssignment(property) &&
          ts.isIdentifier(property.name) &&
          ts.isStringLiteral(property.initializer)
            ? [{ member: property.name.text, value: property.initializer.text }]
            : [],
        ),
      );
    }
  }

  // Fail closed: an empty map would make every consuming rule pass silently.
  if (enums.size === 0) {
    throw new Error(
      `No enums found in ${SCHEMA_TYPES}; run \`npm run codegen\`.`,
    );
  }
  return enums;
}

module.exports = { readCodegenEnums };
