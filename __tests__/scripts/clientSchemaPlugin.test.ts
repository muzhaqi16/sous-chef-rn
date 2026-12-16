/**
 * The codegen plugin behind `schema.graphql`: codegen reads the live API when
 * it answers, else the published package, and the file is committed from
 * either, so both must print it the same.
 */
import {
  buildClientSchema,
  buildSchema,
  introspectionFromSchema,
  type GraphQLSchema,
} from 'graphql';

const { plugin } = require('../../scripts/lib/clientSchemaPlugin.js') as {
  plugin: (
    schema: GraphQLSchema,
    documents: [],
    config: { includeDirectives: boolean; includeIntrospectionTypes: boolean },
    info: { outputFile: string },
  ) => Promise<string> | string;
};

const CONFIG = { includeDirectives: true, includeIntrospectionTypes: false };

const PUBLISHED = `
  directive @cached on FIELD
  input UnitRefInput @oneOf { id: ID symbol: String }
  type Query { unit(by: UnitRefInput!): String old: String @deprecated(reason: "gone") }
`;

/** The schema as the live API serves it: the published one plus its own directives. */
const served = buildSchema(`
  directive @auth on FIELD_DEFINITION
  directive @requireFeature(feature: String!) repeatable on FIELD_DEFINITION | OBJECT
  ${PUBLISHED}
`);

const print = (schema: GraphQLSchema) =>
  plugin(schema, [], CONFIG, { outputFile: 'schema.graphql' });

it('prints the live API’s schema as the published one', async () => {
  const live = buildClientSchema(
    introspectionFromSchema(served, { oneOf: true }),
  );

  expect(await print(live)).toBe(await print(buildSchema(PUBLISHED)));
});

it('keeps the directives a document can use, and @oneOf', async () => {
  const printed = await print(served);

  expect(printed).toContain('directive @cached on FIELD');
  expect(printed).toContain('input UnitRefInput @oneOf');
  expect(printed).toContain('@deprecated(reason: "gone")');
  expect(printed).not.toContain('@auth');
  expect(printed).not.toContain('@requireFeature');
});
