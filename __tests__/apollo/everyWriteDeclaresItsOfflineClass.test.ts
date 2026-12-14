/**
 * Every mutation the app sends declares once what it does offline
 * (`docs/data-tiers-decision.md` § What works offline): a local write
 * (`defineRowWrite`), shown on the device's rows and queued, or an online one
 * (`defineOnlineWrite`), refused offline with what it needs. That a local write
 * is one the API lets a client queue is a type: `defineRowWrite` takes only an
 * answer of the generated `QueueableMutationField`s, and the generated
 * `OfflineClassOf` compiles only while the API classes every mutation.
 */
import { LOCAL_WRITES } from '#apollo/pendingWrites/localWriteRegistry';
import { onlineWriteNeed } from '#apollo/pendingWrites/onlineWriteRegistry';
import { isOwnKey } from '#domain/isOwnKey';
import { MUTATION_DOCUMENTS } from '#graphql/generated/mutationDocuments.generated';

interface Declarations {
  local: (operationName: string) => boolean;
  online: (operationName: string) => boolean;
}

/** What is wrong with each mutation's declaration: none, or both kinds. */
function misdeclared(
  operationNames: readonly string[],
  { local, online }: Declarations,
): string[] {
  return operationNames.flatMap(name => {
    const isLocal = local(name);
    const isOnline = online(name);
    if (isLocal && isOnline) return [`${name} is declared local and online`];
    if (!isLocal && !isOnline) return [`${name} declares no offline class`];
    return [];
  });
}

const THE_APP: Declarations = {
  local: name => isOwnKey(LOCAL_WRITES, name),
  online: name => onlineWriteNeed(name) !== undefined,
};

describe('every write declares its offline class', () => {
  it('declares each mutation once, as a local write or an online one', () => {
    expect(misdeclared(Object.keys(MUTATION_DOCUMENTS), THE_APP)).toEqual([]);
  });

  it.each([
    ['one declared nowhere', false, false, 'declares no offline class'],
    ['one declared both ways', true, true, 'is declared local and online'],
  ])('finds %s', (_, local, online, fault) => {
    expect(
      misdeclared(['AddThing'], { local: () => local, online: () => online }),
    ).toEqual([`AddThing ${fault}`]);
  });
});
