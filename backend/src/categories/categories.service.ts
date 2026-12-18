import {
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Product } from '../products/product.entity';
import { CacheTraceContext } from '../redis/cache-trace.context';
import { RedisService } from '../redis/redis.service';
import { Category } from './category.entity';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';

export interface CategoryWithStats {
  id: string;
  name: string;
  description: string | null;
  color: string;
  createdAt: Date;
  updatedAt: Date;
  productCount: number;
  totalUnits: number;
  totalValue: number;
}

@Injectable()
export class CategoriesService {
  constructor(
    @InjectRepository(Category)
    private readonly categoryRepo: Repository<Category>,
    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,
    @Optional() private readonly redisService?: RedisService,
  ) {}

  async findAll(): Promise<CategoryWithStats[]> {
    const cacheKey = 'categories:list';
    if (this.redisService) {
      const cached = await this.redisService.getJson<CategoryWithStats[]>(cacheKey);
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

    const rows = await this.categoryRepo
      .createQueryBuilder('c')
      .leftJoin('c.products', 'p')
      .select('c.id', 'id')
      .addSelect('c.name', 'name')
      .addSelect('c.description', 'description')
      .addSelect('c.color', 'color')
      .addSelect('c.createdAt', 'createdAt')
      .addSelect('c.updatedAt', 'updatedAt')
      .addSelect('COUNT(p.id)', 'productCount')
      .addSelect('COALESCE(SUM(p.quantity), 0)', 'totalUnits')
      .addSelect('COALESCE(SUM(p.price * p.quantity), 0)', 'totalValue')
      .groupBy('c.id')
      .orderBy('c.name', 'ASC')
      .getRawMany<{
        id: string;
        name: string;
        description: string | null;
        color: string;
        createdAt: Date;
        updatedAt: Date;
        productCount: string;
        totalUnits: string;
        totalValue: string;
      }>();

    const mapped = rows.map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      color: row.color,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      productCount: Number(row.productCount),
      totalUnits: Number(row.totalUnits),
      totalValue: Math.round(Number(row.totalValue) * 100) / 100,
    }));

    if (this.redisService) {
      const ttl = this.redisService.listTtlSeconds;
      const stored = await this.redisService.setJson(cacheKey, mapped, ttl);
      if (!CacheTraceContext.current()?.bypassReason) {
        CacheTraceContext.record({
          status: 'MISS',
          source: 'postgresql',
          key: cacheKey,
          ttlRemainingSeconds: stored ? ttl : null,
        });
      }
    }

    return mapped;
  }

  async findOne(id: string): Promise<CategoryWithStats> {
    const all = await this.findAll();
    const match = all.find((item) => item.id === id);
    if (!match) {
      throw new NotFoundException(`Category with id "${id}" not found.`);
    }
    return match;
  }

  async create(dto: CreateCategoryDto): Promise<CategoryWithStats> {
    const category = this.categoryRepo.create({
      name: dto.name,
      description: dto.description ?? null,
      color: dto.color ?? '#6366f1',
    });
    const saved = await this.categoryRepo.save(category);
    await this.redisService?.invalidateInventoryCaches({ includeAllProducts: true });
    return this.findOne(saved.id);
  }

  async update(id: string, dto: UpdateCategoryDto): Promise<CategoryWithStats> {
    const category = await this.categoryRepo.findOne({ where: { id } });
    if (!category) {
      throw new NotFoundException(`Category with id "${id}" not found.`);
    }

    if (dto.name !== undefined) {
      category.name = dto.name;
    }
    if (dto.description !== undefined) {
      category.description = dto.description;
    }
    if (dto.color !== undefined) {
      category.color = dto.color;
    }

    await this.categoryRepo.save(category);
    await this.redisService?.invalidateInventoryCaches({ includeAllProducts: true });
    return this.findOne(id);
  }

  async remove(id: string): Promise<void> {
    const category = await this.categoryRepo.findOne({ where: { id } });
    if (!category) {
      throw new NotFoundException(`Category with id "${id}" not found.`);
    }

    const linkedProducts = await this.productRepo.count({
      where: { categoryId: id },
    });

    if (linkedProducts > 0) {
      throw new ConflictException(
        `Cannot delete category "${category.name}" because ${linkedProducts} product(s) still reference it (Foreign Key ON DELETE RESTRICT). Reassign or delete those products first.`,
      );
    }

    await this.categoryRepo.remove(category);
    await this.redisService?.invalidateInventoryCaches({ includeAllProducts: true });
  }
}
