import { ConfigService } from '@nestjs/config';
import { RedisService } from './redis.service';

describe('RedisService', () => {
  const makeConfig = (overrides: Record<string, string> = {}) =>
    ({
      get: jest.fn((key: string, defaultValue?: string) => {
        if (key in overrides) {
          return overrides[key];
        }
        return defaultValue;
      }),
    }) as unknown as ConfigService;

  it('degrades cleanly (fail-open) when REDIS_ENABLED=false', async () => {
    const service = new RedisService(makeConfig({ REDIS_ENABLED: 'false' }));
    await service.onModuleInit();

    const readResult = await service.getJson('products:item:123');
    const writeOk = await service.setJson('products:item:123', { id: '123' }, 60);
    const deleted = await service.del('products:item:123');
    const health = await service.getHealthSnapshot();

    expect(readResult).toEqual({ hit: false, bypassReason: 'redis_disabled' });
    expect(writeOk).toBe(false);
    expect(deleted).toBe(0);
    expect(health.status).toBe('disabled');
    expect(health.enabled).toBe(false);
  });

  it('returns cache miss with bypassReason when Redis client is unavailable', async () => {
    const service = new RedisService(makeConfig({ REDIS_ENABLED: 'true' }));
    // Intentionally do not call onModuleInit so client remains null/disconnected
    const readResult = await service.getJson('products:item:123');
    const health = await service.getHealthSnapshot();

    expect(readResult).toEqual({ hit: false, bypassReason: 'redis_unavailable' });
    expect(health.status).toBe('disconnected');
    expect(health.metrics.misses).toBe(1);
  });

  it('reads cached JSON, tracks hits/misses, and invalidates via SCAN', async () => {
    const service = new RedisService(
      makeConfig({
        REDIS_ENABLED: 'true',
        REDIS_KEY_PREFIX: 'ivm:',
      }),
    );

    const mockPipeline = {
      get: jest.fn().mockReturnThis(),
      ttl: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([
        [null, JSON.stringify({ id: 'p-1', name: 'Keyboard' })],
        [null, 42],
      ]),
    };

    const mockClient = {
      status: 'ready',
      pipeline: jest.fn().mockReturnValue(mockPipeline),
      set: jest.fn().mockResolvedValue('OK'),
      del: jest.fn().mockResolvedValue(2),
      scan: jest.fn().mockResolvedValue(['0', ['ivm:products:list:a', 'ivm:products:list:b']]),
      ping: jest.fn().mockResolvedValue('PONG'),
      quit: jest.fn().mockResolvedValue('OK'),
    };

    (service as unknown as { client: unknown }).client = mockClient;

    const hit = await service.getJson<{ id: string; name: string }>('products:item:p-1');
    expect(hit).toEqual({
      hit: true,
      value: { id: 'p-1', name: 'Keyboard' },
      ttlRemainingSeconds: 42,
    });

    const wrote = await service.setJson('products:item:p-1', { id: 'p-1' }, 60);
    expect(wrote).toBe(true);
    expect(mockClient.set).toHaveBeenCalledWith(
      'products:item:p-1',
      JSON.stringify({ id: 'p-1' }),
      'EX',
      60,
    );

    const evicted = await service.delByPattern('products:list:*');
    expect(evicted).toBe(2);
    expect(mockClient.del).toHaveBeenCalledWith('products:list:a', 'products:list:b');

    const health = await service.getHealthSnapshot();
    expect(health.status).toBe('connected');
    expect(health.metrics.hits).toBe(1);
    expect(health.metrics.invalidations).toBe(2);
  });

  it('catches Redis command errors without throwing to callers', async () => {
    const service = new RedisService(makeConfig({ REDIS_ENABLED: 'true' }));
    const mockClient = {
      status: 'ready',
      pipeline: jest.fn().mockReturnValue({
        get: jest.fn().mockReturnThis(),
        ttl: jest.fn().mockReturnThis(),
        exec: jest.fn().mockRejectedValue(new Error('ETIMEDOUT')),
      }),
      set: jest.fn().mockRejectedValue(new Error('READONLY')),
    };
    (service as unknown as { client: unknown }).client = mockClient;

    const readRes = await service.getJson('products:item:p-1');
    const writeRes = await service.setJson('products:item:p-1', { ok: true }, 30);

    expect(readRes).toEqual({ hit: false, bypassReason: 'redis_error' });
    expect(writeRes).toBe(false);
  });
});
