import { SellerDemoService } from './seller-demo.service';
import AdminAuction from '../../domain/model/admin-auction';
const owner = '20000000-0000-4000-8000-000000000002',
  other = '30000000-0000-4000-8000-000000000003';
const template = '10000000-0000-4000-8000-000000000001',
  created = '40000000-0000-4000-8000-000000000004';
const now = new Date('2026-11-01T01:35:00Z');
function fixture(patch: Record<string, unknown> = {}) {
  return new AdminAuction({
    auctionId: 1n,
    auctionUuid: template,
    sellerUuid: owner,
    title: '[DEMO] Seller template',
    description: 'Owned fixture',
    categoryId: 1,
    tagIds: [2],
    minimumBid: 9000n,
    currentBid: 10000n,
    currentBidderUuid: other,
    startAt: new Date('2020-01-01Z'),
    endAt: new Date('2020-01-02Z'),
    isDirectDeal: false,
    directDealLocation: null,
    productCondition: 'used',
    status: 'visible',
    thumbnailKey: owner + '_photo.webp',
    images: [{ auctionImageId: 1n, key: owner + '_photo.webp', order: 0 }],
    viewCount: 20n,
    soldAt: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    version: 2,
    ...patch,
  });
}
describe('seller-only demo preparation', () => {
  const repository = { findAuction: vi.fn() },
    creator = { executeDemo: vi.fn() };
  const service = (id = owner, source = template) =>
    new SellerDemoService(repository as never, creator as never, id, source);
  beforeEach(() => {
    repository.findAuction.mockReset().mockResolvedValue(fixture());
    creator.executeDemo.mockReset().mockResolvedValue({ status: 'created', auction: { auctionUuid: created } });
  });
  it('authorizes only the configured normal seller and fails closed for missing config', async () => {
    expect(service().available({ memberUuid: owner, role: 'member' })).toBe(true);
    expect(service().available({ memberUuid: other, role: 'member' })).toBe(false);
    expect(service().available({ memberUuid: owner, role: 'admin' })).toBe(false);
    expect(service('').available({ memberUuid: owner, role: 'member' })).toBe(false);
    await expect(service().prepare({ memberUuid: other, role: 'member' }, {}, now)).rejects.toMatchObject({
      status: 403,
    });
    expect(repository.findAuction).not.toHaveBeenCalled();
    expect(creator.executeDemo).not.toHaveBeenCalled();
  });
  it('uses owned media with a future whole-hour start and no copied financial state', async () => {
    const source = fixture(),
      before = structuredClone(source.getSnapshot());
    repository.findAuction.mockResolvedValue(source);
    expect(await service().prepare({ memberUuid: owner, role: 'member' }, {}, now)).toEqual({
      status: 'created',
      auctionUuid: created,
    });
    const [command, user, context] = creator.executeDemo.mock.calls[0];
    expect(command).toEqual({
      title: '[DEMO] 판매자 수정·취소 체험',
      description: expect.stringContaining('실제'),
      categoryId: 1,
      tagIds: [2],
      minimumBid: 1000n,
      startAt: new Date('2026-11-01T03:00:00Z'),
      endAt: new Date('2026-11-02T03:00:00Z'),
      isDirectDeal: false,
      directDealLocation: null,
      productCondition: 'used',
      thumbnailKey: owner + '_photo.webp',
      images: [{ key: owner + '_photo.webp', order: 0 }],
    });
    expect(user).toEqual({ memberUuid: owner, role: 'member' });
    expect(context).toEqual({ templateUuid: template, mode: 'seller-waiting', now });
    expect(source.getSnapshot()).toEqual(before);
  });
  it.each([{ memberUuid: other }, { templateUuid: template }, { durationMinutes: 5 }, { price: 1000 }, [], null])(
    'rejects all client creation options %#',
    async (body) => {
      await expect(service().prepare({ memberUuid: owner, role: 'member' }, body, now)).rejects.toMatchObject({
        status: 400,
      });
      expect(creator.executeDemo).not.toHaveBeenCalled();
    },
  );
  it.each([{ sellerUuid: other }, { status: 'hidden' }, { deletedAt: now }, { title: 'Ordinary listing' }])(
    'refuses changed or non-owned source %#',
    async (patch) => {
      repository.findAuction.mockResolvedValue(fixture(patch));
      await expect(service().prepare({ memberUuid: owner, role: 'member' }, {}, now)).rejects.toMatchObject({
        status: 409,
      });
      expect(creator.executeDemo).not.toHaveBeenCalled();
    },
  );
  it('returns only the reused UUID and reports cooldown without a fallback write', async () => {
    creator.executeDemo.mockResolvedValueOnce({ status: 'reused', auctionUuid: created });
    expect(await service().prepare({ memberUuid: owner, role: 'member' }, {}, now)).toEqual({
      status: 'reused',
      auctionUuid: created,
    });
    creator.executeDemo.mockResolvedValueOnce({ status: 'skipped-cooldown' });
    await expect(service().prepare({ memberUuid: owner, role: 'member' }, {}, now)).rejects.toMatchObject({
      status: 429,
    });
    expect(creator.executeDemo).toHaveBeenCalledTimes(2);
  });
});
