import type { SellerAuctionState } from './seller-auction-policy';
export function relistAuctionEligible(row: SellerAuctionState, now: Date): boolean {
  return (
    !row.deletedAt &&
    !row.soldAt &&
    !row.checkoutLockedAt &&
    !row.hasPurchase &&
    row.bidCount === 0 &&
    row.currentBid === 0n &&
    row.currentBidderUuid === null &&
    (row.status === 'cancelled' || (row.status === 'visible' && row.endAt <= now))
  );
}
