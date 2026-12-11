import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  buildSchema,
  getNamedType,
  isObjectType,
  isUnionType,
  Kind,
  type OperationDefinitionNode,
  type SelectionSetNode,
} from 'graphql';
import { LOCAL_WRITES } from '#apollo/pendingWrites/localWriteRegistry';
import { SRC, authoredMutations } from '#/test-utils/queueableOperations';

/**
 * A resend under a spent `Idempotency-Key` writes nothing and answers the row as
 * it stands with `converged: true`. Without `converged` the queue reads that
 * answer as this write's own and moves the writes behind it past a co-member's
 * change, so every local write whose answer can say it reads it.
 */

const schema = buildSchema(
  fs.readFileSync(
    path.join(SRC, 'graphql', 'generated', 'schema.graphql'),
    'utf8',
  ),
  { assumeValidSDL: true },
);

const operations = authoredMutations();

const operationNamed = (name: string): OperationDefinitionNode => {
  const operation = operations.get(name);
  if (!operation) throw new Error(`${name} is not an authored mutation`);
  return operation;
};

const rootFieldOf = (operation: OperationDefinitionNode) => {
  const [selection] = operation.selectionSet.selections;
  if (selection?.kind !== Kind.FIELD) {
    throw new Error('a mutation opens on its field');
  }
  return selection;
};

const answerCanConverge = (operation: OperationDefinitionNode): boolean => {
  const field = schema.getMutationType()?.getFields()[
    rootFieldOf(operation).name.value
  ];
  if (!field) throw new Error(`${operation.name?.value} has no root field`);
  const answer = getNamedType(field.type);
  const members = isUnionType(answer) ? answer.getTypes() : [answer];
  return members.some(
    member => isObjectType(member) && 'converged' in member.getFields(),
  );
};

const convergingNames = Object.keys(LOCAL_WRITES)
  .filter(name => answerCanConverge(operationNamed(name)))
  .sort();

const selectsConverged = (selectionSet: SelectionSetNode): boolean =>
  selectionSet.selections.some(selection => {
    if (selection.kind === Kind.FIELD) {
      return selection.name.value === 'converged';
    }
    return (
      selection.kind === Kind.INLINE_FRAGMENT &&
      selectsConverged(selection.selectionSet)
    );
  });

describe('a write whose answer can converge', () => {
  it('covers the updates the server dedupes on a key', () => {
    expect(convergingNames).toEqual(
      expect.arrayContaining([
        'ChangePantryItemItem',
        'ChangePantryItemUnit',
        'ToggleReviewHelpful',
        'UpdateBrandList',
        'UpdatePantryItem',
        'UpdateRecipeReview',
        'UpdateShoppingListItem',
      ]),
    );
  });

  it.each(convergingNames)('%s reads whether its answer converged', name => {
    const { selectionSet } = rootFieldOf(operationNamed(name));

    expect(selectionSet && selectsConverged(selectionSet)).toBe(true);
  });
});
