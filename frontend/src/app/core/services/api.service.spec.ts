import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { requestInspectorInterceptor } from '../interceptors/request-inspector.interceptor';
import { ApiService } from './api.service';
import { RequestTraceService } from './request-trace.service';

describe('ApiService + requestInspectorInterceptor', () => {
  let api: ApiService;
  let httpMock: HttpTestingController;
  let traceService: RequestTraceService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([requestInspectorInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    api = TestBed.inject(ApiService);
    httpMock = TestBed.inject(HttpTestingController);
    traceService = TestBed.inject(RequestTraceService);
    traceService.clear();
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('records successful stock adjustment transaction trace in RequestTraceService', () => {
    let responseReceived = false;

    api
      .adjustStock('prod-1', {
        type: 'IN',
        amount: 5,
        reason: 'Restock test',
      })
      .subscribe((res) => {
        responseReceived = true;
        expect(res.product.quantity).toBe(15);
      });

    const req = httpMock.expectOne(
      'http://localhost:3000/api/products/prod-1/stock-adjustments',
    );
    expect(req.request.method).toBe('POST');
    expect(req.request.headers.has('X-Request-Id')).toBe(true);

    req.flush(
      {
        product: { id: 'prod-1', quantity: 15 },
        movement: { id: 'mov-1', quantityChange: 5 },
        transactionTrace: {
          isolationLevel: 'READ COMMITTED',
          lockMode: 'PESSIMISTIC_WRITE',
          steps: ['BEGIN', 'COMMIT'],
        },
      },
      {
        status: 201,
        statusText: 'Created',
        headers: {
          'X-Request-Id': 'req_srv123',
          'X-Response-Time-Ms': '12.4',
        },
      },
    );

    expect(responseReceived).toBe(true);
    const traces = traceService.entries();
    expect(traces.length).toBe(1);
    expect(traces[0].statusCode).toBe(201);
    expect(traces[0].requestId).toBe('req_srv123');
    expect(traces[0].pipelineSteps.some((s) => s.includes('COMMIT'))).toBe(true);
  });

  it('parses NestJS validation field errors cleanly', () => {
    api.createCategory({ name: '' }).subscribe({
      error: (err) => {
        const parsed = api.parseError(err);
        expect(parsed.statusCode).toBe(400);
        expect(parsed.fieldErrors['name']).toEqual(['Category name is required']);
      },
    });

    const req = httpMock.expectOne('http://localhost:3000/api/categories');
    req.flush(
      {
        statusCode: 400,
        error: 'Bad Request',
        message: 'Validation failed',
        details: [{ field: 'name', constraints: ['Category name is required'] }],
      },
      { status: 400, statusText: 'Bad Request' },
    );
  });
});
