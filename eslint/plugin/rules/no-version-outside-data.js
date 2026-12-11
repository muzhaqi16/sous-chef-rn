const ts = require('typescript');

const message =
  'A component or hook never reads or passes `version`: a write takes ids and values and the data layer reads the lock when it sends; a write that must catch a change made while the person looked takes the `Seen` token its data module mints with `see(record)` from the read the person looks at.';

/** Whether a value of this type can be the lock: a number, or untyped. */
const holdsNumber = type =>
  type.isUnion()
    ? type.types.some(holdsNumber)
    : (type.flags &
        (ts.TypeFlags.NumberLike | ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !==
      0;

/** The name a computed key spells out: `'version'` or `` `version` ``. */
const staticName = node => {
  if (node.type === 'Literal') return node.value;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) {
    return node.quasis[0]?.value.cooked;
  }
  return undefined;
};

/** @type {import('eslint').Rule.RuleModule} */
module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'A component or hook never reads or passes the version lock; the data layer holds it.',
      url: 'docs/rules/no-version-outside-data.md',
    },
    schema: [
      {
        type: 'object',
        properties: {
          computed: { type: 'boolean' },
          lockTyped: { type: 'boolean' },
        },
        additionalProperties: false,
      },
    ],
    messages: { version: message },
  },
  create(context) {
    const { computed = false, lockTyped = false } = context.options[0] ?? {};
    const services = context.sourceCode.parserServices;
    const checker =
      lockTyped && services?.program ? services.program.getTypeChecker() : null;

    // With types, a `version` no number can be (an app's, a schema's) is not
    // the lock. Without them every `version` is.
    const isLock = typed => {
      if (!checker || !typed) return true;
      const tsNode = services.esTreeNodeToTSNodeMap.get(typed);
      if (!tsNode) return true;
      const type = ts.isTypeNode(tsNode)
        ? checker.getTypeFromTypeNode(tsNode)
        : checker.getTypeAtLocation(tsNode);
      return holdsNumber(type);
    };
    const report = (node, typed) => {
      if (isLock(typed)) context.report({ node, messageId: 'version' });
    };

    const listeners = {
      'MemberExpression[computed=false][property.name="version"]': node =>
        report(node, node),
      'Property[key.name="version"]': node => report(node, node.value),
      'TSPropertySignature[key.name="version"]': node =>
        report(node, node.typeAnnotation?.typeAnnotation),
    };
    if (!computed) return listeners;
    return {
      ...listeners,
      'MemberExpression[computed=true]': node => {
        if (staticName(node.property) === 'version') report(node, node);
      },
      'Property[computed=true]': node => {
        if (staticName(node.key) === 'version') report(node, node.value);
      },
    };
  },
};
