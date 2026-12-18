import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Product } from '../products/product.entity';
import { FirebaseService } from '../firebase/firebase.service';
import { RedisService } from '../redis/redis.service';
import { AdjustStockDto } from './dto/adjust-stock.dto';
import { QueryMovementsDto } from './dto/query-movements.dto';
import { StockMovement, StockMovementType } from './stock-movement.entity';

export interface StockAdjustmentResult {
  product: Product;
  movement: StockMovement;
  transactionTrace: {
    isolationLevel: string;
    lockMode: string;
    steps: string[];
  };
}

export interface PaginatedMovements {
  items: StockMovement[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

@Injectable()
export class StockMovementsService {
  constructor(
    @InjectRepository(StockMovement)
    private readonly movementRepo: Repository<StockMovement>,
    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,
    private readonly dataSource: DataSource,
    @Optional() private readonly redisService?: RedisService,
    @Optional() private readonly firebaseService?: FirebaseService,
  ) {}

  async findAll(query: QueryMovementsDto): Promise<PaginatedMovements> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 25;

    const qb = this.movementRepo
      .createQueryBuilder('m')
      .leftJoinAndSelect('m.product', 'product')
      .leftJoinAndSelect('product.category', 'category');

    if (query.productId) {
      qb.andWhere('m.productId = :productId', { productId: query.productId });
    }

    if (query.type) {
      qb.andWhere('m.type = :type', { type: query.type });
    }

    if (query.search && query.search.trim().length > 0) {
      const term = `%${query.search.trim()}%`;
      qb.andWhere(
        "(m.reason ILIKE :term OR COALESCE(m.referenceCode, '') ILIKE :term OR product.name ILIKE :term OR product.sku ILIKE :term)",
        { term },
      );
    }

    qb.orderBy('m.createdAt', 'DESC')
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

  async adjustStock(
    productId: string,
    dto: AdjustStockDto,
  ): Promise<StockAdjustmentResult> {
    if (
      (dto.type === StockMovementType.IN || dto.type === StockMovementType.OUT) &&
      dto.amount < 1
    ) {
      throw new BadRequestException({
        message: 'Validation failed',
        details: [
          {
            field: 'amount',
            constraints: ['Amount must be at least 1 for IN or OUT movements'],
          },
        ],
      });
    }

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction('READ COMMITTED');

    const steps: string[] = ['BEGIN TRANSACTION (ISOLATION: READ COMMITTED)'];

    try {
      const product = await queryRunner.manager
        .createQueryBuilder(Product, 'p')
        .setLock('pessimistic_write')
        .where('p.id = :id', { id: productId })
        .getOne();

      steps.push(`SELECT * FROM products WHERE id = '${productId}' FOR UPDATE`);

      if (!product) {
        throw new NotFoundException(`Product with id "${productId}" not found.`);
      }

      const previousQuantity = product.quantity;
      let newQuantity: number;
      let quantityChange: number;

      if (dto.type === StockMovementType.IN) {
        quantityChange = dto.amount;
        newQuantity = previousQuantity + dto.amount;
      } else if (dto.type === StockMovementType.OUT) {
        quantityChange = -dto.amount;
        newQuantity = previousQuantity - dto.amount;
      } else {
        newQuantity = dto.amount;
        quantityChange = newQuantity - previousQuantity;
      }

      if (newQuantity < 0) {
        throw new ConflictException(
          `Insufficient stock for "${product.sku}" (${product.name}): available ${previousQuantity}, requested outflow ${dto.amount}. Transaction rolled back.`,
        );
      }

      if (quantityChange === 0) {
        throw new BadRequestException({
          message: 'Validation failed',
          details: [
            {
              field: 'amount',
              constraints: [
                `Target quantity (${newQuantity}) already equals current stock (${previousQuantity}).`,
              ],
            },
          ],
        });
      }

      steps.push(
        `VERIFY invariant new_quantity (${newQuantity}) >= 0 [previous: ${previousQuantity}, delta: ${quantityChange >= 0 ? '+' : ''}${quantityChange}]`,
      );

      product.quantity = newQuantity;
      await queryRunner.manager.save(Product, product);
      steps.push(
        `UPDATE products SET quantity = ${newQuantity} WHERE id = '${productId}'`,
      );

      const movement = queryRunner.manager.create(StockMovement, {
        productId,
        type: dto.type,
        quantityChange,
        previousQuantity,
        newQuantity,
        reason: dto.reason,
        referenceCode: dto.referenceCode || null,
      });

      const savedMovement = await queryRunner.manager.save(StockMovement, movement);
      steps.push(
        `INSERT INTO stock_movements (type='${dto.type}', change=${quantityChange}, prev=${previousQuantity}, next=${newQuantity})`,
      );

      await queryRunner.commitTransaction();
      steps.push('COMMIT (Durable in PostgreSQL WAL)');

      // Invalidate stale Redis product/list/dashboard caches only after PostgreSQL commit
      await this.redisService?.invalidateInventoryCaches({ productId });

      const hydratedProduct =
        (await this.productRepo.findOne({
          where: { id: productId },
          relations: ['category'],
        })) ?? product;

      await this.firebaseService?.syncProductUpsert(
        'STOCK_ADJUSTED',
        hydratedProduct,
        {
          previousQuantity,
          quantityChange,
          reason: dto.reason,
        },
      );

      return {
        product: hydratedProduct,
        movement: savedMovement,
        transactionTrace: {
          isolationLevel: 'READ COMMITTED',
          lockMode: 'PESSIMISTIC_WRITE (SELECT ... FOR UPDATE)',
          steps,
        },
      };
    } catch (error) {
      if (queryRunner.isTransactionActive) {
        await queryRunner.rollbackTransaction();
      }
      throw error;
    } finally {
      await queryRunner.release();
    }
  }
}
