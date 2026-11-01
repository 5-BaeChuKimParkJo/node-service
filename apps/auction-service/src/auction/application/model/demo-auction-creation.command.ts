export type DemoAuctionCreationCommand = {
  templateUuid: string;
  mode: 'manual' | 'automatic' | 'seller-waiting';
  now: Date;
};
