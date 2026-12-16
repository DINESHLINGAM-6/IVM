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

export interface HealthStatus {
  status: string;
  database: string;
  driver: string;
  uptimeSeconds: number;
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
  timestamp: string;
  requestBody: unknown;
  responseBody: unknown;
  pipelineSteps: string[];
}
