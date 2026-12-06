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

/** The named type a property declaration sits in: its interface or alias. */
const ownerOf = declaration => {
  let node = declaration.parent;
  while (
    node &&
    !(ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node))
  ) {
    node = node.parent;
  }
  return node?.name.text;
};

/**
 * A property declared in a generated file: the object holding it copies a
 * generated type's shape (`Pick`, `Omit`, a spread, `extends`).
 */
const copiedFrom = property => {
  const declaration = property.declarations?.find(d =>
    GENERATED.test(d.getSourceFile().fileName),
  );
  if (!declaration) return null;
  const owner = ownerOf(declaration);
  return {
    type: owner ? `a copy of \`${owner}\`` : 'a copy of a generated type',
    file: path.basename(declaration.getSourceFile().fileName),
  };
};

const OPTIONS = {
  type: 'object',
  properties: {
    exportForms: { type: 'boolean' },
    copiedShapes: { type: 'boolean' },
  },
  additionalProperties: false,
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
    schema: [OPTIONS],
    messages: {
      props:
        "`{{name}}` takes {{type}} from {{file}} in its props. A component takes the app's types from `domain/`; the data layer maps generated rows, fragments and enums to them, so a storage or transport change stops there.",
      takes:
        "`{{name}}` takes {{type}} from {{file}}. What a component's module, a hook or a data module exports takes the app's types from `domain/`, so its caller never holds a generated row, fragment or enum.",
      returns:
        "`{{name}}` hands back {{type}} from {{file}}. What a component's module, a hook or a data module exports returns the app's types from `domain/`, mapped inside the data layer, so a storage or transport change stops there.",
      type: "`{{name}}` is or holds {{type}} from {{file}}. A type a component's module, a hook or a data module exports is the app's, written in `domain/`, so its importer never holds a generated row, fragment or enum.",
    },
  },
  create(context) {
    const services = context.sourceCode.parserServices;
    if (!services?.program) return {};
    const checker = services.program.getTypeChecker();
    const { exportForms = false, copiedShapes = false } =
      context.options[0] ?? {};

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
        const library = declaredIn(type.getSymbol(), LIBRARY);
        // `Pick`, `Omit` and `Partial` are library mapped types whose
        // properties are the generated type's own.
        const mapped = (type.objectFlags & ts.ObjectFlags.Mapped) !== 0;
        if (!library || (copiedShapes && mapped)) {
          for (const property of checker.getPropertiesOfType(type)) {
            if (copiedShapes) {
              const copied = copiedFrom(property);
              if (copied) return copied;
            }
            next.push(checker.getTypeOfSymbolAtLocation(property, at));
          }
        }
        if (!library) {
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

    const reporter = (node, name, at) => (messageId, type) => {
      const found = find(type, at, DEPTH, new Set());
      if (!found) return false;
      context.report({ node, messageId, data: { name, ...found } });
      return true;
    };

    /** A component's props, else a function's return and then its parameters. */
    const checkSignature = (node, name, signature, at) => {
      const report = reporter(node, name, at);
      const typeOf = parameter =>
        checker.getTypeOfSymbolAtLocation(parameter, at);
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

    /** Each function an exported object holds, read as an export of its own. */
    const checkMembers = (node, name, type, at) => {
      if (!(type.flags & ts.TypeFlags.Object)) return;
      if (declaredIn(type.getSymbol(), LIBRARY)) return;
      for (const property of checker.getPropertiesOfType(type)) {
        const [signature] = checker
          .getTypeOfSymbolAtLocation(property, at)
          .getCallSignatures();
        if (signature) {
          checkSignature(node, `${name}.${property.name}`, signature, at);
        }
      }
    };

    /** A value export: its signature, else (with `exportForms`) its members. */
    const checkValue = (node, name, type, at) => {
      const [signature] = type.getCallSignatures();
      if (signature) checkSignature(node, name, signature, at);
      else if (exportForms) checkMembers(node, name, type, at);
    };

    const check = (node, name) => {
      const tsNode = services.esTreeNodeToTSNodeMap.get(node);
      const identifier = tsNode?.name;
      if (!identifier) return;
      const symbol = checker.getSymbolAtLocation(identifier);
      if (!symbol) return;
      const type = checker.getTypeOfSymbolAtLocation(symbol, tsNode);
      checkValue(node, name, type, tsNode);
    };

    /** An exported type alias or interface, or an export naming either. */
    const checkType = (node, name, symbol, at) => {
      reporter(node, name, at)('type', checker.getDeclaredTypeOfSymbol(symbol));
    };

    const checkSpecifier = node => {
      const tsNode = services.esTreeNodeToTSNodeMap.get(node);
      let symbol = checker.getExportSpecifierLocalTargetSymbol(tsNode);
      if (symbol && symbol.flags & ts.SymbolFlags.Alias) {
        symbol = checker.getAliasedSymbol(symbol);
      }
      if (!symbol) return;
      const name =
        node.exported.type === 'Identifier'
          ? node.exported.name
          : node.exported.value;
      if (symbol.flags & ts.SymbolFlags.Value) {
        checkValue(
          node,
          name,
          checker.getTypeOfSymbolAtLocation(symbol, tsNode),
          tsNode,
        );
      } else if (
        symbol.flags &
        (ts.SymbolFlags.TypeAlias | ts.SymbolFlags.Interface)
      ) {
        checkType(node, name, symbol, tsNode);
      }
    };

    // An anonymous default takes the file's name: `useStackRow.ts` is a hook,
    // `BatchRow.tsx` a component.
    const defaultName = node =>
      node.id?.name ??
      (node.type === 'Identifier' ? node.name : undefined) ??
      path.basename(context.filename).replace(/\..*$/, '');

    const checkDefault = node => {
      const tsNode = services.esTreeNodeToTSNodeMap.get(node);
      if (!tsNode) return;
      const symbol =
        node.type === 'Identifier' ? checker.getSymbolAtLocation(tsNode) : null;
      const type = symbol
        ? checker.getTypeOfSymbolAtLocation(symbol, tsNode)
        : checker.getTypeAtLocation(tsNode);
      checkValue(node, defaultName(node), type, tsNode);
    };

    const checkDeclaredType = node => {
      const tsNode = services.esTreeNodeToTSNodeMap.get(node);
      const symbol = tsNode && checker.getSymbolAtLocation(tsNode.name);
      if (symbol) checkType(node, node.id.name, symbol, tsNode);
    };

    const listeners = {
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
    if (!exportForms) return listeners;
    return {
      ...listeners,
      'ExportNamedDeclaration[source=null] > ExportSpecifier': checkSpecifier,
      'ExportDefaultDeclaration > FunctionDeclaration[id=null]': checkDefault,
      'ExportDefaultDeclaration > :matches(ArrowFunctionExpression, FunctionExpression, CallExpression, Identifier)':
        checkDefault,
      'ExportNamedDeclaration > :matches(TSTypeAliasDeclaration, TSInterfaceDeclaration)':
        checkDeclaredType,
    };
  },
};
