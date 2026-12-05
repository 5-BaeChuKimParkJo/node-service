import { relistAuctionEligible } from './relist-auction-policy';
const now = new Date('2026-12-05T00:00:00Z');
const row = {
  status: 'visible',
  deletedAt: null,
  soldAt: null,
  checkoutLockedAt: null,
  startAt: new Date('2020-01-01Z'),
  endAt: now,
  currentBid: 0n,
  currentBidderUuid: null,
  bidCount: 0,
  hasPurchase: false,
};
describe('seller relisting eligibility', () => {
  it('allows an unsold zero-bid ended auction and a seller cancellation', () => {
    expect(relistAuctionEligible(row, now)).toBe(true);
    expect(relistAuctionEligible({ ...row, status: 'cancelled', endAt: new Date('2098-01-01Z') }, now)).toBe(true);
  });
  it.each([
    { status: 'hidden' },
    { endAt: new Date(now.getTime() + 1) },
    { deletedAt: now },
    { soldAt: now },
    { checkoutLockedAt: now },
    { bidCount: 1 },
    { currentBid: 1000n },
    { currentBidderUuid: 'a' },
    { hasPurchase: true },
  ])('rejects protected source %#', (patch) => {
    expect(relistAuctionEligible({ ...row, ...patch }, now)).toBe(false);
  });
});
