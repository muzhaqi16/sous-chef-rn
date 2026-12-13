/**
 * The calls through which a test names a module: `jest.mock` and its kin, and
 * what a module mock may not stand in for outside the data layer.
 */

// The client, the transport layer, or an operation's document or hook.
const TRANSPORT =
  /^@apollo\/client(?:\/|$)|^src\/apollo(?:\/|$)|^src\/graphql(?:\/|$)|\.generated$/;

const JEST_MODULE_CALLS = new Set([
  'mock',
  'doMock',
  'unmock',
  'requireActual',
  'requireMock',
  'createMockFromModule',
]);

/** Whether `callee` is `jest.<name>` for one of `names`. */
const isJestModuleCall = (callee, names = JEST_MODULE_CALLS) =>
  callee.type === 'MemberExpression' &&
  callee.object.type === 'Identifier' &&
  callee.object.name === 'jest' &&
  callee.property.type === 'Identifier' &&
  names.has(callee.property.name);

module.exports = { TRANSPORT, isJestModuleCall };
