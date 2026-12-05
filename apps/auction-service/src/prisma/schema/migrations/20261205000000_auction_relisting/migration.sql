CREATE TABLE "AuctionRelist" (
  "sourceAuctionUuid" UUID NOT NULL,
  "auctionUuid" UUID NOT NULL,
  "sellerUuid" UUID NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuctionRelist_pkey" PRIMARY KEY ("sourceAuctionUuid"),
  CONSTRAINT "AuctionRelist_distinct" CHECK ("sourceAuctionUuid" <> "auctionUuid")
);
CREATE UNIQUE INDEX "AuctionRelist_auctionUuid_key" ON "AuctionRelist"("auctionUuid");
ALTER TABLE "AuctionRelist" ADD CONSTRAINT "AuctionRelist_sourceAuctionUuid_fkey"
  FOREIGN KEY ("sourceAuctionUuid") REFERENCES "Auctions"("auctionUuid") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AuctionRelist" ADD CONSTRAINT "AuctionRelist_auctionUuid_fkey"
  FOREIGN KEY ("auctionUuid") REFERENCES "Auctions"("auctionUuid") ON DELETE RESTRICT ON UPDATE CASCADE;
