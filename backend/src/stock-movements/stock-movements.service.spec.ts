import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { StockMovementType } from './stock-movement.entity';
import { StockMovementsService } from './stock-movements.service';

describe('StockMovementsService', () => {
  const makeQueryRunner = (product: { id: string; sku: string; name: string; quantity: number } | null) => {
    const qb = {
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(product),
    };

    const manager = {
      createQueryBuilder: jest.fn().mockReturnValue(qb),
      save: jest.fn().mockImplementation(async (_entity, obj) => ({
        id: 'mov-1',
        ...obj,
      })),
      create: jest.fn().mockImplementation((_entity, obj) => obj),
    };

    const qr = {
      connect: jest.fn().mockResolvedValue(undefined),
      startTransaction: jest.fn().mockResolvedValue(undefined),
      commitTransaction: jest.fn().mockResolvedValue(undefined),
      rollbackTransaction: jest.fn().mockResolvedValue(undefined),
      release: jest.fn().mockResolvedValue(undefined),
      isTransactionActive: true,
      manager,
    };

    return qr;
  };

  it('commits IN stock adjustment atomically with FOR UPDATE lock', async () => {
    const product = { id: 'p-1', sku: 'SKU-1', name: 'Keyboard', quantity: 10 };
    const qr = makeQueryRunner(product);
    const dataSource = { createQueryRunner: jest.fn().mockReturnValue(qr) } as any;
    const productRepo = {
      findOne: jest.fn().mockResolvedValue({ ...product, quantity: 15 }),
    } as any;
    const movementRepo = {} as any;

    const service = new StockMovementsService(movementRepo, productRepo, dataSource);
    const result = await service.adjustStock('p-1', {
      type: StockMovementType.IN,
      amount: 5,
      reason: 'Supplier delivery',
      referenceCode: 'PO-101',
    });

    expect(qr.startTransaction).toHaveBeenCalledWith('READ COMMITTED');
    expect(qr.commitTransaction).toHaveBeenCalledTimes(1);
    expect(qr.rollbackTransaction).not.toHaveBeenCalled();
    expect(qr.release).toHaveBeenCalledTimes(1);
    expect(result.product.quantity).toBe(15);
    expect(result.movement.quantityChange).toBe(5);
    expect(result.movement.previousQuantity).toBe(10);
    expect(result.movement.newQuantity).toBe(15);
    expect(result.transactionTrace.steps).toContain('COMMIT (Durable in PostgreSQL WAL)');
  });

  it('rolls back transaction and throws ConflictException when OUT exceeds available stock', async () => {
    const product = { id: 'p-1', sku: 'SKU-1', name: 'Keyboard', quantity: 3 };
    const qr = makeQueryRunner(product);
    const dataSource = { createQueryRunner: jest.fn().mockReturnValue(qr) } as any;
    const service = new StockMovementsService({} as any, {} as any, dataSource);

    await expect(
      service.adjustStock('p-1', {
        type: StockMovementType.OUT,
        amount: 5,
        reason: 'Customer order',
      }),
    ).rejects.toThrow(ConflictException);

    expect(qr.rollbackTransaction).toHaveBeenCalledTimes(1);
    expect(qr.commitTransaction).not.toHaveBeenCalled();
    expect(qr.release).toHaveBeenCalledTimes(1);
  });

  it('rolls back transaction and throws NotFoundException when product is missing', async () => {
    const qr = makeQueryRunner(null);
    const dataSource = { createQueryRunner: jest.fn().mockReturnValue(qr) } as any;
    const service = new StockMovementsService({} as any, {} as any, dataSource);

    await expect(
      service.adjustStock('missing-id', {
        type: StockMovementType.IN,
        amount: 2,
        reason: 'Restock',
      }),
    ).rejects.toThrow(NotFoundException);

    expect(qr.rollbackTransaction).toHaveBeenCalledTimes(1);
    expect(qr.release).toHaveBeenCalledTimes(1);
  });

  it('rejects amount=0 for IN/OUT before opening transaction', async () => {
    const dataSource = { createQueryRunner: jest.fn() } as any;
    const service = new StockMovementsService({} as any, {} as any, dataSource);

    await expect(
      service.adjustStock('p-1', {
        type: StockMovementType.OUT,
        amount: 0,
        reason: 'Zero test',
      }),
    ).rejects.toThrow(BadRequestException);

    expect(dataSource.createQueryRunner).not.toHaveBeenCalled();
  });

  it('supports ADJUSTMENT cycle count to 0 and records negative delta', async () => {
    const product = { id: 'p-1', sku: 'SKU-1', name: 'Keyboard', quantity: 4 };
    const qr = makeQueryRunner(product);
    const dataSource = { createQueryRunner: jest.fn().mockReturnValue(qr) } as any;
    const productRepo = {
      findOne: jest.fn().mockResolvedValue({ ...product, quantity: 0 }),
    } as any;

    const service = new StockMovementsService({} as any, productRepo, dataSource);
    const result = await service.adjustStock('p-1', {
      type: StockMovementType.ADJUSTMENT,
      amount: 0,
      reason: 'Cycle count found 0 damaged units',
    });

    expect(result.movement.quantityChange).toBe(-4);
    expect(result.movement.newQuantity).toBe(0);
    expect(qr.commitTransaction).toHaveBeenCalledTimes(1);
  });
});
