import { NotFoundException } from '@nestjs/common';
import { StockMovement, StockMovementType } from '../stock-movements/stock-movement.entity';
import { Product } from './product.entity';
import { ProductsService } from './products.service';

describe('ProductsService', () => {
  const makeQueryRunner = (
    product: Partial<Product> | null,
    category: { id: string } | null = { id: 'cat-2' },
  ) => {
    const qb = {
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(product),
    };

    const manager = {
      createQueryBuilder: jest.fn().mockReturnValue(qb),
      findOne: jest.fn().mockResolvedValue(category),
      create: jest.fn().mockImplementation((_entity, obj) => obj),
      save: jest.fn().mockImplementation(async (_entity, obj) => ({
        id: obj.id ?? 'prod-1',
        ...obj,
      })),
    };

    const qr = {
      connect: jest.fn().mockResolvedValue(undefined),
      startTransaction: jest.fn().mockResolvedValue(undefined),
      commitTransaction: jest.fn().mockResolvedValue(undefined),
      rollbackTransaction: jest.fn().mockResolvedValue(undefined),
      release: jest.fn().mockResolvedValue(undefined),
      isTransactionActive: true,
      manager,
      qb,
    };

    return qr;
  };

  it('creates product and opening stock movement inside one ACID transaction', async () => {
    const qr = makeQueryRunner(null);
    const dataSource = { createQueryRunner: jest.fn().mockReturnValue(qr) } as any;
    const categoryRepo = {
      findOne: jest.fn().mockResolvedValue({ id: 'cat-1', name: 'Peripherals' }),
    } as any;
    const productRepo = {
      findOne: jest.fn().mockResolvedValue({
        id: 'prod-1',
        sku: 'SKU-NEW',
        quantity: 12,
      }),
    } as any;

    const service = new ProductsService(
      productRepo,
      categoryRepo,
      {} as any,
      dataSource,
    );

    const created = await service.create({
      sku: 'SKU-NEW',
      name: 'Mechanical Keyboard',
      price: 129,
      quantity: 12,
      categoryId: 'cat-1',
    });

    expect(qr.startTransaction).toHaveBeenCalledWith('READ COMMITTED');
    expect(qr.manager.save).toHaveBeenCalledTimes(2);
    expect(qr.manager.create).toHaveBeenCalledWith(
      StockMovement,
      expect.objectContaining({
        type: StockMovementType.IN,
        quantityChange: 12,
        previousQuantity: 0,
        newQuantity: 12,
      }),
    );
    expect(qr.commitTransaction).toHaveBeenCalledTimes(1);
    expect(qr.release).toHaveBeenCalledTimes(1);
    expect(created.id).toBe('prod-1');
  });

  it('updates product metadata using FOR UPDATE row lock inside a transaction', async () => {
    const existing: Partial<Product> = {
      id: 'prod-1',
      sku: 'SKU-1',
      name: 'Old Name',
      description: null,
      price: 50,
      quantity: 20,
      lowStockThreshold: 5,
      categoryId: 'cat-1',
    };
    const qr = makeQueryRunner(existing);
    const dataSource = { createQueryRunner: jest.fn().mockReturnValue(qr) } as any;
    const productRepo = {
      findOne: jest.fn().mockResolvedValue({ ...existing, name: 'New Name', price: 65 }),
    } as any;

    const service = new ProductsService(
      productRepo,
      {} as any,
      {} as any,
      dataSource,
    );

    const updated = await service.update('prod-1', {
      name: 'New Name',
      price: 65,
    });

    expect(qr.startTransaction).toHaveBeenCalledWith('READ COMMITTED');
    expect(qr.qb.setLock).toHaveBeenCalledWith('pessimistic_write');
    expect(qr.manager.save).toHaveBeenCalledWith(
      Product,
      expect.objectContaining({
        id: 'prod-1',
        name: 'New Name',
        price: 65,
        quantity: 20,
      }),
    );
    expect(qr.commitTransaction).toHaveBeenCalledTimes(1);
    expect(qr.release).toHaveBeenCalledTimes(1);
    expect(updated.name).toBe('New Name');
  });

  it('rolls back update transaction when target category does not exist', async () => {
    const existing: Partial<Product> = {
      id: 'prod-1',
      categoryId: 'cat-1',
    };
    const qr = makeQueryRunner(existing, null);
    const dataSource = { createQueryRunner: jest.fn().mockReturnValue(qr) } as any;

    const service = new ProductsService(
      {} as any,
      {} as any,
      {} as any,
      dataSource,
    );

    await expect(
      service.update('prod-1', { categoryId: 'missing-cat' }),
    ).rejects.toThrow(NotFoundException);

    expect(qr.rollbackTransaction).toHaveBeenCalledTimes(1);
    expect(qr.commitTransaction).not.toHaveBeenCalled();
    expect(qr.release).toHaveBeenCalledTimes(1);
  });

  it('throws NotFoundException when deleting a nonexistent product', async () => {
    const productRepo = {
      delete: jest.fn().mockResolvedValue({ affected: 0 }),
    } as any;

    const service = new ProductsService(
      productRepo,
      {} as any,
      {} as any,
      {} as any,
    );

    await expect(service.remove('missing-id')).rejects.toThrow(NotFoundException);
  });

  it('serves findOne from Redis on cache hit without querying PostgreSQL', async () => {
    const cachedProduct = {
      id: 'prod-1',
      sku: 'SKU-1',
      name: 'Cached Keyboard',
      recentMovements: [],
    };
    const productRepo = { findOne: jest.fn() } as any;
    const movementRepo = { find: jest.fn() } as any;
    const redisService = {
      getJson: jest.fn().mockResolvedValue({
        hit: true,
        value: cachedProduct,
        ttlRemainingSeconds: 55,
      }),
      setJson: jest.fn(),
    } as any;

    const service = new ProductsService(
      productRepo,
      {} as any,
      movementRepo,
      {} as any,
      redisService,
    );

    const result = await service.findOne('prod-1');

    expect(result).toEqual(cachedProduct);
    expect(productRepo.findOne).not.toHaveBeenCalled();
    expect(movementRepo.find).not.toHaveBeenCalled();
  });

  it('populates Redis on cache miss and invalidates + syncs Firebase on update', async () => {
    const dbProduct: Partial<Product> = {
      id: 'prod-1',
      sku: 'SKU-1',
      name: 'Mouse',
      price: 45,
      quantity: 10,
      lowStockThreshold: 5,
      categoryId: 'cat-1',
    };
    const qr = makeQueryRunner(dbProduct);
    const dataSource = { createQueryRunner: jest.fn().mockReturnValue(qr) } as any;
    const productRepo = {
      findOne: jest.fn().mockResolvedValue(dbProduct),
    } as any;
    const movementRepo = {
      find: jest.fn().mockResolvedValue([]),
    } as any;
    const redisService = {
      productTtlSeconds: 60,
      getJson: jest.fn().mockResolvedValue({ hit: false }),
      setJson: jest.fn().mockResolvedValue(true),
      invalidateInventoryCaches: jest.fn().mockResolvedValue(undefined),
    } as any;
    const firebaseService = {
      syncProductUpsert: jest.fn().mockResolvedValue({ firebaseSynced: true }),
    } as any;

    const service = new ProductsService(
      productRepo,
      {} as any,
      movementRepo,
      dataSource,
      redisService,
      firebaseService,
    );

    const fetched = await service.findOne('prod-1');
    expect(fetched.sku).toBe('SKU-1');
    expect(redisService.setJson).toHaveBeenCalledWith(
      'products:item:prod-1',
      expect.objectContaining({ sku: 'SKU-1' }),
      60,
    );

    await service.update('prod-1', { price: 55 });
    expect(redisService.invalidateInventoryCaches).toHaveBeenCalledWith({
      productId: 'prod-1',
    });
    expect(firebaseService.syncProductUpsert).toHaveBeenCalledWith(
      'PRODUCT_UPDATED',
      expect.objectContaining({ id: 'prod-1' }),
    );
  });
});
