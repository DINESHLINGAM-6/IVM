import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Category } from '../categories/category.entity';
import { Product } from '../products/product.entity';
import { CacheTraceContext } from '../redis/cache-trace.context';
import { RedisService } from '../redis/redis.service';
import { StockMovement } from '../stock-movements/stock-movement.entity';

export interface DashboardSummary {
  metrics: {
    totalProducts: number;
    totalCategories: number;
    totalUnits: number;
    totalInventoryValue: number;
    lowStockCount: number;
    outOfStockCount: number;
  };
  categoryBreakdown: Array<{
    id: string;
    name: string;
    color: string;
    productCount: number;
    totalUnits: number;
    totalValue: number;
  }>;
  lowStockProducts: Product[];
  recentMovements: StockMovement[];
}

@Injectable()
export class DashboardService {
  constructor(
    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,
    @InjectRepository(Category)
    private readonly categoryRepo: Repository<Category>,
    @InjectRepository(StockMovement)
    private readonly movementRepo: Repository<StockMovement>,
    @Optional() private readonly redisService?: RedisService,
  ) {}

  async getSummary(options?: { bypassCache?: boolean }): Promise<DashboardSummary> {
    const cacheKey = 'dashboard:summary';
    if (!options?.bypassCache && this.redisService) {
      const cached = await this.redisService.getJson<DashboardSummary>(cacheKey);
      if (cached.hit && cached.value) {
        CacheTraceContext.record({
          status: 'HIT',
          source: 'redis',
          key: cacheKey,
          ttlRemainingSeconds: cached.ttlRemainingSeconds,
        });
        return cached.value;
      }
      if (cached.bypassReason) {
        CacheTraceContext.record({
          status: 'BYPASS',
          source: 'postgresql',
          key: cacheKey,
          bypassReason: cached.bypassReason,
        });
      }
    }

    const [totalsRaw, totalCategories, categoryRows, lowStockProducts, recentMovements] =
      await Promise.all([
        this.productRepo
          .createQueryBuilder('p')
          .select('COUNT(p.id)', 'totalProducts')
          .addSelect('COALESCE(SUM(p.quantity), 0)', 'totalUnits')
          .addSelect('COALESCE(SUM(p.price * p.quantity), 0)', 'totalInventoryValue')
          .addSelect(
            'COUNT(CASE WHEN p.quantity > 0 AND p.quantity <= p.lowStockThreshold THEN 1 END)',
            'lowStockCount',
          )
          .addSelect(
            'COUNT(CASE WHEN p.quantity = 0 THEN 1 END)',
            'outOfStockCount',
          )
          .getRawOne<{
            totalProducts: string;
            totalUnits: string;
            totalInventoryValue: string;
            lowStockCount: string;
            outOfStockCount: string;
          }>(),
        this.categoryRepo.count(),
        this.categoryRepo
          .createQueryBuilder('c')
          .leftJoin('c.products', 'p')
          .select('c.id', 'id')
          .addSelect('c.name', 'name')
          .addSelect('c.color', 'color')
          .addSelect('COUNT(p.id)', 'productCount')
          .addSelect('COALESCE(SUM(p.quantity), 0)', 'totalUnits')
          .addSelect('COALESCE(SUM(p.price * p.quantity), 0)', 'totalValue')
          .groupBy('c.id')
          .orderBy('COALESCE(SUM(p.price * p.quantity), 0)', 'DESC')
          .getRawMany<{
            id: string;
            name: string;
            color: string;
            productCount: string;
            totalUnits: string;
            totalValue: string;
          }>(),
        this.productRepo
          .createQueryBuilder('p')
          .leftJoinAndSelect('p.category', 'category')
          .where('p.quantity <= p.lowStockThreshold')
          .orderBy('p.quantity', 'ASC')
          .addOrderBy('p.name', 'ASC')
          .take(8)
          .getMany(),
        this.movementRepo.find({
          relations: ['product', 'product.category'],
          order: { createdAt: 'DESC' },
          take: 8,
        }),
      ]);

    const summary: DashboardSummary = {
      metrics: {
        totalProducts: Number(totalsRaw?.totalProducts ?? 0),
        totalCategories,
        totalUnits: Number(totalsRaw?.totalUnits ?? 0),
        totalInventoryValue:
          Math.round(Number(totalsRaw?.totalInventoryValue ?? 0) * 100) / 100,
        lowStockCount: Number(totalsRaw?.lowStockCount ?? 0),
        outOfStockCount: Number(totalsRaw?.outOfStockCount ?? 0),
      },
      categoryBreakdown: categoryRows.map((row) => ({
        id: row.id,
        name: row.name,
        color: row.color,
        productCount: Number(row.productCount),
        totalUnits: Number(row.totalUnits),
        totalValue: Math.round(Number(row.totalValue) * 100) / 100,
      })),
      lowStockProducts,
      recentMovements,
    };

    if (!options?.bypassCache && this.redisService) {
      const ttl = this.redisService.listTtlSeconds;
      const stored = await this.redisService.setJson(cacheKey, summary, ttl);
      if (!CacheTraceContext.current()?.bypassReason) {
        CacheTraceContext.record({
          status: 'MISS',
          source: 'postgresql',
          key: cacheKey,
          ttlRemainingSeconds: stored ? ttl : null,
        });
      }
    }

    return summary;
  }
}
