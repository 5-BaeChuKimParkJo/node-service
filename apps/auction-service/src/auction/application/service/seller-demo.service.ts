import { BadRequestException, ForbiddenException, ConflictException, HttpException, HttpStatus } from '@nestjs/common';
import { z } from 'zod';
import type { User } from '@app/common/types/user';
import { AuctionRepositoryPort } from '../port/out/auction-repository.port';
import { CreateAuctionUseCase } from '../port/in/create-auction.use-case';

export class SellerDemoService {
  constructor(
    private readonly repository: AuctionRepositoryPort,
    private readonly creator: CreateAuctionUseCase,
    private readonly sellerUuid: string,
    private readonly templateUuid: string,
  ) {}
  available(user: User): boolean {
    return (
      ['user', 'member'].includes(user.role) &&
      z.string().uuid().safeParse(this.sellerUuid).success &&
      z.string().uuid().safeParse(this.templateUuid).success &&
      user.memberUuid.toLowerCase() === this.sellerUuid.toLowerCase()
    );
  }
  async prepare(
    user: User,
    body: unknown,
    now = new Date(),
  ): Promise<{ auctionUuid: string; status: 'created' | 'reused' }> {
    if (!this.available(user)) throw new ForbiddenException('Seller demo preparation is unavailable');
    if (!z.object({}).strict().safeParse(body).success)
      throw new BadRequestException('No demo creation options are accepted');
    const source = (await this.repository.findAuction({ type: 'admin', auctionUuid: this.templateUuid })).getSnapshot();
    if (
      source.sellerUuid.toLowerCase() !== this.sellerUuid.toLowerCase() ||
      source.status !== 'visible' ||
      source.deletedAt ||
      !/^\[DEMO(?:-\d+)?\]\s/.test(source.title)
    )
      throw new ConflictException('Seller demo source is unavailable');
    const startAt = new Date(now);
    startAt.setUTCHours(startAt.getUTCHours() + 2, 0, 0, 0);
    const result = await this.creator.executeDemo(
      {
        title: '[DEMO] 판매자 수정·취소 체험',
        description: '판매자 화면 체험을 위한 데모 경매입니다. 실제 상품의 배송이나 거래는 제공하지 않습니다.',
        categoryId: source.categoryId,
        tagIds: [...source.tagIds],
        minimumBid: 1000n,
        startAt,
        endAt: new Date(startAt.getTime() + 86400000),
        isDirectDeal: false,
        directDealLocation: null,
        productCondition: source.productCondition,
        thumbnailKey: source.thumbnailKey,
        images: source.images.map(({ key, order }) => ({ key, order })),
      },
      user,
      { templateUuid: this.templateUuid, mode: 'seller-waiting', now },
    );
    if (result.status === 'created') return { status: 'created', auctionUuid: result.auction.auctionUuid };
    if (result.status === 'reused') return { status: 'reused', auctionUuid: result.auctionUuid };
    if (result.status === 'skipped-cooldown')
      throw new HttpException(
        { code: 'SELLER_DEMO_COOLDOWN', message: '새 데모는 1분 뒤 준비할 수 있습니다.' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    throw new ConflictException('Demo preparation is in progress; check your auctions before retrying');
  }
}
