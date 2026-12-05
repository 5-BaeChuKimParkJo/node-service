import { Prisma } from '../../../../prisma/generated';
import { relistAuctionEligible } from '../../../domain/model/relist-auction-policy';
import type { RelistAuctionSource } from '../../../application/model/relist-auction.result';
export async function findRelistSource(
  tx: Prisma.TransactionClient,
  memberUuid: string,
  auctionUuid: string,
): Promise<RelistAuctionSource | null> {
  const row = await tx.auctions.findFirst({
    where: { auctionUuid, sellerUuid: memberUuid, deletedAt: null },
    include: {
      auctionImages: { where: { deletedAt: null }, orderBy: [{ order: 'asc' }, { auctionImageId: 'asc' }] },
      _count: { select: { auctionBidders: true } },
      purchase: { select: { purchaseUuid: true } },
      relistAsSource: { select: { auctionUuid: true } },
    },
  });
  if (!row) return null;
  const [clock] = await tx.$queryRaw<Array<{ now: Date }>>`SELECT clock_timestamp() AS now`;
  return {
    version: row.version,
    eligible: relistAuctionEligible(
      { ...row, bidCount: row._count.auctionBidders, hasPurchase: row.purchase !== null },
      clock.now,
    ),
    successorUuid: row.relistAsSource?.auctionUuid ?? null,
    command: {
      title: row.title,
      description: row.description,
      minimumBid: row.minimumBid,
      startAt: row.startAt,
      endAt: row.endAt,
      categoryId: row.categoryId,
      tagIds: row.tagIds,
      isDirectDeal: row.isDirectDeal,
      directDealLocation: row.directDealLocation,
      productCondition: row.productCondition,
      thumbnailKey: row.thumbnailKey,
      images: row.auctionImages.map((image) => ({ key: image.key, order: image.order })),
    },
  };
}
export function relistMetadata(command: RelistAuctionSource['command']) {
  return JSON.stringify({
    categoryId: command.categoryId ?? null,
    tagIds: command.tagIds,
    isDirectDeal: command.isDirectDeal,
    directDealLocation: command.directDealLocation ?? null,
    productCondition: command.productCondition,
    thumbnailKey: command.thumbnailKey,
    images: command.images,
  });
}
