import { RelistAuctionService } from './relist-auction.service';
const id = '10000000-0000-4000-8000-000000000001',
  owner = '20000000-0000-4000-8000-000000000002';
const key = owner + '_30000000-0000-4000-8000-000000000003.webp';
const user = { memberUuid: owner, role: 'member' as const };
const command = {
  title: '원래 경매 상품',
  description: '이전 설명',
  minimumBid: 1000n,
  startAt: new Date('2020-01-01Z'),
  endAt: new Date('2020-01-02Z'),
  categoryId: 1,
  tagIds: [2],
  isDirectDeal: false,
  directDealLocation: null,
  productCondition: 'used' as const,
  thumbnailKey: key,
  images: [{ key, order: 0 }],
};
const body = {
  version: 3,
  title: '새로 출품할 상품',
  description: '수정 설명',
  minimumBid: '2000',
  startAt: '2098-01-01T00:00:00Z',
  endAt: '2098-01-02T00:00:00Z',
};
describe('seller relisting service', () => {
  const repo = { findRelistSource: vi.fn(), createRelistAuction: vi.fn() };
  const media = { toFullUrl: (key: string) => '/fixture/' + key, checkFileExists: vi.fn() };
  const taxonomy = { validateSelection: vi.fn() };
  let service: RelistAuctionService;
  beforeEach(() => {
    vi.resetAllMocks();
    repo.findRelistSource.mockResolvedValue({ command, version: 3, eligible: true, successorUuid: null });
    repo.createRelistAuction.mockResolvedValue({ status: 'created', auctionUuid: id });
    service = new RelistAuctionService(repo as never, media as never, taxonomy as never);
  });
  it('copies server-owned metadata but accepts only five edits and resets financial state', async () => {
    expect(await service.create(user, id, body)).toEqual({ status: 'created', auctionUuid: id });
    const [member, source, version, fresh] = repo.createRelistAuction.mock.calls[0];
    expect([member, source, version]).toEqual([owner, id, 3]);
    expect(fresh.getSnapshot()).toMatchObject({
      title: body.title,
      minimumBid: 2000n,
      currentBid: 0n,
      sellerUuid: owner,
      images: command.images,
      categoryId: 1,
      tagIds: [2],
    });
    expect(taxonomy.validateSelection).toHaveBeenCalledWith(1, [2]);
    expect(media.checkFileExists).toHaveBeenCalledWith({ key });
  });
  it('projects only private draft fields and URL previews without image keys', async () => {
    const draft = await service.read(user, id);
    expect(draft).toMatchObject({
      auctionUuid: id,
      minimumBid: '1000',
      eligible: true,
      successorUuid: null,
      images: [{ url: '/fixture/' + key, order: 0 }],
    });
    expect(draft).not.toHaveProperty('command');
    expect(draft.images[0]).not.toHaveProperty('key');
  });
  it('reuses committed successor before stale source version, schedule or missing media checks', async () => {
    repo.findRelistSource.mockResolvedValue({ command, version: 4, eligible: false, successorUuid: id });
    expect(
      await service.create(user, id, { ...body, startAt: '2020-01-01T00:00:00Z', endAt: '2020-01-02T00:00:00Z' }),
    ).toEqual({ status: 'reused', auctionUuid: id });
    expect(repo.createRelistAuction).not.toHaveBeenCalled();
    expect(media.checkFileExists).not.toHaveBeenCalled();
  });
  it('denies admin roles, invalid paths and non-owned/missing originals', async () => {
    await expect(service.read({ ...user, role: 'admin' }, id)).rejects.toMatchObject({ status: 403 });
    await expect(service.read(user, '../mine')).rejects.toMatchObject({ status: 400 });
    repo.findRelistSource.mockResolvedValue(null);
    await expect(service.create(user, id, body)).rejects.toMatchObject({ status: 404 });
  });
  it.each([{ sellerUuid: owner }, { images: [] }, { minimumBid: '2147483648' }, { startAt: '2098-01-01T00:01:00Z' }])(
    'rejects unsafe body %j',
    async (patch) => {
      await expect(service.create(user, id, { ...body, ...patch })).rejects.toMatchObject({ status: 400 });
      expect(repo.createRelistAuction).not.toHaveBeenCalled();
    },
  );
  it('rejects source state/version conflicts and file failures before creating', async () => {
    repo.findRelistSource.mockResolvedValue({ command, version: 4, eligible: true, successorUuid: null });
    await expect(service.create(user, id, body)).rejects.toMatchObject({ status: 409 });
    repo.findRelistSource.mockResolvedValue({ command, version: 3, eligible: false, successorUuid: null });
    await expect(service.create(user, id, body)).rejects.toMatchObject({ status: 409 });
    expect(repo.createRelistAuction).not.toHaveBeenCalled();
  });
});
