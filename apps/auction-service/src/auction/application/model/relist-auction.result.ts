import type { CreateAuctionCommand } from './create-auction.command';
export interface RelistAuctionSource {
  command: CreateAuctionCommand;
  version: number;
  eligible: boolean;
  successorUuid: string | null;
}
export interface RelistAuctionResult {
  auctionUuid: string;
  status: 'created' | 'reused';
}
