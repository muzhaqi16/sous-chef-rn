import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
} from '#/test-utils/builders/pantry';
import { seedDevice } from '#/test-utils/builders/seed';
import { heldBatch, heldStack } from '#/test-utils/fixtures/pantryFixtures';
import { heldReplica } from '#replica/heldReplica';

describe('pantry builders', () => {
  it('land what a test states on the device, the rest as the server has it', () => {
    seedDevice(
      aPantry({
        id: 'p1',
        items: [
          aPantryItem({
            id: 'i1',
            name: 'Rice',
            quantity: 2,
            batches: [
              aPantryItemBatch({ id: 'b1', quantity: 1, expiresOn: '2027-01-05' }),
            ],
          }),
        ],
      }),
    );

    expect(heldStack('i1')).toMatchObject({
      pantryId: 'p1',
      itemName: 'Rice',
      quantity: 2,
    });
    expect(heldBatch('b1')).toMatchObject({
      pantryItemId: 'i1',
      quantity: 1,
      expiresOn: '2027-01-05',
    });
  });

  it('leave nothing on the device for the next test', () => {
    expect(heldReplica()).toBeNull();
  });
});
