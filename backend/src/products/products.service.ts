import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Category } from '../categories/category.entity';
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
  ) {}

  async findAll(query: QueryProductsDto): Promise<PaginatedProducts> {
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

    return {
      items,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async findOne(id: string): Promise<Product & { recentMovements: StockMovement[] }> {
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

    return Object.assign(product, { recentMovements });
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
      return reloaded ?? savedProduct;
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
    const product = await this.productRepo.findOne({ where: { id } });
    if (!product) {
      throw new NotFoundException(`Product with id "${id}" not found.`);
    }

    if (dto.categoryId !== undefined && dto.categoryId !== product.categoryId) {
      const category = await this.categoryRepo.findOne({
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

    await this.productRepo.save(product);

    const updated = await this.productRepo.findOne({
      where: { id },
      relations: ['category'],
    });
    return updated ?? product;
  }

  async remove(id: string): Promise<void> {
    const product = await this.productRepo.findOne({ where: { id } });
    if (!product) {
      throw new NotFoundException(`Product with id "${id}" not found.`);
    }
    await this.productRepo.remove(product);
  }
}
