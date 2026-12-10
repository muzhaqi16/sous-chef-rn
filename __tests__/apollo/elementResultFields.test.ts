import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  buildSchema,
  getNamedType,
  isInterfaceType,
  isListType,
  isNonNullType,
  isObjectType,
} from 'graphql';
import { ELEMENT_RESULT_FIELDS } from '#apollo/utils/mutationPayload';
import { SRC } from '#/test-utils/queueableOperations';

// A field the reader does not know leaves its batch's refused elements unread:
// their rows vanish with no one told and nothing kept to retry.
it('reads every payload field a batch answers its elements in', () => {
  const schema = buildSchema(
    fs.readFileSync(
      path.join(SRC, 'graphql', 'generated', 'schema.graphql'),
      'utf8',
    ),
  );
  const elementResult = schema.getType('BatchElementResult');
  if (!isInterfaceType(elementResult)) throw new Error('no BatchElementResult');

  const fields = new Set<string>();
  for (const type of Object.values(schema.getTypeMap())) {
    if (!isObjectType(type) || type.name.startsWith('__')) continue;
    for (const field of Object.values(type.getFields())) {
      const listed = isNonNullType(field.type) ? field.type.ofType : field.type;
      const element = getNamedType(field.type);
      if (
        isListType(listed) &&
        isObjectType(element) &&
        element.getInterfaces().includes(elementResult)
      ) {
        fields.add(field.name);
      }
    }
  }

  expect([...fields].sort()).toEqual([...ELEMENT_RESULT_FIELDS].sort());
});
