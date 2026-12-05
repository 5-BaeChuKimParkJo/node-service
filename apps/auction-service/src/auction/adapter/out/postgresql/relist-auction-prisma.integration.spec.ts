import { randomUUID } from 'node:crypto';
import { PrismaClient, type Prisma } from '../../../../prisma/generated';
import type { PrismaService } from '../../../../prisma/prisma.service';
import type { AuctionPrismaAdapter } from './auction-prisma.adapter';
import type { S3Service } from '@app/common/s3/s3.service';
import type { TaxonomyUseCase } from '../../../../taxonomy/application/port/in/taxonomy.use-case';
import NewAuction from '../../../domain/model/new-auction';
import { requireTestDatabaseUrl } from '../../../../../../../scripts/test-database.mjs';
const url = process.env.TEST_DATABASE_URL ? requireTestDatabaseUrl(process.env.TEST_DATABASE_URL) : undefined;
describe.skipIf(!url)('seller relisting on isolated PostgreSQL', () => {
  let db: PrismaClient, rival: PrismaClient, adapter: AuctionPrismaAdapter, other: AuctionPrismaAdapter;
  let owner: string, source: string, key: string;
  let Adapter: typeof import('./auction-prisma.adapter').AuctionPrismaAdapter;
  const media = { toFullUrl: (value: string) => '/fixture/' + value } as S3Service;
  const taxonomy = { resolveNames: async () => ({ categoryName: null, tagNames: [] }) } as unknown as TaxonomyUseCase;
  beforeAll(async () => {
    ({ AuctionPrismaAdapter: Adapter } = await import('./auction-prisma.adapter'));
    db = new PrismaClient({ datasources: { db: { url } } });
    rival = new PrismaClient({ datasources: { db: { url } } });
    await db.$connect();
    await rival.$connect();
    adapter = new Adapter(db as PrismaService, media, taxonomy);
    other = new Adapter(rival as PrismaService, media, taxonomy);
  });
  beforeEach(async () => {
    owner = randomUUID();
    source = randomUUID();
    key = owner + '_fixture.webp';
    await db.auctions.create({
      data: {
        auctionUuid: source,
        sellerUuid: owner,
        title: 'Original unsold auction',
        description: 'Original description',
        minimumBid: 1000n,
        currentBid: 0n,
        startAt: new Date('2020-01-01Z'),
        endAt: new Date('2020-01-02Z'),
        status: 'visible',
        isDirectDeal: false,
        productCondition: 'used',
        thumbnailKey: key,
        auctionImages: { create: { key, order: 0 } },
      },
    });
  });
  afterEach(async () => {
    if (!owner) return;
    const rows = await db.auctions.findMany({
      where: { sellerUuid: owner },
      select: { auctionUuid: true, auctionId: true },
    });
    const ids = rows.map((x) => x.auctionUuid),
      keys = rows.map((x) => x.auctionId);
    await db.auctionRelist.deleteMany({ where: { sellerUuid: owner } });
    await db.auctionPurchase.deleteMany({ where: { auctionUuid: { in: ids } } });
    await db.auctionSellerAction.deleteMany({ where: { auctionUuid: { in: ids } } });
    await db.outbox.deleteMany({ where: { aggregateId: { in: ids } } });
    await db.auctionBidders.deleteMany({ where: { auctionId: { in: keys } } });
    await db.auctionImages.deleteMany({ where: { auctionId: { in: keys } } });
    await db.auctions.deleteMany({ where: { auctionUuid: { in: ids } } });
  });
  afterAll(async () => {
    await db?.$disconnect();
    await rival?.$disconnect();
  });
  function fresh(patch: Partial<ConstructorParameters<typeof NewAuction>[0]> = {}) {
    return new NewAuction(
      {
        title: 'Relisted item title',
        description: 'Confirmed new description',
        categoryId: null,
        tagIds: [],
        minimumBid: 2000n,
        startAt: new Date('2098-01-01T00:00:00Z'),
        endAt: new Date('2098-01-02T00:00:00Z'),
        isDirectDeal: false,
        directDealLocation: null,
        productCondition: 'used',
        thumbnailKey: key,
        images: [{ key, order: 0 }],
        ...patch,
      },
      { memberUuid: owner, role: 'member' },
    );
  }
  it('serializes two clients into one new UUID, one immutable link and one event', async () => {
    const before = await db.auctions.findUniqueOrThrow({ where: { auctionUuid: source } });
    const results = await Promise.all([
      adapter.createRelistAuction(owner, source, 0, fresh()),
      other.createRelistAuction(owner, source, 0, fresh({ title: 'Competing edited title' })),
    ]);
    expect(results.map((x) => x.status).sort()).toEqual(['created', 'reused']);
    expect(results[0].auctionUuid).toBe(results[1].auctionUuid);
    expect(results[0].auctionUuid).not.toBe(source);
    const row = await db.auctions.findUniqueOrThrow({ where: { auctionUuid: results[0].auctionUuid } });
    expect(row).toMatchObject({
      currentBid: 0n,
      currentBidderUuid: null,
      soldAt: null,
      checkoutLockedAt: null,
      viewCount: 0n,
      version: 0,
      sellerUuid: owner,
      minimumBid: 2000n,
      demoTemplateUuid: null,
    });
    expect(await db.auctionImages.count({ where: { auctionId: row.auctionId, key } })).toBe(1);
    expect(await db.outbox.count({ where: { aggregateId: row.auctionUuid, eventType: 'AuctionCreated' } })).toBe(1);
    expect(await db.auctionRelist.count({ where: { sourceAuctionUuid: source } })).toBe(1);
    expect(await db.auctions.findUniqueOrThrow({ where: { auctionUuid: source } })).toEqual(before);
  });
  it('returns the same successor after response loss, stale version and successor cancellation', async () => {
    const first = await adapter.createRelistAuction(owner, source, 0, fresh());
    await db.auctions.update({ where: { auctionUuid: first.auctionUuid }, data: { status: 'cancelled' } });
    expect(await adapter.createRelistAuction(owner, source, 999, fresh())).toEqual({ ...first, status: 'reused' });
    expect((await adapter.findRelistSource(owner, source))?.successorUuid).toBe(first.auctionUuid);
    expect(await db.auctions.count({ where: { sellerUuid: owner } })).toBe(2);
  });
  it('allows seller-cancelled source without altering its cancelled state', async () => {
    await db.auctions.update({
      where: { auctionUuid: source },
      data: { status: 'cancelled', endAt: new Date('2098-01-01Z') },
    });
    expect((await adapter.createRelistAuction(owner, source, 0, fresh())).status).toBe('created');
    expect((await db.auctions.findUniqueOrThrow({ where: { auctionUuid: source } })).status).toBe('cancelled');
  });
  it.each([
    { status: 'hidden' },
    { endAt: new Date('2099-01-01Z') },
    { soldAt: new Date() },
    { checkoutLockedAt: new Date() },
    { currentBid: 1000n },
    { currentBidderUuid: randomUUID() },
  ] satisfies Array<Partial<Prisma.AuctionsUncheckedUpdateInput>>)(
    'blocks protected source %# without writing link/event/auction',
    async (patch) => {
      await db.auctions.update({ where: { auctionUuid: source }, data: patch });
      expect((await adapter.findRelistSource(owner, source))?.eligible).toBe(false);
      await expect(adapter.createRelistAuction(owner, source, 0, fresh())).rejects.toMatchObject({ status: 409 });
      expect(await db.auctionRelist.count({ where: { sourceAuctionUuid: source } })).toBe(0);
      expect(await db.auctions.count({ where: { sellerUuid: owner } })).toBe(1);
    },
  );
  it.each([false, true])('blocks historical bids including deleted=%s', async (deleted) => {
    const row = await db.auctions.findUniqueOrThrow({ where: { auctionUuid: source } });
    await db.auctionBidders.create({
      data: {
        auctionId: row.auctionId,
        bidAmount: 1000n,
        bidderUuid: randomUUID(),
        deletedAt: deleted ? new Date() : null,
      },
    });
    await expect(adapter.createRelistAuction(owner, source, 0, fresh())).rejects.toMatchObject({ status: 409 });
  });
  it('blocks purchase records even after payment cancellation', async () => {
    await db.auctionPurchase.create({
      data: {
        auctionUuid: source,
        sellerUuid: owner,
        buyerUuid: randomUUID(),
        amount: 1000n,
        orderName: 'Fixture purchase',
        customerKey: randomUUID(),
        status: 'CANCELED',
      },
    });
    await expect(adapter.createRelistAuction(owner, source, 0, fresh())).rejects.toMatchObject({ status: 409 });
  });
  it('denies non-owner/deleted originals without exposing a draft', async () => {
    const stranger = randomUUID();
    expect(await adapter.findRelistSource(stranger, source)).toBeNull();
    await expect(adapter.createRelistAuction(stranger, source, 0, fresh())).rejects.toMatchObject({ status: 404 });
    await db.auctions.update({ where: { auctionUuid: source }, data: { deletedAt: new Date() } });
    expect(await adapter.findRelistSource(owner, source)).toBeNull();
    await expect(adapter.createRelistAuction(owner, source, 0, fresh())).rejects.toMatchObject({ status: 404 });
  });
  it('checks fresh version, immutable metadata and DB schedule under the source lock', async () => {
    await expect(adapter.createRelistAuction(owner, source, 1, fresh())).rejects.toMatchObject({ status: 409 });
    await expect(adapter.createRelistAuction(owner, source, 0, fresh({ categoryId: 2 }))).rejects.toMatchObject({
      status: 409,
    });
    await expect(
      adapter.createRelistAuction(
        owner,
        source,
        0,
        fresh({ startAt: new Date('2020-01-01Z'), endAt: new Date('2020-01-02Z') }),
      ),
    ).rejects.toMatchObject({ status: 409 });
  });
  it('rolls back auction/images/link if Outbox work fails', async () => {
    const failing = new Adapter(db as PrismaService, media, {
      resolveNames: async () => {
        throw new Error('Fixture taxonomy');
      },
    } as unknown as TaxonomyUseCase);
    await expect(failing.createRelistAuction(owner, source, 0, fresh())).rejects.toThrow('Fixture taxonomy');
    expect(await db.auctionRelist.count({ where: { sourceAuctionUuid: source } })).toBe(0);
    expect(await db.auctions.count({ where: { sellerUuid: owner } })).toBe(1);
  });
});
