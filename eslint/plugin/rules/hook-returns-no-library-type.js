const ts = require('typescript');

const LIBRARY = /[\\/]node_modules[\\/]/;
const APOLLO = /[\\/]node_modules[\\/]@apollo[\\/]client[\\/]/;

/** Property steps walked: the hook's result, then what a property holds. */
const DEPTH = 2;

const declaredIn = (symbol, pattern) =>
  symbol?.declarations?.some(d => pattern.test(d.getSourceFile().fileName)) ??
  false;

/** An Apollo type's name; an inline one (`__type`) is judged by what it holds. */
const apolloName = symbol =>
  symbol && !symbol.name.startsWith('__') && declaredIn(symbol, APOLLO)
    ? symbol.name
    : null;

/** @type {import('eslint').Rule.RuleModule} */
module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description: 'A feature hook hands a screen no library type.',
      url: 'docs/rules/hook-returns-no-library-type.md',
    },
    schema: [],
    messages: {
      libraryType:
        "`{{hook}}` hands back Apollo's `{{type}}`. A screen that destructures it is coupled to Apollo by TYPE while importing nothing, so the import boundary cannot see it. Return plain values and callbacks: a boolean or a message rather than an `ErrorLike`, a boolean rather than a `NetworkStatus`, a `RefreshOutcome` rather than what `refetch` resolves to, what `settleMutation` settled rather than a result object.",
    },
  },
  create(context) {
    const services = context.sourceCode.parserServices;
    if (!services?.program) return {};
    const checker = services.program.getTypeChecker();

    /**
     * The Apollo type this type is, or holds within `depth` property steps.
     * `seen` maps a type to the most steps it was walked with: met again with
     * more left, it is walked further.
     */
    const find = (type, at, depth, seen) => {
      if ((seen.get(type) ?? -1) >= depth) return null;
      seen.set(type, depth);
      const symbol = type.getSymbol();
      const named = apolloName(type.aliasSymbol) ?? apolloName(symbol);
      if (named) return named;

      const same = [...(type.aliasTypeArguments ?? [])];
      // A union keeps the alias it was written with here.
      if (type.origin) same.push(type.origin);
      if (type.isUnionOrIntersection()) same.push(...type.types);
      const held = [];
      if (type.flags & ts.TypeFlags.Object) {
        if (type.objectFlags & ts.ObjectFlags.Reference) {
          same.push(...checker.getTypeArguments(type));
        }
        for (const signature of type.getCallSignatures()) {
          same.push(
            checker.getReturnTypeOfSignature(signature),
            ...signature
              .getParameters()
              .map(p => checker.getTypeOfSymbolAtLocation(p, at)),
          );
        }
        const foreign =
          declaredIn(symbol, LIBRARY) && !declaredIn(symbol, APOLLO);
        if (depth > 0 && !foreign) {
          for (const property of checker.getPropertiesOfType(type)) {
            held.push(checker.getTypeOfSymbolAtLocation(property, at));
          }
        }
      }
      for (const inner of same) {
        const found = find(inner, at, depth, seen);
        if (found) return found;
      }
      for (const inner of held) {
        const found = find(inner, at, depth - 1, seen);
        if (found) return found;
      }
      return null;
    };

    const check = (node, name) => {
      if (!/^use[A-Z]/.test(name)) return;
      const tsNode = services.esTreeNodeToTSNodeMap.get(node);
      const identifier = tsNode?.name;
      if (!identifier) return;
      const symbol = checker.getSymbolAtLocation(identifier);
      if (!symbol) return;
      const [signature] = checker
        .getTypeOfSymbolAtLocation(symbol, tsNode)
        .getCallSignatures();
      if (!signature) return;

      const type = find(
        checker.getReturnTypeOfSignature(signature),
        tsNode,
        DEPTH,
        new Map(),
      );
      if (type) {
        context.report({
          node,
          messageId: 'libraryType',
          data: { hook: name, type },
        });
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
    };
  },
};
