const path = require('node:path');
const ts = require('typescript');

const GENERATED = /\.generated\.ts$|[\\/]src[\\/]graphql[\\/]generated[\\/]/;
const LIBRARY = /[\\/]node_modules[\\/]/;
const DEPTH = 3;

const declaredIn = (symbol, pattern) =>
  symbol?.declarations?.some(d => pattern.test(d.getSourceFile().fileName)) ??
  false;

/** The first generated declaration a symbol names: `{ type, file }`. */
const generatedName = symbol => {
  const declaration = symbol?.declarations?.find(d =>
    GENERATED.test(d.getSourceFile().fileName),
  );
  if (!declaration) return null;
  return {
    // An inline object type in a generated document has no name of its own.
    type: symbol.name.startsWith('__')
      ? 'an object type'
      : `\`${symbol.name}\``,
    file: path.basename(declaration.getSourceFile().fileName),
  };
};

/** @type {import('eslint').Rule.RuleModule} */
module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        "A component's props and what a component's module, a hook or a data module exports carry no generated type.",
      url: 'docs/rules/exposes-no-generated-type.md',
    },
    schema: [],
    messages: {
      props:
        "`{{name}}` takes {{type}} from {{file}} in its props. A component takes the app's types from `domain/`; the data layer maps generated rows, fragments and enums to them, so a storage or transport change stops there.",
      takes:
        "`{{name}}` takes {{type}} from {{file}}. What a component's module, a hook or a data module exports takes the app's types from `domain/`, so its caller never holds a generated row, fragment or enum.",
      returns:
        "`{{name}}` hands back {{type}} from {{file}}. What a component's module, a hook or a data module exports returns the app's types from `domain/`, mapped inside the data layer, so a storage or transport change stops there.",
    },
  },
  create(context) {
    const services = context.sourceCode.parserServices;
    if (!services?.program) return {};
    const checker = services.program.getTypeChecker();

    /** A generated type this type is, or holds within DEPTH steps. */
    const find = (type, at, depth, seen) => {
      if (seen.has(type)) return null;
      seen.add(type);
      const named =
        generatedName(type.aliasSymbol) ?? generatedName(type.getSymbol());
      if (named) return named;

      const next = [...(type.aliasTypeArguments ?? [])];
      // A union keeps the alias it was written with (`UnitType | null`) here.
      if (type.origin) next.push(type.origin);
      if (type.isUnionOrIntersection()) next.push(...type.types);
      if (depth > 0 && type.flags & ts.TypeFlags.Object) {
        if (type.objectFlags & ts.ObjectFlags.Reference) {
          next.push(...checker.getTypeArguments(type));
        }
        if (!declaredIn(type.getSymbol(), LIBRARY)) {
          for (const property of checker.getPropertiesOfType(type)) {
            next.push(checker.getTypeOfSymbolAtLocation(property, at));
          }
          for (const signature of type.getCallSignatures()) {
            next.push(checker.getReturnTypeOfSignature(signature));
            for (const parameter of signature.getParameters()) {
              next.push(checker.getTypeOfSymbolAtLocation(parameter, at));
            }
          }
        }
      }
      for (const inner of next) {
        const found = find(inner, at, depth - 1, seen);
        if (found) return found;
      }
      return null;
    };

    const check = (node, name) => {
      const tsNode = services.esTreeNodeToTSNodeMap.get(node);
      const identifier = tsNode?.name;
      if (!identifier) return;
      const symbol = checker.getSymbolAtLocation(identifier);
      if (!symbol) return;
      const [signature] = checker
        .getTypeOfSymbolAtLocation(symbol, tsNode)
        .getCallSignatures();
      if (!signature) return;

      const typeOf = parameter =>
        checker.getTypeOfSymbolAtLocation(parameter, tsNode);
      const report = (messageId, type) => {
        const found = find(type, tsNode, DEPTH, new Set());
        if (!found) return false;
        context.report({ node, messageId, data: { name, ...found } });
        return true;
      };

      const parameters = signature.getParameters();
      if (/^[A-Z]/.test(name)) {
        const [props] = parameters;
        if (props) report('props', typeOf(props));
        return;
      }
      if (report('returns', checker.getReturnTypeOfSignature(signature))) {
        return;
      }
      for (const parameter of parameters) {
        if (report('takes', typeOf(parameter))) return;
      }
    };

    return {
      'ExportNamedDeclaration > FunctionDeclaration'(node) {
        if (node.id) check(node, node.id.name);
      },
      'ExportNamedDeclaration > VariableDeclaration > VariableDeclarator'(
        node,
      ) {
        if (node.id.type === 'Identifier') check(node, node.id.name);
      },
      'ExportDefaultDeclaration > FunctionDeclaration'(node) {
        if (node.id) check(node, node.id.name);
      },
    };
  },
};
