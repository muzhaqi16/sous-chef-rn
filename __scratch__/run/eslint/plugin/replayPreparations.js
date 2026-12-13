const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const SRC = path.join(__dirname, '..', '..', 'src');
const REGISTRY = path.join(SRC, 'features', 'registry.data.ts');
const LIST = 'FEATURE_REPLAY_PREPARATIONS';
const DECLARE = 'defineRowWrite';

let documents;

const parse = file =>
  ts.createSourceFile(
    file,
    fs.readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    /* setParentNodes */ true,
    ts.ScriptKind.TS,
  );

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === '__tests__' ? [] : sourceFiles(full);
    }
    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts')
      ? [full]
      : [];
  });
}

/** `[XDocument, preparer]` pairs in the registry's list. */
function collectListed(source) {
  const visit = node => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === LIST
    ) {
      node.forEachChild(function collect(child) {
        if (ts.isArrayLiteralExpression(child)) {
          for (const pair of child.elements) {
            if (!ts.isArrayLiteralExpression(pair)) continue;
            const [document] = pair.elements;
            if (document && ts.isIdentifier(document)) {
              documents.add(document.text);
            }
          }
        }
        child.forEachChild(collect);
      });
    }
    node.forEachChild(visit);
  };
  visit(source);
}

/** `defineRowWrite(XDocument, { prepare, … })` declarations. */
function collectDeclared(source) {
  const visit = node => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === DECLARE
    ) {
      const [document, declaration] = node.arguments;
      const prepares =
        declaration &&
        ts.isObjectLiteralExpression(declaration) &&
        declaration.properties.some(
          property =>
            property.name &&
            ts.isIdentifier(property.name) &&
            property.name.text === 'prepare',
        );
      if (prepares && document && ts.isIdentifier(document)) {
        documents.add(document.text);
      }
    }
    node.forEachChild(visit);
  };
  visit(source);
}

/**
 * The generated document identifiers `REPLAY_PREPARATIONS` maps: those a row
 * write declares with a `prepare`, and those the feature list names. The queue
 * takes any of these offline whether or not the caller asked.
 */
function readReplayPreparationDocuments() {
  if (documents) return documents;
  documents = new Set();
  collectListed(parse(REGISTRY));
  for (const file of sourceFiles(SRC)) {
    const text = fs.readFileSync(file, 'utf8');
    if (text.includes(`${DECLARE}(`)) collectDeclared(parse(file));
  }

  // Fail closed: an empty set would make the rule pass on every call site.
  if (documents.size === 0) {
    throw new Error(`No documents found in ${LIST} or ${DECLARE} calls.`);
  }
  return documents;
}

module.exports = { readReplayPreparationDocuments };
