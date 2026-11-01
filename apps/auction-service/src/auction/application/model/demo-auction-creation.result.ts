import { CreateAuctionResult } from './create-auction.result';

export type DemoAuctionCreationResult =
  | { status: 'created'; auction: CreateAuctionResult }
  | { status: 'reused'; auctionUuid: string }
  | { status: 'skipped-active' | 'skipped-busy' | 'skipped-cooldown' };
