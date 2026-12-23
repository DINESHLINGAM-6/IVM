import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import {
  AdjustStockRequest,
  ApiErrorPayload,
  CacheBenchmarkResult,
  Category,
  CreateCategoryRequest,
  CreateOrderRequest,
  CreateProductRequest,
  DashboardSummary,
  DeadLetterEventRecord,
  EventsOverview,
  FirebaseHealthSnapshot,
  HealthStatus,
  Order,
  OrderNotificationRecord,
  OutboxEventRecord,
  PaginatedMovements,
  PaginatedOrders,
  PaginatedProducts,
  ProcessedEventRecord,
  Product,
  ProductQueryParams,
  RedisHealthSnapshot,
  StockAdjustmentResponse,
  StockMovementType,
  UpdateCategoryRequest,
  UpdateProductRequest,
} from '../models/inventory.models';

export interface ParsedApiError {
  statusCode: number;
  message: string;
  fieldErrors: Record<string, string[]>;
  requestId?: string;
}

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  readonly baseUrl = 'http://localhost:3000/api';

  checkHealth(): Observable<HealthStatus> {
    return this.http.get<HealthStatus>(`${this.baseUrl}/health`);
  }

  getCacheStats(): Observable<RedisHealthSnapshot> {
    return this.http.get<RedisHealthSnapshot>(`${this.baseUrl}/cache/stats`);
  }

  invalidateCache(): Observable<{ invalidated: boolean; redisAvailable: boolean; timestamp: string }> {
    return this.http.post<{ invalidated: boolean; redisAvailable: boolean; timestamp: string }>(
      `${this.baseUrl}/cache/invalidate`,
      {},
    );
  }

  runCacheBenchmark(productId?: string): Observable<CacheBenchmarkResult> {
    let params = new HttpParams();
    if (productId) params = params.set('productId', productId);
    return this.http.get<CacheBenchmarkResult>(`${this.baseUrl}/cache/benchmark`, {
      params,
    });
  }

  getRealtimeStatus(): Observable<FirebaseHealthSnapshot & { streamPath: string }> {
    return this.http.get<FirebaseHealthSnapshot & { streamPath: string }>(
      `${this.baseUrl}/realtime/status`,
    );
  }

  getDashboardSummary(): Observable<DashboardSummary> {
    return this.http.get<DashboardSummary>(`${this.baseUrl}/dashboard/summary`);
  }

  // --- Categories ---
  getCategories(): Observable<Category[]> {
    return this.http.get<Category[]>(`${this.baseUrl}/categories`);
  }

  createCategory(payload: CreateCategoryRequest): Observable<Category> {
    return this.http.post<Category>(`${this.baseUrl}/categories`, payload);
  }

  updateCategory(id: string, payload: UpdateCategoryRequest): Observable<Category> {
    return this.http.patch<Category>(`${this.baseUrl}/categories/${id}`, payload);
  }

  deleteCategory(id: string): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/categories/${id}`);
  }

  // --- Products ---
  getProducts(query: ProductQueryParams = {}): Observable<PaginatedProducts> {
    let params = new HttpParams();
    if (query.search?.trim()) params = params.set('search', query.search.trim());
    if (query.categoryId) params = params.set('categoryId', query.categoryId);
    if (query.stockStatus && query.stockStatus !== 'all') {
      params = params.set('stockStatus', query.stockStatus);
    }
    if (query.sortBy) params = params.set('sortBy', query.sortBy);
    if (query.sortOrder) params = params.set('sortOrder', query.sortOrder);
    if (query.page) params = params.set('page', String(query.page));
    if (query.limit) params = params.set('limit', String(query.limit));

    return this.http.get<PaginatedProducts>(`${this.baseUrl}/products`, { params });
  }

  getProduct(id: string): Observable<Product> {
    return this.http.get<Product>(`${this.baseUrl}/products/${id}`);
  }

  createProduct(payload: CreateProductRequest): Observable<Product> {
    return this.http.post<Product>(`${this.baseUrl}/products`, payload);
  }

  updateProduct(id: string, payload: UpdateProductRequest): Observable<Product> {
    return this.http.patch<Product>(`${this.baseUrl}/products/${id}`, payload);
  }

  deleteProduct(id: string): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/products/${id}`);
  }

  // --- Stock Adjustments & Movements ---
  adjustStock(
    productId: string,
    payload: AdjustStockRequest,
  ): Observable<StockAdjustmentResponse> {
    return this.http.post<StockAdjustmentResponse>(
      `${this.baseUrl}/products/${productId}/stock-adjustments`,
      payload,
    );
  }

  getStockMovements(paramsObj: {
    productId?: string;
    type?: StockMovementType | '';
    search?: string;
    page?: number;
    limit?: number;
  } = {}): Observable<PaginatedMovements> {
    let params = new HttpParams();
    if (paramsObj.productId) params = params.set('productId', paramsObj.productId);
    if (paramsObj.type) params = params.set('type', paramsObj.type);
    if (paramsObj.search?.trim()) params = params.set('search', paramsObj.search.trim());
    if (paramsObj.page) params = params.set('page', String(paramsObj.page));
    if (paramsObj.limit) params = params.set('limit', String(paramsObj.limit));

    return this.http.get<PaginatedMovements>(`${this.baseUrl}/stock-movements`, {
      params,
    });
  }

  // --- Orders & Event-Driven Pipeline (Day 4) ---
  getOrders(paramsObj: { search?: string; status?: string; page?: number; limit?: number } = {}): Observable<PaginatedOrders> {
    let params = new HttpParams();
    if (paramsObj.search?.trim()) params = params.set('search', paramsObj.search.trim());
    if (paramsObj.status) params = params.set('status', paramsObj.status);
    if (paramsObj.page) params = params.set('page', String(paramsObj.page));
    if (paramsObj.limit) params = params.set('limit', String(paramsObj.limit));
    return this.http.get<PaginatedOrders>(`${this.baseUrl}/orders`, { params });
  }

  getOrder(id: string): Observable<Order & { outboxEvents: OutboxEventRecord[]; notifications: OrderNotificationRecord[] }> {
    return this.http.get<Order & { outboxEvents: OutboxEventRecord[]; notifications: OrderNotificationRecord[] }>(
      `${this.baseUrl}/orders/${id}`,
    );
  }

  createOrder(payload: CreateOrderRequest): Observable<{
    order: Order;
    outboxEvent: { id: string; eventType: string; routingKey: string; status: string };
  }> {
    return this.http.post<{
      order: Order;
      outboxEvent: { id: string; eventType: string; routingKey: string; status: string };
    }>(`${this.baseUrl}/orders`, payload);
  }

  cancelOrder(id: string): Observable<Order> {
    return this.http.post<Order>(`${this.baseUrl}/orders/${id}/cancel`, {});
  }

  getEventsOverview(): Observable<EventsOverview> {
    return this.http.get<EventsOverview>(`${this.baseUrl}/events/overview`);
  }

  getOutboxEvents(): Observable<OutboxEventRecord[]> {
    return this.http.get<OutboxEventRecord[]>(`${this.baseUrl}/events/outbox`);
  }

  getProcessedEvents(): Observable<ProcessedEventRecord[]> {
    return this.http.get<ProcessedEventRecord[]>(`${this.baseUrl}/events/processed`);
  }

  getDlqEvents(): Observable<DeadLetterEventRecord[]> {
    return this.http.get<DeadLetterEventRecord[]>(`${this.baseUrl}/events/dlq`);
  }

  dispatchOutbox(): Observable<{ claimed: number; published: number; failed: number }> {
    return this.http.post<{ claimed: number; published: number; failed: number }>(
      `${this.baseUrl}/events/outbox/dispatch`,
      {},
    );
  }

  replayOutboxEvent(id: string): Observable<{ replayed: boolean; eventId: string; message: string }> {
    return this.http.post<{ replayed: boolean; eventId: string; message: string }>(
      `${this.baseUrl}/events/outbox/${id}/replay`,
      {},
    );
  }

  requeueDlqEvent(id: string): Observable<{ requeued: boolean; id: string; targetQueue: string }> {
    return this.http.post<{ requeued: boolean; id: string; targetQueue: string }>(
      `${this.baseUrl}/events/dlq/${id}/requeue`,
      {},
    );
  }

  toggleConsumerState(
    consumer: 'inventory' | 'notification',
    paused: boolean,
  ): Observable<{ consumerName: string; paused: boolean; active: boolean }> {
    return this.http.post<{ consumerName: string; paused: boolean; active: boolean }>(
      `${this.baseUrl}/events/consumers/${consumer}/state`,
      { paused },
    );
  }

  getNotifications(): Observable<OrderNotificationRecord[]> {
    return this.http.get<OrderNotificationRecord[]>(`${this.baseUrl}/notifications`);
  }

  getNotificationFailureMode(): Observable<{ simulateFailure: boolean }> {
    return this.http.get<{ simulateFailure: boolean }>(
      `${this.baseUrl}/notifications/failure-mode`,
    );
  }

  setNotificationFailureMode(enabled: boolean): Observable<{ simulateFailure: boolean }> {
    return this.http.post<{ simulateFailure: boolean }>(
      `${this.baseUrl}/notifications/failure-mode`,
      { enabled },
    );
  }

  /**
   * Direct raw request helper used by the Live Architecture Inspector
   * so users can run guardrail demos (e.g., invalid DTO -> 400, quantity patch -> 400).
   */
  sendDemoRequest(
    method: 'POST' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
  ): Observable<unknown> {
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    const url = `${this.baseUrl}${cleanPath}`;
    if (method === 'POST') return this.http.post(url, body);
    if (method === 'PATCH') return this.http.patch(url, body);
    return this.http.delete(url);
  }

  parseError(err: unknown): ParsedApiError {
    if (!(err instanceof HttpErrorResponse)) {
      return {
        statusCode: 500,
        message: 'Unexpected client error occurred.',
        fieldErrors: {},
      };
    }

    if (err.status === 0) {
      return {
        statusCode: 0,
        message:
          'Cannot reach NestJS API at http://localhost:3000/api. Ensure the backend server is running.',
        fieldErrors: {},
      };
    }

    const payload = (err.error ?? {}) as Partial<ApiErrorPayload>;
    const fieldErrors: Record<string, string[]> = {};
    if (Array.isArray(payload.details)) {
      for (const item of payload.details) {
        if (item.field) {
          fieldErrors[item.field] = item.constraints ?? [];
        }
      }
    }

    return {
      statusCode: payload.statusCode ?? err.status,
      message: payload.message ?? err.message ?? 'Request failed',
      fieldErrors,
      requestId: payload.requestId,
    };
  }
}
