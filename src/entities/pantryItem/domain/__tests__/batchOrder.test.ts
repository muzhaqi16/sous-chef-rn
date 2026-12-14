import { activeInUseOrder, byUseOrder } from '../batchOrder';

const batch = (
  batchNumber: number,
  expiresOn: string | null,
  status: 'ACTIVE' | 'DEPLETED' | 'WASTED' = 'ACTIVE',
) => ({ batchNumber, expiresOn, status });

describe('the order batches are used in', () => {
  it('uses the batch that expires first, whatever its number', () => {
    const later = batch(1, '2030-02-01');
    const sooner = batch(2, '2030-01-01');

    expect([later, sooner].sort(byUseOrder)).toEqual([sooner, later]);
  });

  it('puts the ones used up or thrown out after, oldest first', () => {
    const wasted = batch(1, '2029-01-01', 'WASTED');
    const used = batch(2, null, 'DEPLETED');
    const active = batch(3, '2031-01-01');

    expect([used, wasted, active].sort(byUseOrder)).toEqual([
      active,
      wasted,
      used,
    ]);
  });

  it('lists only the batches still in use', () => {
    const active = batch(2, null);

    expect(activeInUseOrder([batch(1, null, 'DEPLETED'), active])).toEqual([
      active,
    ]);
  });
});
