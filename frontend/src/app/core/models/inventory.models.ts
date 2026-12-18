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
  uptimeSeconds: number;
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
