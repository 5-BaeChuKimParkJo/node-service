import { randomUUID } from 'node:crypto';
import { PrismaClient, type Prisma } from '../../../../prisma/generated';
import type { PrismaService } from '../../../../prisma/prisma.service';
import type { AuctionPrismaAdapter } from './auction-prisma.adapter';
import type { S3Service } from '@app/common/s3/s3.service';
import type { TaxonomyUseCase } from '../../../../taxonomy/application/port/in/taxonomy.use-case';
import NewAuction from '../../../domain/model/new-auction';
import { requireTestDatabaseUrl } from '../../../../../../../scripts/test-database.mjs';
const url = process.env.TEST_DATABASE_URL ? requireTestDatabaseUrl(process.env.TEST_DATABASE_URL) : undefined;
describe.skipIf(!url)('waiting seller demo on isolated PostgreSQL', () => {
  let db: PrismaClient, rival: PrismaClient, adapter: AuctionPrismaAdapter, otherAdapter: AuctionPrismaAdapter;
  let owner: string, template: string, key: string, tracked: string[];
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
    otherAdapter = new Adapter(rival as PrismaService, media, taxonomy);
  });
  beforeEach(async () => {
    owner = randomUUID();
    template = randomUUID();
    key = owner + '_' + randomUUID() + '.webp';
    tracked = [];
    await seed({
      auctionUuid: template,
      title: '[DEMO] Owned ended template',
      startAt: new Date('2020-01-01Z'),
      endAt: new Date('2020-01-02Z'),
    });
  });
  afterEach(async () => {
    const rows = await db.auctions.findMany({
      where: { OR: [{ auctionUuid: { in: tracked } }, { demoTemplateUuid: template, sellerUuid: owner }] },
      select: { auctionUuid: true, auctionId: true },
    });
    const ids = rows.map((row) => row.auctionUuid),
      keys = rows.map((row) => row.auctionId);
    await db.auctionSellerAction.deleteMany({ where: { auctionUuid: { in: ids } } });
    await db.auctionPurchase.deleteMany({ where: { auctionUuid: { in: ids } } });
    await db.outbox.deleteMany({ where: { aggregateId: { in: ids } } });
    await db.auctionBidders.deleteMany({ where: { auctionId: { in: keys } } });
    await db.auctionImages.deleteMany({ where: { auctionId: { in: keys } } });
    await db.auctions.deleteMany({ where: { auctionUuid: { in: ids } } });
  });
  afterAll(async () => {
    await db?.$disconnect();
    await rival?.$disconnect();
  });
  async function seed(patch: Partial<Prisma.AuctionsUncheckedCreateInput> = {}) {
    const row = await db.auctions.create({
      data: {
        auctionUuid: randomUUID(),
        sellerUuid: owner,
        title: '[DEMO] Existing waiting sample',
        description: 'Fixture',
        minimumBid: 1000n,
        currentBid: 0n,
        startAt: new Date('2098-01-01T00:00:00Z'),
        endAt: new Date('2098-01-02T00:00:00Z'),
        status: 'visible',
        isDirectDeal: false,
        productCondition: 'used',
        thumbnailKey: key,
        ...patch,
      },
    });
    tracked.push(row.auctionUuid);
    return row;
  }
  function input(start = new Date('2098-01-01T00:00:00Z')) {
    return NewAuction.forDemo(
      {
        title: '[DEMO] 판매자 수정·취소 체험',
        description: 'Fixture only',
        categoryId: null,
        tagIds: [],
        minimumBid: 1000n,
        startAt: start,
        endAt: new Date(start.getTime() + 86400000),
        isDirectDeal: false,
        directDealLocation: null,
        productCondition: 'used',
        thumbnailKey: key,
        images: [{ key, order: 0 }],
      },
      { memberUuid: owner, role: 'member' },
    );
  }
  const context = () => ({ mode: 'seller-waiting' as const, templateUuid: template, now: new Date() });
  const children = () => db.auctions.findMany({ where: { demoTemplateUuid: template, sellerUuid: owner } });
  it('serializes concurrent prepares into one created auction and one reused identity', async () => {
    const results = await Promise.all([
      adapter.createDemoAuction(input(), context()),
      otherAdapter.createDemoAuction(input(), context()),
    ]);
    expect(results.map((value) => value.status).sort()).toEqual(['created', 'reused']);
    const rows = await children();
    expect(rows).toHaveLength(1);
    const reused = results.find((value) => value.status === 'reused');
    expect(reused).toMatchObject({ auctionUuid: rows[0].auctionUuid });
    expect(rows[0]).toMatchObject({
      sellerUuid: owner,
      currentBid: 0n,
      currentBidderUuid: null,
      soldAt: null,
      checkoutLockedAt: null,
      minimumBid: 1000n,
      thumbnailKey: key,
      version: 0,
    });
    expect(await db.auctionBidders.count({ where: { auctionId: rows[0].auctionId } })).toBe(0);
    expect(await db.auctionPurchase.count({ where: { auctionUuid: rows[0].auctionUuid } })).toBe(0);
    expect(
      await db.outbox.count({ where: { aggregateId: rows[0].auctionUuid, eventType: 'AuctionCreated', op: 'c' } }),
    ).toBe(1);
    expect(await db.auctionImages.count({ where: { auctionId: rows[0].auctionId, key } })).toBe(1);
  });
  it('reuses renamed generated rows even during cooldown without a second event', async () => {
    const first = await adapter.createDemoAuction(input(), context());
    expect(first.status).toBe('created');
    const [row] = await children();
    await db.auctions.update({
      where: { auctionUuid: row.auctionUuid },
      data: { title: 'Changed title without demo prefix' },
    });
    expect(await adapter.createDemoAuction(input(), context())).toEqual({
      status: 'reused',
      auctionUuid: row.auctionUuid,
    });
    expect(await children()).toHaveLength(1);
    expect(await db.outbox.count({ where: { aggregateId: row.auctionUuid } })).toBe(1);
  });
  it('reuses an existing owned ordinary demo but never a different seller', async () => {
    const foreign = await seed({ sellerUuid: randomUUID() });
    const own = await seed();
    expect(await adapter.createDemoAuction(input(), context())).toEqual({
      status: 'reused',
      auctionUuid: own.auctionUuid,
    });
    expect(await children()).toHaveLength(0);
    expect((await db.auctions.findUniqueOrThrow({ where: { auctionUuid: foreign.auctionUuid } })).version).toBe(0);
  });
  it.each([
    'started',
    'ended',
    'hidden',
    'cancelled',
    'deleted',
    'bid',
    'purchase',
    'checkout',
    'sold',
    'current',
  ] as const)('does not reuse protected %s rows or rewrite their history', async (state) => {
    const patch: Partial<Prisma.AuctionsUncheckedCreateInput> = {
      demoTemplateUuid: template,
      createdAt: new Date(Date.now() - 120000),
    };
    if (state === 'started') patch.startAt = new Date('2020-01-01Z');
    if (state === 'ended') patch.endAt = new Date('2020-01-01Z');
    if (state === 'hidden' || state === 'cancelled') patch.status = state;
    if (state === 'deleted') patch.deletedAt = new Date();
    if (state === 'checkout') patch.checkoutLockedAt = new Date();
    if (state === 'sold') patch.soldAt = new Date();
    if (state === 'current') patch.currentBid = 1000n;
    const old = await seed(patch);
    if (state === 'bid')
      await db.auctionBidders.create({
        data: { auctionId: old.auctionId, bidAmount: 1000n, bidderUuid: randomUUID() },
      });
    if (state === 'purchase')
      await db.auctionPurchase.create({
        data: {
          auctionUuid: old.auctionUuid,
          sellerUuid: owner,
          buyerUuid: randomUUID(),
          amount: 1000n,
          orderName: 'Fixture',
          customerKey: randomUUID(),
        },
      });
    const result = await adapter.createDemoAuction(input(), context());
    expect(result.status).toBe('created');
    expect(await db.auctions.findUnique({ where: { auctionUuid: old.auctionUuid } })).toMatchObject({
      version: 0,
      title: old.title,
      currentBid: old.currentBid,
      status: old.status,
      deletedAt: old.deletedAt,
    });
    expect(await children()).toHaveLength(2);
    expect(await db.outbox.count({ where: { aggregateId: old.auctionUuid } })).toBe(0);
  });
  it.each(['cancelled', 'deleted'] as const)('retains cooldown after %s generated child', async (state) => {
    const row = await seed({
      demoTemplateUuid: template,
      ...(state === 'cancelled' ? { status: 'cancelled' } : { deletedAt: new Date() }),
    });
    expect(await adapter.createDemoAuction(input(), context())).toEqual({ status: 'skipped-cooldown' });
    expect(await children()).toHaveLength(1);
    expect(await db.outbox.count({ where: { aggregateId: row.auctionUuid } })).toBe(0);
  });
  it('rolls back the new child/images when ordinary Outbox preparation fails', async () => {
    const failing = new Adapter(db as PrismaService, media, {
      resolveNames: async () => {
        throw new Error('Fixture taxonomy failure');
      },
    } as unknown as TaxonomyUseCase);
    await expect(failing.createDemoAuction(input(), context())).rejects.toThrow('Fixture taxonomy failure');
    expect(await children()).toHaveLength(0);
    expect((await db.auctions.findUniqueOrThrow({ where: { auctionUuid: template } })).title).toBe(
      '[DEMO] Owned ended template',
    );
  });
  it('rechecks source ownership and rejects stale waiting schedules', async () => {
    await expect(adapter.createDemoAuction(input(new Date('2020-01-01Z')), context())).rejects.toMatchObject({
      status: 409,
    });
    await db.auctions.update({ where: { auctionUuid: template }, data: { sellerUuid: randomUUID() } });
    await expect(adapter.createDemoAuction(input(), context())).rejects.toMatchObject({ status: 409 });
    expect(await children()).toHaveLength(0);
  });
  it('does not reuse a row whose start passed while the transaction waited for its lock', async () => {
    const [clock] = await db.$queryRaw<Array<{ start: Date }>>`SELECT clock_timestamp()+interval '2 seconds' AS start`;
    const old = await seed({
      demoTemplateUuid: template,
      startAt: clock.start,
      createdAt: new Date(Date.now() - 120000),
    });
    let release!: () => void, acquired!: () => void;
    const gate = new Promise<void>((resolve) => {
        release = resolve;
      }),
      locked = new Promise<void>((resolve) => {
        acquired = resolve;
      });
    const holder = db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT "auctionUuid" FROM "Auctions" WHERE "auctionUuid"=${old.auctionUuid}::uuid FOR UPDATE`;
        acquired();
        await gate;
      },
      { timeout: 7000 },
    );
    await locked;
    const pending = otherAdapter.createDemoAuction(input(), context());
    try {
      await expect
        .poll(
          async () => {
            const [row] = await db.$queryRaw<
              Array<{ waiting: number }>
            >`SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%FOR UPDATE OF a%'`;
            return row.waiting;
          },
          { timeout: 1500 },
        )
        .toBeGreaterThan(0);
      await db.$executeRaw`SELECT pg_sleep(2.1)`;
    } finally {
      release();
      await holder;
    }
    expect((await pending).status).toBe('created');
    expect(await children()).toHaveLength(2);
  }, 10000);
});
