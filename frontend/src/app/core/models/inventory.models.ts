export type StockMovementType = 'IN' | 'OUT' | 'ADJUSTMENT';
export type StockStatusFilter = 'all' | 'in_stock' | 'low_stock' | 'out_of_stock';

export interface Category {
  id: string;
  name: string;
  description: string | null;
  color: string;
  createdAt: string;
  updatedAt: string;
  productCount: number;
  totalUnits: number;
  totalValue: number;
}

export interface CreateCategoryRequest {
  name: string;
  description?: string;
  color?: string;
}

export interface UpdateCategoryRequest {
  name?: string;
  description?: string;
  color?: string;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  description: string | null;
  price: number;
  quantity: number;
  lowStockThreshold: number;
  categoryId: string;
  category?: Category;
  recentMovements?: StockMovement[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateProductRequest {
  sku: string;
  name: string;
  description?: string;
  price: number;
  quantity?: number;
  lowStockThreshold?: number;
  categoryId: string;
}

export interface UpdateProductRequest {
  sku?: string;
  name?: string;
  description?: string;
  price?: number;
  lowStockThreshold?: number;
  categoryId?: string;
}

export interface ProductQueryParams {
  search?: string;
  categoryId?: string;
  stockStatus?: StockStatusFilter;
  sortBy?: 'name' | 'sku' | 'price' | 'quantity' | 'updatedAt' | 'createdAt';
  sortOrder?: 'ASC' | 'DESC';
  page?: number;
  limit?: number;
}

export interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface PaginatedProducts {
  items: Product[];
  meta: PaginationMeta;
}

export interface StockMovement {
  id: string;
  productId: string;
  product?: Product;
  type: StockMovementType;
  quantityChange: number;
  previousQuantity: number;
  newQuantity: number;
  reason: string;
  referenceCode: string | null;
  createdAt: string;
}

export interface AdjustStockRequest {
  type: StockMovementType;
  amount: number;
  reason: string;
  referenceCode?: string;
}

export interface StockAdjustmentResponse {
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
  meta: PaginationMeta;
}

export interface DashboardSummary {
  metrics: {
    totalProducts: number;
    totalCategories: number;
    totalUnits: number;
    totalInventoryValue: number;
    lowStockCount: number;
    outOfStockCount: number;
  };
  categoryBreakdown: Array<{
    id: string;
    name: string;
    color: string;
    productCount: number;
    totalUnits: number;
    totalValue: number;
  }>;
  lowStockProducts: Product[];
  recentMovements: StockMovement[];
}

export interface RedisHealthSnapshot {
  enabled: boolean;
  status: 'connected' | 'disconnected' | 'disabled';
  host: string;
  port: number;
  latencyMs: number | null;
  lastError: string | null;
  defaultProductTtlSeconds: number;
  defaultListTtlSeconds: number;
  metrics: {
    hits: number;
    misses: number;
    hitRatePercent: number;
    invalidations: number;
    errors: number;
  };
}

export interface FirebaseHealthSnapshot {
  enabled: boolean;
  status: 'connected' | 'unconfigured' | 'degraded' | 'disabled';
  databaseUrl: string | null;
  emulatorHost: string | null;
  lastError: string | null;
  lastSyncAt: string | null;
  metrics: {
    syncSuccessCount: number;
    syncFailureCount: number;
  };
}

export interface HealthStatus {
  status: string;
  database: string;
  driver: string;
  postgresql?: {
    status: string;
    latencyMs: number;
    error: string | null;
    pool?: {
      max: number | null;
      min: number | null;
      totalCount: number;
      idleCount: number;
      waitingCount: number;
    };
  };
  redis?: RedisHealthSnapshot;
  firebase?: FirebaseHealthSnapshot;
  rabbitmq?: RabbitMqHealthSnapshot;
  uptimeSeconds: number;
  timestamp: string;
}

export type OrderStatus = 'PENDING' | 'CONFIRMED' | 'INSUFFICIENT_STOCK' | 'CANCELLED';
export type OrderInventoryStatus = 'PENDING' | 'RESERVED' | 'FAILED';
export type OrderNotificationStatus = 'PENDING' | 'SENT' | 'FAILED';

export interface OrderItem {
  id: string;
  orderId: string;
  productId: string;
  productSku: string;
  productName: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface Order {
  id: string;
  orderNumber: string;
  customerName: string;
  customerEmail: string;
  status: OrderStatus;
  inventoryStatus: OrderInventoryStatus;
  notificationStatus: OrderNotificationStatus;
  totalAmount: number;
  notes: string | null;
  failureReason: string | null;
  items: OrderItem[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateOrderRequest {
  customerName: string;
  customerEmail: string;
  notes?: string;
  items: Array<{ productId: string; quantity: number }>;
}

export interface PaginatedOrders {
  items: Order[];
  meta: PaginationMeta;
}

export interface OutboxEventRecord {
  id: string;
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  routingKey: string;
  status: 'PENDING' | 'PUBLISHED' | 'FAILED';
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  publishedAt: string | null;
  createdAt: string;
}

export interface ProcessedEventRecord {
  id: string;
  consumerName: string;
  eventId: string;
  eventType: string;
  routingKey: string;
  outcome: string;
  processedAt: string;
}

export interface OrderNotificationRecord {
  id: string;
  orderId: string;
  eventId: string;
  recipientEmail: string;
  recipientName: string;
  notificationType: 'ORDER_CONFIRMATION' | 'ORDER_FAILED_ALERT';
  subject: string;
  message: string;
  status: 'SENT' | 'FAILED';
  attemptCount: number;
  createdAt: string;
}

export interface DeadLetterEventRecord {
  id: string;
  eventId: string;
  queueName: string;
  consumerName: string;
  eventType: string;
  routingKey: string;
  errorMessage: string;
  retryCount: number;
  status: 'DEAD' | 'REQUEUED' | 'RESOLVED';
  failedAt: string;
  requeuedAt: string | null;
}

export interface RabbitMqHealthSnapshot {
  enabled: boolean;
  status: 'connected' | 'disconnected' | 'disabled';
  exchange: string;
  dlx: string;
  maxRetries: number;
  retryDelayMs: number;
  lastError: string | null;
  queues: Array<{
    queue: string;
    messageCount: number;
    consumerCount: number;
  }>;
  consumers: Array<{
    consumerName: string;
    queueName: string;
    paused: boolean;
    active: boolean;
  }>;
  metrics: {
    publishedCount: number;
    consumedCount: number;
    retriedCount: number;
    dlqCount: number;
  };
}

export interface EventsOverview {
  broker: RabbitMqHealthSnapshot;
  outbox: {
    pending: number;
    published: number;
    failed: number;
  };
  dlq: {
    dead: number;
  };
  processedTotal: number;
  timestamp: string;
}

export interface CacheBenchmarkResult {
  target: string;
  key: string;
  redisAvailable: boolean;
  redisStatus: 'connected' | 'disconnected' | 'disabled';
  ttlSeconds: number;
  postgresqlDirectMs: number;
  redisColdMissMs: number | null;
  redisWarmHitMs: number | null;
  speedupFactor: number | null;
  itemCount: number;
  timestamp: string;
}

export interface InventoryRealtimeEvent {
  eventId: string;
  type: 'PRODUCT_CREATED' | 'PRODUCT_UPDATED' | 'PRODUCT_DELETED' | 'STOCK_ADJUSTED';
  productId: string;
  sku?: string;
  productName?: string;
  previousQuantity?: number;
  newQuantity?: number;
  quantityChange?: number;
  reason?: string;
  source: 'firebase_rtdb' | 'backend_sse';
  firebaseSynced: boolean;
  timestamp: string;
}

export interface ValidationFieldError {
  field: string;
  constraints: string[];
}

export interface ApiErrorPayload {
  statusCode: number;
  error: string;
  message: string;
  details?: ValidationFieldError[];
  path?: string;
  method?: string;
  timestamp?: string;
  requestId?: string;
}

export interface HttpTraceEntry {
  id: string;
  requestId: string;
  method: string;
  url: string;
  path: string;
  statusCode: number;
  ok: boolean;
  clientDurationMs: number;
  serverDurationMs?: string | null;
  cacheStatus?: string | null;
  dataSource?: string | null;
  cacheTtlRemaining?: string | null;
  timestamp: string;
  requestBody: unknown;
  responseBody: unknown;
  pipelineSteps: string[];
}
