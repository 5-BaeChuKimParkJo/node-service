import { Prisma, type Auctions } from '../../../../prisma/generated';
import { sellerAuctionEditable } from '../../../domain/model/seller-auction-policy';

export async function findWaitingSellerDemo(
  tx: Prisma.TransactionClient,
  sellerUuid: string,
  templateUuid: string,
): Promise<string | null> {
  const rows = await tx.$queryRaw<Auctions[]>`SELECT a.* FROM "Auctions" a
  WHERE a."sellerUuid"=${sellerUuid}::uuid AND (a."demoTemplateUuid"=${templateUuid}::uuid OR a."auctionUuid"=${templateUuid}::uuid OR a."title" LIKE '[DEMO] %')
  AND a."status"='visible' AND a."deletedAt" IS NULL AND a."soldAt" IS NULL AND a."checkoutLockedAt" IS NULL
  AND a."startAt">clock_timestamp() AND a."endAt">clock_timestamp() AND a."currentBid"=0 AND a."currentBidderUuid" IS NULL
  AND NOT EXISTS(SELECT 1 FROM "AuctionBidders" b WHERE b."auctionId"=a."auctionId")
  AND NOT EXISTS(SELECT 1 FROM "AuctionPurchase" p WHERE p."auctionUuid"=a."auctionUuid")
  ORDER BY a."auctionId" ASC FOR UPDATE OF a`;
  const [clock] = await tx.$queryRaw<Array<{ now: Date }>>`SELECT clock_timestamp() AS now`;
  return (
    rows.find((row) => sellerAuctionEditable({ ...row, bidCount: 0, hasPurchase: false }, clock.now))?.auctionUuid ??
    null
  );
}
