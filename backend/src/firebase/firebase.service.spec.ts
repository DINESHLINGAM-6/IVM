import { ConfigService } from '@nestjs/config';
import { Product } from '../products/product.entity';
import { FirebaseService } from './firebase.service';

describe('FirebaseService', () => {
  const makeConfig = (overrides: Record<string, string> = {}) =>
    ({
      get: jest.fn((key: string, defaultValue?: string) => {
        if (key in overrides) {
          return overrides[key];
        }
        return defaultValue;
      }),
    }) as unknown as ConfigService;

  const sampleProduct = {
    id: 'prod-1',
    sku: 'SKU-1',
    name: 'Keyboard',
    price: 99.5,
    quantity: 4,
    lowStockThreshold: 5,
    categoryId: 'cat-1',
    category: { name: 'Peripherals' },
    updatedAt: new Date('2026-12-17T10:00:00.000Z'),
  } as unknown as Product;

  it('reports disabled cleanly when FIREBASE_ENABLED=false and emits local SSE event', async () => {
    const service = new FirebaseService(makeConfig({ FIREBASE_ENABLED: 'false' }));
    service.onModuleInit();

    const emitted: unknown[] = [];
    const sub = service.events$.subscribe((ev) => emitted.push(ev));

    const event = await service.syncProductUpsert('STOCK_ADJUSTED', sampleProduct, {
      previousQuantity: 10,
      quantityChange: -6,
      reason: 'Order fulfillment',
    });

    sub.unsubscribe();

    expect(event.firebaseSynced).toBe(false);
    expect(event.source).toBe('backend_sse');
    expect(event.product?.stockStatus).toBe('low_stock');
    expect(emitted).toHaveLength(1);
    expect(service.getHealthSnapshot().status).toBe('disabled');
  });

  it('does not throw when Firebase RTDB write fails, preserving PostgreSQL commit', async () => {
    const service = new FirebaseService(
      makeConfig({
        FIREBASE_ENABLED: 'true',
        FIREBASE_DATABASE_URL: 'https://demo-rtdb.firebaseio.com',
      }),
    );

    const mockRef = jest.fn().mockReturnValue({
      set: jest.fn().mockRejectedValue(new Error('PERMISSION_DENIED')),
      remove: jest.fn().mockRejectedValue(new Error('NETWORK_DOWN')),
    });
    (service as unknown as { db: unknown }).db = { ref: mockRef };

    const event = await service.syncProductUpsert('PRODUCT_UPDATED', sampleProduct);
    const health = service.getHealthSnapshot();

    expect(event.firebaseSynced).toBe(false);
    expect(health.status).toBe('degraded');
    expect(health.metrics.syncFailureCount).toBe(1);
    expect(health.lastError).toContain('PERMISSION_DENIED');
  });

  it('syncs product snapshot to Firebase RTDB when connected', async () => {
    const service = new FirebaseService(
      makeConfig({
        FIREBASE_ENABLED: 'true',
        FIREBASE_DATABASE_URL: 'https://demo-rtdb.firebaseio.com',
      }),
    );

    const setMock = jest.fn().mockResolvedValue(undefined);
    const removeMock = jest.fn().mockResolvedValue(undefined);
    const mockRef = jest.fn().mockReturnValue({ set: setMock, remove: removeMock });
    (service as unknown as { db: unknown }).db = { ref: mockRef };

    const upsertEvent = await service.syncProductUpsert('PRODUCT_CREATED', sampleProduct);
    const deleteEvent = await service.syncProductDelete('prod-1', 'SKU-1', 'Keyboard');
    const health = service.getHealthSnapshot();

    expect(upsertEvent.firebaseSynced).toBe(true);
    expect(upsertEvent.source).toBe('firebase_rtdb');
    expect(deleteEvent.firebaseSynced).toBe(true);
    expect(removeMock).toHaveBeenCalledTimes(1);
    expect(health.status).toBe('connected');
    expect(health.metrics.syncSuccessCount).toBe(2);
  });
});
