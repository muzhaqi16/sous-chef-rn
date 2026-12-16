/**
 * graphql-codegen plugin: `schema.graphql` as schema-ast prints it, less each
 * directive no client document can use. Introspection lists every directive a
 * server defines but never where one is applied, so the API's `@auth` on
 * FIELD_DEFINITION reads as a bare definition from the live API, and the
 * published schema leaves it out: either source prints the same file.
 *
 * CommonJS: codegen loads a local plugin with `require`.
 */
const {
  DirectiveLocation,
  GraphQLSchema,
  isSpecifiedDirective,
} = require('graphql');
const { plugin: printSchemaAst } = require('@graphql-codegen/schema-ast');

const EXECUTABLE_LOCATIONS = new Set([
  DirectiveLocation.QUERY,
  DirectiveLocation.MUTATION,
  DirectiveLocation.SUBSCRIPTION,
  DirectiveLocation.FIELD,
  DirectiveLocation.FRAGMENT_DEFINITION,
  DirectiveLocation.FRAGMENT_SPREAD,
  DirectiveLocation.INLINE_FRAGMENT,
  DirectiveLocation.VARIABLE_DEFINITION,
]);

const isClientDirective = directive =>
  isSpecifiedDirective(directive) ||
  directive.locations.some(location => EXECUTABLE_LOCATIONS.has(location));

module.exports = {
  plugin(schema, documents, config, info) {
    return printSchemaAst(
      new GraphQLSchema({
        ...schema.toConfig(),
        directives: schema.getDirectives().filter(isClientDirective),
      }),
      documents,
      config,
      info,
    );
  },
};
