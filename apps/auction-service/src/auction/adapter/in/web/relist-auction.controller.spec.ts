import { VersioningType } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { sign } from 'jsonwebtoken';
import { RelistAuctionController } from './relist-auction.controller';
import { RelistAuctionService } from '../../../application/service/relist-auction.service';
const owner = '20000000-0000-4000-8000-000000000002',
  stranger = '30000000-0000-4000-8000-000000000003';
const id = '10000000-0000-4000-8000-000000000001',
  target = '40000000-0000-4000-8000-000000000004';
const root = '/api/v1/auctions/' + id + '/seller/relist',
  secret = 'relisting-http-fixture-only';
const key = owner + '_' + target + '.webp';
const body = {
  version: 0,
  title: 'Relisted item title',
  description: 'Confirmed description',
  minimumBid: '2000',
  startAt: '2098-01-01T00:00:00Z',
  endAt: '2098-01-02T00:00:00Z',
};
const token = (memberUuid = owner) =>
  sign({ memberUuid, role: 'member', token_type: 'access' }, secret, { issuer: 'cn-account', expiresIn: '1m' });
describe('seller relisting HTTP boundary', () => {
  let app: NestFastifyApplication;
  const prior = process.env.JWT_SECRET,
    write = vi.fn();
  beforeAll(async () => {
    process.env.JWT_SECRET = secret;
    const service = new RelistAuctionService(
      {
        findRelistSource: async (memberUuid: string, source: string) =>
          memberUuid === owner && source === id
            ? {
                version: 0,
                eligible: true,
                successorUuid: null,
                command: {
                  title: 'Original item title',
                  description: 'Original',
                  minimumBid: 1000n,
                  startAt: new Date('2020-01-01Z'),
                  endAt: new Date('2020-01-02Z'),
                  categoryId: null,
                  tagIds: [],
                  isDirectDeal: false,
                  directDealLocation: null,
                  productCondition: 'used',
                  thumbnailKey: key,
                  images: [{ key, order: 0 }],
                },
              }
            : null,
        createRelistAuction: write,
      } as never,
      { toFullUrl: (key: string) => '/fixture/' + key, checkFileExists: async () => {} } as never,
      { validateSelection: async () => {} } as never,
    );
    const module = await Test.createTestingModule({
      controllers: [RelistAuctionController],
      providers: [{ provide: RelistAuctionService, useValue: service }],
    }).compile();
    app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), { logger: false });
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI });
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });
  afterAll(async () => {
    await app?.close();
    if (prior === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prior;
  });
  beforeEach(() => write.mockReset().mockResolvedValue({ status: 'created', auctionUuid: target }));
  it.each(['GET', 'POST'] as const)('requires JWT for %s', async (method) => {
    expect((await app.inject({ method, url: root, ...(method === 'POST' ? { payload: body } : {}) })).statusCode).toBe(
      401,
    );
    expect(write).not.toHaveBeenCalled();
  });
  it.each(['GET', 'POST'] as const)('denies forged owner header with another JWT for %s', async (method) => {
    expect(
      (
        await app.inject({
          method,
          url: root,
          headers: { authorization: 'Bearer ' + token(stranger), 'x-member-uuid': owner },
          ...(method === 'POST' ? { payload: body } : {}),
        })
      ).statusCode,
    ).toBe(404);
    expect(write).not.toHaveBeenCalled();
  });
  it('returns no-store draft URLs and accepts only edited fields', async () => {
    const headers = { authorization: 'Bearer ' + token() };
    const draft = await app.inject({ method: 'GET', url: root, headers });
    expect(draft.statusCode).toBe(200);
    expect(draft.headers['cache-control']).toContain('no-store');
    expect(draft.json()).not.toHaveProperty('command');
    expect(draft.json().images[0]).not.toHaveProperty('key');
    expect(
      (await app.inject({ method: 'POST', url: root, headers, payload: { ...body, sellerUuid: stranger } })).statusCode,
    ).toBe(400);
    const created = await app.inject({ method: 'POST', url: root, headers, payload: body });
    expect(created.statusCode).toBe(200);
    expect(created.json()).toEqual({ status: 'created', auctionUuid: target });
    expect(created.headers['cache-control']).toContain('no-store');
    expect(write).toHaveBeenCalledOnce();
  });
});
