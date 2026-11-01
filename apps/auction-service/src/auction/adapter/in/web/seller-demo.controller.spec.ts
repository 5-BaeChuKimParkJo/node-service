import { VersioningType } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { sign } from 'jsonwebtoken';
import { SellerDemoController } from './seller-demo.controller';
import { SellerDemoService } from '../../../application/service/seller-demo.service';
const owner = '20000000-0000-4000-8000-000000000002',
  other = '30000000-0000-4000-8000-000000000003';
const source = '10000000-0000-4000-8000-000000000001',
  resultId = '40000000-0000-4000-8000-000000000004';
const secret = 'seller-demo-http-fixture-only',
  root = '/api/v1/auctions/seller-demo';
const token = (id = owner, role = 'member') =>
  sign({ memberUuid: id, role, token_type: 'access' }, secret, { issuer: 'cn-account', expiresIn: '1m' });
describe('seller demo HTTP identity and request boundary', () => {
  let app: NestFastifyApplication;
  const creator = { executeDemo: vi.fn() };
  const prior = process.env.JWT_SECRET;
  beforeAll(async () => {
    process.env.JWT_SECRET = secret;
    const service = new SellerDemoService(
      {
        findAuction: async () => ({
          getSnapshot: () => ({
            sellerUuid: owner,
            status: 'visible',
            deletedAt: null,
            title: '[DEMO] source',
            categoryId: null,
            tagIds: [],
            productCondition: 'used',
            thumbnailKey: owner + '_image.webp',
            images: [{ key: owner + '_image.webp', order: 0 }],
          }),
        }),
      } as never,
      creator as never,
      owner,
      source,
    );
    const module = await Test.createTestingModule({
      controllers: [SellerDemoController],
      providers: [{ provide: SellerDemoService, useValue: service }],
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
  beforeEach(() =>
    creator.executeDemo.mockReset().mockResolvedValue({ status: 'created', auction: { auctionUuid: resultId } }),
  );
  it.each(['GET', 'POST'] as const)('requires verified access token for %s', async (method) => {
    expect((await app.inject({ method, url: root, ...(method === 'POST' ? { payload: {} } : {}) })).statusCode).toBe(
      401,
    );
    expect(creator.executeDemo).not.toHaveBeenCalled();
  });
  it('exposes only availability for the configured ordinary seller', async () => {
    const response = await app.inject({ method: 'GET', url: root, headers: { authorization: 'Bearer ' + token() } });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ available: true });
    expect(response.headers['cache-control']).toContain('no-store');
    const disabled = await app.inject({
      method: 'GET',
      url: root,
      headers: { authorization: 'Bearer ' + token(other) },
    });
    expect(disabled.json()).toEqual({ available: false });
  });
  it.each([
    [other, 'member'],
    [owner, 'admin'],
  ] as const)('denies alternate identity/role %# despite a forged owner header', async (id, role) => {
    expect(
      (
        await app.inject({
          method: 'POST',
          url: root,
          headers: { authorization: 'Bearer ' + token(id, role), 'x-member-uuid': owner },
          payload: {},
        })
      ).statusCode,
    ).toBe(403);
    expect(creator.executeDemo).not.toHaveBeenCalled();
  });
  it('creates/reuses only from empty body and never exposes template data', async () => {
    const headers = { authorization: 'Bearer ' + token() };
    expect((await app.inject({ method: 'POST', url: root, headers, payload: { sellerUuid: owner } })).statusCode).toBe(
      400,
    );
    const created = await app.inject({ method: 'POST', url: root, headers, payload: {} });
    expect(created.statusCode).toBe(200);
    expect(created.json()).toEqual({ status: 'created', auctionUuid: resultId });
    creator.executeDemo.mockResolvedValueOnce({ status: 'reused', auctionUuid: resultId });
    expect((await app.inject({ method: 'POST', url: root, headers, payload: {} })).json()).toEqual({
      status: 'reused',
      auctionUuid: resultId,
    });
  });
  it('returns cooldown as a non-success response without another generation path', async () => {
    creator.executeDemo.mockResolvedValue({ status: 'skipped-cooldown' });
    const response = await app.inject({
      method: 'POST',
      url: root,
      headers: { authorization: 'Bearer ' + token() },
      payload: {},
    });
    expect(response.statusCode).toBe(429);
    expect(response.json().code).toBe('SELLER_DEMO_COOLDOWN');
    expect(creator.executeDemo).toHaveBeenCalledTimes(1);
  });
});
