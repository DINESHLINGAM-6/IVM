import {
  BadRequestException,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { RequestTraceInterceptor } from '../src/common/interceptors/request-trace.interceptor';

describe('IVM API Integration (NestJS + PostgreSQL 17)', () => {
  let app: INestApplication;
  let createdCategoryId: string;
  let createdProductId: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
        exceptionFactory: (errors) =>
          new BadRequestException({
            message: 'Validation failed',
            details: errors.map((err) => ({
              field: err.property,
              constraints: Object.values(err.constraints ?? {}),
            })),
          }),
      }),
    );
    app.useGlobalInterceptors(new RequestTraceInterceptor());
    app.useGlobalFilters(new AllExceptionsFilter());

    await app.init();
  }, 30000);

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  }, 15000);

  it('GET /api/health returns PostgreSQL connected status', async () => {
    const res = await request(app.getHttpServer()).get('/api/health').expect(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.database).toBe('connected');
    expect(res.headers['x-request-id']).toBeDefined();
    expect(res.headers['x-response-time-ms']).toBeDefined();
  });

  it('GET /api/dashboard/summary returns seeded categories and products', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/dashboard/summary')
      .expect(200);

    expect(res.body.metrics.totalCategories).toBeGreaterThanOrEqual(5);
    expect(res.body.metrics.totalProducts).toBeGreaterThanOrEqual(10);
    expect(res.body.metrics.totalInventoryValue).toBeGreaterThan(0);
  });

  it('Category CRUD + duplicate 409 + FK ON DELETE RESTRICT protection', async () => {
    const catName = `E2E-Category-${Date.now()}`;

    const created = await request(app.getHttpServer())
      .post('/api/categories')
      .send({ name: catName, description: 'Temporary E2E test category', color: '#14b8a6' })
      .expect(201);

    createdCategoryId = created.body.id;
    expect(created.body.name).toBe(catName);

    // Duplicate category name -> 409 Conflict
    await request(app.getHttpServer())
      .post('/api/categories')
      .send({ name: catName })
      .expect(409);

    // Deleting a populated seeded category -> 409 Conflict (ON DELETE RESTRICT)
    const allCats = await request(app.getHttpServer()).get('/api/categories').expect(200);
    const populated = allCats.body.find((c: { productCount: number }) => c.productCount > 0);
    expect(populated).toBeDefined();

    const restrictRes = await request(app.getHttpServer())
      .delete(`/api/categories/${populated.id}`)
      .expect(409);
    expect(restrictRes.body.message).toContain('ON DELETE RESTRICT');
  });

  it('Product CRUD + ValidationPipe 400 + quantity tamper rejection', async () => {
    // Reject invalid DTO + non-whitelisted field
    const invalidRes = await request(app.getHttpServer())
      .post('/api/products')
      .send({
        sku: '',
        name: 'A',
        price: -10,
        categoryId: 'not-a-uuid',
        rogueField: true,
      })
      .expect(400);

    expect(invalidRes.body.message).toBe('Validation failed');
    expect(Array.isArray(invalidRes.body.details)).toBe(true);

    // Create valid product with opening stock 8
    const sku = `E2E-${Date.now().toString().slice(-6)}`;
    const created = await request(app.getHttpServer())
      .post('/api/products')
      .send({
        sku,
        name: 'E2E Integration Mechanical Switch Pack',
        description: 'Testing transactional opening stock',
        price: 49.5,
        quantity: 8,
        lowStockThreshold: 3,
        categoryId: createdCategoryId,
      })
      .expect(201);

    createdProductId = created.body.id;
    expect(created.body.quantity).toBe(8);
    expect(created.body.price).toBe(49.5);

    // Verify opening stock movement was logged
    const detail = await request(app.getHttpServer())
      .get(`/api/products/${createdProductId}`)
      .expect(200);
    expect(detail.body.recentMovements.length).toBe(1);
    expect(detail.body.recentMovements[0].quantityChange).toBe(8);

    // Direct quantity overwrite via PATCH must be blocked
    await request(app.getHttpServer())
      .patch(`/api/products/${createdProductId}`)
      .send({ quantity: 999 })
      .expect(400);

    // Valid metadata PATCH
    const updated = await request(app.getHttpServer())
      .patch(`/api/products/${createdProductId}`)
      .send({ price: 54.25 })
      .expect(200);
    expect(updated.body.price).toBe(54.25);
  });

  it('Stock Adjustments enforce ACID rollback (409) and commit valid IN/OUT/ADJUSTMENT', async () => {
    // Over-deduction triggers 409 Conflict & rolls back
    await request(app.getHttpServer())
      .post(`/api/products/${createdProductId}/stock-adjustments`)
      .send({
        type: 'OUT',
        amount: 500,
        reason: 'Over-deduction test',
      })
      .expect(409);

    // Verify quantity unchanged at 8
    const afterRollback = await request(app.getHttpServer())
      .get(`/api/products/${createdProductId}`)
      .expect(200);
    expect(afterRollback.body.quantity).toBe(8);

    // Valid IN (+5 -> 13)
    const inRes = await request(app.getHttpServer())
      .post(`/api/products/${createdProductId}/stock-adjustments`)
      .send({
        type: 'IN',
        amount: 5,
        reason: 'E2E restock',
        referenceCode: 'PO-E2E-1',
      })
      .expect(201);
    expect(inRes.body.product.quantity).toBe(13);
    expect(inRes.body.transactionTrace.steps.length).toBeGreaterThanOrEqual(5);

    // Valid OUT (-3 -> 10)
    const outRes = await request(app.getHttpServer())
      .post(`/api/products/${createdProductId}/stock-adjustments`)
      .send({
        type: 'OUT',
        amount: 3,
        reason: 'E2E shipment',
      })
      .expect(201);
    expect(outRes.body.product.quantity).toBe(10);

    // Valid ADJUSTMENT (=6 -> delta -4)
    const adjRes = await request(app.getHttpServer())
      .post(`/api/products/${createdProductId}/stock-adjustments`)
      .send({
        type: 'ADJUSTMENT',
        amount: 6,
        reason: 'Cycle count adjustment',
      })
      .expect(201);
    expect(adjRes.body.product.quantity).toBe(6);
    expect(adjRes.body.movement.quantityChange).toBe(-4);
  });

  it('Cleanup deletes test product (cascade movements) and empty test category', async () => {
    await request(app.getHttpServer())
      .delete(`/api/products/${createdProductId}`)
      .expect(204);

    await request(app.getHttpServer())
      .delete(`/api/categories/${createdCategoryId}`)
      .expect(204);
  });
});
