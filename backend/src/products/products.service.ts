import { createHash } from 'crypto';
import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Category } from '../categories/category.entity';
import { FirebaseService } from '../firebase/firebase.service';
import { CacheTraceContext } from '../redis/cache-trace.context';
import { RedisService } from '../redis/redis.service';
import {
  StockMovement,
  StockMovementType,
} from '../stock-movements/stock-movement.entity';
import { CreateProductDto } from './dto/create-product.dto';
import { QueryProductsDto } from './dto/query-products.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { Product } from './product.entity';

export interface PaginatedProducts {
  items: Product[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

@Injectable()
export class ProductsService {
  constructor(
    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,
    @InjectRepository(Category)
    private readonly categoryRepo: Repository<Category>,
    @InjectRepository(StockMovement)
    private readonly movementRepo: Repository<StockMovement>,
    private readonly dataSource: DataSource,
    @Optional() private readonly redisService?: RedisService,
    @Optional() private readonly firebaseService?: FirebaseService,
  ) {}

  private buildListCacheKey(query: QueryProductsDto): string {
    const normalized = JSON.stringify({
      search: query.search?.trim() ?? '',
      categoryId: query.categoryId ?? '',
      stockStatus: query.stockStatus ?? 'all',
      sortBy: query.sortBy ?? 'updatedAt',
      sortOrder: query.sortOrder ?? 'DESC',
      page: query.page ?? 1,
      limit: query.limit ?? 20,
    });
    const hash = createHash('sha1').update(normalized).digest('hex').slice(0, 16);
    return `products:list:${hash}`;
  }

  async findAll(
    query: QueryProductsDto,
    options?: { bypassCache?: boolean },
  ): Promise<PaginatedProducts> {
    const cacheKey = this.buildListCacheKey(query);

    if (!options?.bypassCache && this.redisService) {
      const cached = await this.redisService.getJson<PaginatedProducts>(cacheKey);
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
    } else if (options?.bypassCache) {
      CacheTraceContext.record({
        status: 'BYPASS',
        source: 'postgresql',
        key: cacheKey,
        bypassReason: 'explicit_bypass',
      });
    } else if (options?.bypassCache) {
      CacheTraceContext.record({
        status: 'BYPASS',
        source: 'postgresql',
        key: cacheKey,
        bypassReason: 'explicit_bypass',
      });
    }

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const sortOrder = query.sortOrder ?? 'DESC';

    const sortColumns: Record<NonNullable<QueryProductsDto['sortBy']>, string> = {
      name: 'p.name',
      sku: 'p.sku',
      price: 'p.price',
      quantity: 'p.quantity',
      createdAt: 'p.createdAt',
      updatedAt: 'p.updatedAt',
    };
    const orderByCol = sortColumns[query.sortBy ?? 'updatedAt'];

    const qb = this.productRepo
      .createQueryBuilder('p')
      .leftJoinAndSelect('p.category', 'category');

    if (query.search && query.search.trim().length > 0) {
      const term = `%${query.search.trim()}%`;
      qb.andWhere(
        "(p.name ILIKE :term OR p.sku ILIKE :term OR COALESCE(p.description, '') ILIKE :term)",
        { term },
      );
    }

    if (query.categoryId) {
      qb.andWhere('p.categoryId = :categoryId', { categoryId: query.categoryId });
    }

    if (query.stockStatus === 'out_of_stock') {
      qb.andWhere('p.quantity = 0');
    } else if (query.stockStatus === 'low_stock') {
      qb.andWhere('p.quantity > 0 AND p.quantity <= p.lowStockThreshold');
    } else if (query.stockStatus === 'in_stock') {
      qb.andWhere('p.quantity > p.lowStockThreshold');
    }

    qb.orderBy(orderByCol, sortOrder)
      .addOrderBy('p.name', 'ASC')
      .skip((page - 1) * limit)
      .take(limit);

    const [items, total] = await qb.getManyAndCount();

    const result: PaginatedProducts = {
      items,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };

    if (!options?.bypassCache && this.redisService) {
      const ttl = this.redisService.listTtlSeconds;
      const stored = await this.redisService.setJson(cacheKey, result, ttl);
      if (!CacheTraceContext.current()?.bypassReason) {
        CacheTraceContext.record({
          status: 'MISS',
          source: 'postgresql',
          key: cacheKey,
          ttlRemainingSeconds: stored ? ttl : null,
        });
      }
    }

    return result;
  }

  async findOne(
    id: string,
    options?: { bypassCache?: boolean },
  ): Promise<Product & { recentMovements: StockMovement[] }> {
    const cacheKey = `products:item:${id}`;

    if (!options?.bypassCache && this.redisService) {
      const cached =
        await this.redisService.getJson<Product & { recentMovements: StockMovement[] }>(
          cacheKey,
        );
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
    } else if (options?.bypassCache) {
      CacheTraceContext.record({
        status: 'BYPASS',
        source: 'postgresql',
        key: cacheKey,
        bypassReason: 'explicit_bypass',
      });
    }

    const product = await this.productRepo.findOne({
      where: { id },
      relations: ['category'],
    });
    if (!product) {
      throw new NotFoundException(`Product with id "${id}" not found.`);
    }

    const recentMovements = await this.movementRepo.find({
      where: { productId: id },
      order: { createdAt: 'DESC' },
      take: 10,
    });

    const hydrated = Object.assign(product, { recentMovements });

    if (!options?.bypassCache && this.redisService) {
      const ttl = this.redisService.productTtlSeconds;
      const stored = await this.redisService.setJson(cacheKey, hydrated, ttl);
      if (!CacheTraceContext.current()?.bypassReason) {
        CacheTraceContext.record({
          status: 'MISS',
          source: 'postgresql',
          key: cacheKey,
          ttlRemainingSeconds: stored ? ttl : null,
        });
      }
    }

    return hydrated;
  }

  async create(dto: CreateProductDto): Promise<Product> {
    const category = await this.categoryRepo.findOne({
      where: { id: dto.categoryId },
    });
    if (!category) {
      throw new NotFoundException(
        `Category with id "${dto.categoryId}" does not exist.`,
      );
    }

    const initialQty = dto.quantity ?? 0;

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction('READ COMMITTED');

    try {
      const product = queryRunner.manager.create(Product, {
        sku: dto.sku,
        name: dto.name,
        description: dto.description ?? null,
        price: dto.price,
        quantity: initialQty,
        lowStockThreshold: dto.lowStockThreshold ?? 10,
        categoryId: dto.categoryId,
      });

      const savedProduct = await queryRunner.manager.save(Product, product);

      if (initialQty > 0) {
        const openingMovement = queryRunner.manager.create(StockMovement, {
          productId: savedProduct.id,
          type: StockMovementType.IN,
          quantityChange: initialQty,
          previousQuantity: 0,
          newQuantity: initialQty,
          reason: 'Initial opening stock',
          referenceCode: `INIT-${savedProduct.sku}`,
        });
        await queryRunner.manager.save(StockMovement, openingMovement);
      }

      await queryRunner.commitTransaction();

      const reloaded = await this.productRepo.findOne({
        where: { id: savedProduct.id },
        relations: ['category'],
      });
      const result = reloaded ?? savedProduct;
      await this.redisService?.invalidateInventoryCaches({
        productId: savedProduct.id,
      });
      await this.firebaseService?.syncProductUpsert('PRODUCT_CREATED', result);
      return result;
    } catch (error) {
      if (queryRunner.isTransactionActive) {
        await queryRunner.rollbackTransaction();
      }
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  async update(id: string, dto: UpdateProductDto): Promise<Product> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction('READ COMMITTED');

    try {
      // Lock the product row during metadata edits so concurrent stock adjustments
      // cannot be overwritten by a stale entity save.
      const product = await queryRunner.manager
        .createQueryBuilder(Product, 'p')
        .setLock('pessimistic_write')
        .where('p.id = :id', { id })
        .getOne();

      if (!product) {
        throw new NotFoundException(`Product with id "${id}" not found.`);
      }

      if (dto.categoryId !== undefined && dto.categoryId !== product.categoryId) {
        const category = await queryRunner.manager.findOne(Category, {
          where: { id: dto.categoryId },
        });
        if (!category) {
          throw new NotFoundException(
            `Category with id "${dto.categoryId}" does not exist.`,
          );
        }
        product.categoryId = dto.categoryId;
      }

      if (dto.sku !== undefined) {
        product.sku = dto.sku;
      }
      if (dto.name !== undefined) {
        product.name = dto.name;
      }
      if (dto.description !== undefined) {
        product.description = dto.description;
      }
      if (dto.price !== undefined) {
        product.price = dto.price;
      }
      if (dto.lowStockThreshold !== undefined) {
        product.lowStockThreshold = dto.lowStockThreshold;
      }

      await queryRunner.manager.save(Product, product);
      await queryRunner.commitTransaction();

      const updated = await this.productRepo.findOne({
        where: { id },
        relations: ['category'],
      });
      const result = updated ?? product;
      await this.redisService?.invalidateInventoryCaches({ productId: id });
      await this.firebaseService?.syncProductUpsert('PRODUCT_UPDATED', result);
      return result;
    } catch (error) {
      if (queryRunner.isTransactionActive) {
        await queryRunner.rollbackTransaction();
      }
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  async remove(id: string): Promise<void> {
    const result = await this.productRepo.delete({ id });
    if (!result.affected) {
      throw new NotFoundException(`Product with id "${id}" not found.`);
    }
    await this.redisService?.invalidateInventoryCaches({ productId: id });
    await this.firebaseService?.syncProductDelete(id);
  }
}
