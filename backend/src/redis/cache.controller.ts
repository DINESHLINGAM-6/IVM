import { Controller, Get, HttpCode, HttpStatus, Post, Query } from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../auth/roles.enum';
import { ProductsService } from '../products/products.service';
import { RedisHealthSnapshot, RedisService } from './redis.service';

export interface CacheBenchmarkResult {
  target: string;
  key: string;
  redisAvailable: boolean;
  redisStatus: RedisHealthSnapshot['status'];
  ttlSeconds: number;
  postgresqlDirectMs: number;
  redisColdMissMs: number | null;
  redisWarmHitMs: number | null;
  speedupFactor: number | null;
  itemCount: number;
  timestamp: string;
}

@Controller('cache')
export class CacheController {
  constructor(
    private readonly redisService: RedisService,
    private readonly productsService: ProductsService,
  ) {}

  @Get('stats')
  @Roles(Role.Admin, Role.Manager, Role.Employee)
  getStats(): Promise<RedisHealthSnapshot> {
    return this.redisService.getHealthSnapshot();
  }

  @Post('invalidate')
  @Roles(Role.Admin, Role.Manager)
  @HttpCode(HttpStatus.OK)
  async invalidateAll() {
    await this.redisService.invalidateInventoryCaches({ includeAllProducts: true });
    return {
      invalidated: true,
      redisAvailable: this.redisService.isReady(),
      timestamp: new Date().toISOString(),
    };
  }

  @Get('benchmark')
  @Roles(Role.Admin, Role.Manager, Role.Employee)
  async benchmark(
    @Query('productId') productId?: string,
  ): Promise<CacheBenchmarkResult> {
    if (productId) {
      return this.measureDbVsCache({
        target: `product:${productId}`,
        key: `products:item:${productId}`,
        ttlSeconds: this.redisService.productTtlSeconds,
        clearKey: () => this.redisService.del(`products:item:${productId}`),
        runDirect: async () => {
          await this.productsService.findOne(productId, { bypassCache: true });
          return 1;
        },
        runCached: () => this.productsService.findOne(productId),
      });
    }

    const query = {
      page: 1,
      limit: 20,
      sortBy: 'updatedAt' as const,
      sortOrder: 'DESC' as const,
    };
    return this.measureDbVsCache({
      target: 'products:page1',
      key: 'products:list:*',
      ttlSeconds: this.redisService.listTtlSeconds,
      clearKey: () => this.redisService.delByPattern('products:list:*'),
      runDirect: async () => {
        const res = await this.productsService.findAll(query, { bypassCache: true });
        return res.items.length;
      },
      runCached: () => this.productsService.findAll(query),
    });
  }

  private async measureDbVsCache(opts: {
    target: string;
    key: string;
    ttlSeconds: number;
    clearKey: () => Promise<number>;
    runDirect: () => Promise<number>;
    runCached: () => Promise<unknown>;
  }): Promise<CacheBenchmarkResult> {
    const redisAvailable = this.redisService.isReady();
    const snapshot = await this.redisService.getHealthSnapshot();

    const dbStart = performance.now();
    const itemCount = await opts.runDirect();
    const postgresqlDirectMs = Math.round((performance.now() - dbStart) * 100) / 100;

    if (!redisAvailable) {
      return {
        target: opts.target,
        key: opts.key,
        redisAvailable: false,
        redisStatus: snapshot.status,
        ttlSeconds: opts.ttlSeconds,
        postgresqlDirectMs,
        redisColdMissMs: null,
        redisWarmHitMs: null,
        speedupFactor: null,
        itemCount,
        timestamp: new Date().toISOString(),
      };
    }

    await opts.clearKey();

    const missStart = performance.now();
    await opts.runCached();
    const redisColdMissMs = Math.round((performance.now() - missStart) * 100) / 100;

    const hitStart = performance.now();
    await opts.runCached();
    const redisWarmHitMs = Math.round((performance.now() - hitStart) * 100) / 100;

    const speedupFactor =
      redisWarmHitMs > 0
        ? Math.round((postgresqlDirectMs / redisWarmHitMs) * 10) / 10
        : null;

    return {
      target: opts.target,
      key: opts.key,
      redisAvailable: true,
      redisStatus: snapshot.status,
      ttlSeconds: opts.ttlSeconds,
      postgresqlDirectMs,
      redisColdMissMs,
      redisWarmHitMs,
      speedupFactor,
      itemCount,
      timestamp: new Date().toISOString(),
    };
  }
}
