import { CurrencyPipe } from '@angular/common';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Subject, debounceTime, distinctUntilChanged, firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import {
  Category,
  Product,
  StockMovementType,
  StockStatusFilter,
} from '../../core/models/inventory.models';
import { ApiService } from '../../core/services/api.service';
import { RealtimeSyncService } from '../../core/services/realtime-sync.service';
import { ToastService } from '../../core/services/toast.service';
import { ConfirmDialogComponent } from '../../shared/components/confirm-dialog.component';
import { StatusBadgeComponent } from '../../shared/components/status-badge.component';
import { ProductDrawerComponent } from './product-drawer.component';
import { StockAdjustmentModalComponent } from './stock-adjustment-modal.component';

@Component({
  selector: 'app-products-page',
  standalone: true,
  imports: [
    CurrencyPipe,
    FormsModule,
    StatusBadgeComponent,
    ProductDrawerComponent,
    StockAdjustmentModalComponent,
    ConfirmDialogComponent,
  ],
  template: `
    <div class="space-y-6">
      <!-- Header -->
      <div class="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 class="text-2xl font-bold tracking-tight text-slate-900">Product Catalog</h1>
          <p class="mt-1 text-sm text-slate-600">
            Create, filter, update metadata, and run ACID stock adjustments on PostgreSQL inventory rows.
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2.5">
          <span
            class="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium"
            [class]="
              realtime.connected()
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-slate-200 bg-slate-100 text-slate-600'
            "
          >
            <span
              class="h-2 w-2 rounded-full"
              [class]="realtime.connected() ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'"
            ></span>
            {{ realtime.transport() === 'firebase_rtdb' ? 'Firebase RTDB Live' : realtime.connected() ? 'Live Sync Active' : 'Live Sync Offline' }}
          </span>
          <button
            type="button"
            (click)="openCreate()"
            [disabled]="!auth.canManageInventory()"
            [title]="auth.canManageInventory() ? 'Create a new product' : 'Requires Manager or Admin role'"
            class="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <span>+ Add Product</span>
          </button>
        </div>
      </div>

      @if (auth.authenticated() && !auth.canDeleteInventory()) {
        <div
          class="rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-sky-900"
        >
          <strong>RBAC Policy Active:</strong>
          @if (auth.canManageInventory()) {
            Signed in with <strong>Manager</strong> permissions — you can create, edit, and adjust stock; <strong>Delete</strong> is restricted to <strong>Admin</strong>.
          } @else {
            Signed in with <strong>Employee</strong> read-only permissions — write and delete operations are restricted to Manager/Admin.
          }
        </div>
      }

      <!-- Filter & View Controls -->
      <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div class="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <!-- Search -->
          <div class="lg:col-span-4">
            <label for="products-search" class="sr-only">Search products by SKU, name, or description</label>
            <input
              id="products-search"
              type="search"
              [ngModel]="searchQuery()"
              (ngModelChange)="onSearchChange($event)"
              placeholder="Search by SKU, name, or description..."
              class="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <!-- Category Filter -->
          <div class="lg:col-span-3">
            <label for="products-category-filter" class="sr-only">Filter products by category</label>
            <select
              id="products-category-filter"
              [ngModel]="selectedCategoryId()"
              (ngModelChange)="onCategoryFilterChange($event)"
              class="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            >
              <option value="">All Categories</option>
              @for (cat of categories(); track cat.id) {
                <option [value]="cat.id">{{ cat.name }}</option>
              }
            </select>
          </div>

          <!-- Sort -->
          <div class="lg:col-span-3">
            <label for="products-sort" class="sr-only">Sort products</label>
            <select
              id="products-sort"
              [ngModel]="sortOption()"
              (ngModelChange)="onSortChange($event)"
              class="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            >
              <option value="updatedAt:DESC">Recently Updated</option>
              <option value="name:ASC">Name (A → Z)</option>
              <option value="price:DESC">Price (High → Low)</option>
              <option value="quantity:ASC">Stock (Lowest First)</option>
              <option value="quantity:DESC">Stock (Highest First)</option>
            </select>
          </div>

          <!-- View Toggle -->
          <div role="group" aria-label="Catalog view layout" class="flex items-center justify-end gap-1.5 lg:col-span-2">
            <button
              type="button"
              [attr.aria-pressed]="viewMode() === 'table'"
              (click)="viewMode.set('table')"
              class="min-h-11 rounded-lg px-3.5 py-2 text-xs font-semibold transition"
              [class]="
                viewMode() === 'table'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              "
            >
              Table
            </button>
            <button
              type="button"
              [attr.aria-pressed]="viewMode() === 'grid'"
              (click)="viewMode.set('grid')"
              class="min-h-11 rounded-lg px-3.5 py-2 text-xs font-semibold transition"
              [class]="
                viewMode() === 'grid'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              "
            >
              Cards
            </button>
          </div>
        </div>

        <!-- Stock Health Chips -->
        <div
          role="group"
          aria-label="Filter by stock status"
          class="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3"
        >
          @for (chip of stockChips; track chip.value) {
            <button
              type="button"
              [attr.aria-pressed]="stockStatus() === chip.value"
              (click)="onStockStatusChange(chip.value)"
              class="min-h-10 rounded-full px-3.5 py-1.5 text-xs font-medium transition"
              [class]="
                stockStatus() === chip.value
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              "
            >
              {{ chip.label }}
            </button>
          }
          <span aria-live="polite" class="ml-auto text-xs font-medium text-slate-600">
            Showing {{ products().length }} of {{ totalItems() }} products
          </span>
        </div>
      </div>

      <!-- Content -->
      @if (loading()) {
        <div role="status" class="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-600">
          Loading inventory from PostgreSQL...
        </div>
      } @else if (products().length === 0) {
        <div class="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <p class="text-base font-semibold text-slate-800">No matching products found</p>
          <p class="mt-1 text-sm text-slate-600">
            Adjust your filters or add a new product to the catalog.
          </p>
        </div>
      } @else if (viewMode() === 'table') {
        <div class="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div class="overflow-x-auto">
            <table class="min-w-full divide-y divide-slate-200 text-left text-sm">
              <caption class="sr-only">Product inventory catalog</caption>
              <thead class="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th scope="col" class="px-4 py-3.5">SKU &amp; Product</th>
                  <th scope="col" class="px-4 py-3.5">Category</th>
                  <th scope="col" class="px-4 py-3.5 text-right">Unit Price</th>
                  <th scope="col" class="px-4 py-3.5 text-right">Stock</th>
                  <th scope="col" class="px-4 py-3.5">Health</th>
                  <th scope="col" class="px-4 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                @for (product of products(); track product.id) {
                  <tr class="transition hover:bg-slate-50/80">
                    <td class="px-4 py-3.5">
                      <div class="flex items-center gap-2">
                        <span class="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
                          {{ product.sku }}
                        </span>
                      </div>
                      <p class="mt-1 font-semibold text-slate-900">{{ product.name }}</p>
                      @if (product.description) {
                        <p class="mt-0.5 max-w-xs truncate text-xs text-slate-600">
                          {{ product.description }}
                        </p>
                      }
                    </td>
                    <td class="whitespace-nowrap px-4 py-3.5">
                      @if (product.category) {
                        <span class="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                          <span
                            aria-hidden="true"
                            class="h-2 w-2 rounded-full"
                            [style.background-color]="product.category.color"
                          ></span>
                          {{ product.category.name }}
                        </span>
                      }
                    </td>
                    <td class="whitespace-nowrap px-4 py-3.5 text-right font-mono font-medium text-slate-900">
                      {{ product.price | currency }}
                    </td>
                    <td class="whitespace-nowrap px-4 py-3.5 text-right">
                      <span class="font-mono text-base font-bold text-slate-900">
                        {{ product.quantity }}
                      </span>
                      <span class="block text-[11px] text-slate-600">
                        Alert ≤ {{ product.lowStockThreshold }}
                      </span>
                    </td>
                    <td class="whitespace-nowrap px-4 py-3.5">
                      <app-status-badge
                        [quantity]="product.quantity"
                        [threshold]="product.lowStockThreshold"
                      />
                    </td>
                    <td class="whitespace-nowrap px-4 py-3.5 text-right">
                      <div class="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          (click)="openStockModal(product, 'IN')"
                          [disabled]="!auth.canManageInventory()"
                          [attr.aria-label]="'Adjust stock for ' + product.name"
                          class="min-h-10 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          ± Stock
                        </button>
                        <button
                          type="button"
                          (click)="openEdit(product)"
                          [disabled]="!auth.canManageInventory()"
                          [attr.aria-label]="'Edit ' + product.name"
                          class="min-h-10 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          (click)="confirmDelete(product)"
                          [disabled]="!auth.canDeleteInventory()"
                          [attr.aria-label]="'Delete ' + product.name"
                          class="min-h-10 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>
      } @else {
        <!-- Card Grid View -->
        <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          @for (product of products(); track product.id) {
            <article class="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:shadow-md">
              <div>
                <div class="flex items-start justify-between gap-2">
                  <span class="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
                    {{ product.sku }}
                  </span>
                  <app-status-badge
                    [quantity]="product.quantity"
                    [threshold]="product.lowStockThreshold"
                  />
                </div>
                <h2 class="mt-3 text-base font-semibold text-slate-900">{{ product.name }}</h2>
                <p class="mt-1 line-clamp-2 text-xs text-slate-600">
                  {{ product.description || 'No description provided.' }}
                </p>
              </div>

              <div class="mt-4 space-y-3 border-t border-slate-100 pt-4">
                <div class="flex items-center justify-between text-xs">
                  @if (product.category) {
                    <span class="inline-flex items-center gap-1.5 font-medium text-slate-700">
                      <span
                        aria-hidden="true"
                        class="h-2 w-2 rounded-full"
                        [style.background-color]="product.category.color"
                      ></span>
                      {{ product.category.name }}
                    </span>
                  }
                  <span class="font-mono text-sm font-bold text-slate-900">
                    {{ product.price | currency }}
                  </span>
                </div>

                <div class="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2">
                  <span class="text-xs text-slate-600">On Hand</span>
                  <span class="font-mono text-sm font-bold text-slate-900">
                    {{ product.quantity }} units
                  </span>
                </div>

                <div class="flex items-center gap-2">
                  <button
                    type="button"
                    (click)="openStockModal(product, 'IN')"
                    [disabled]="!auth.canManageInventory()"
                    [attr.aria-label]="'Adjust stock for ' + product.name"
                    class="min-h-10 flex-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    Adjust Stock
                  </button>
                  <button
                    type="button"
                    (click)="openEdit(product)"
                    [disabled]="!auth.canManageInventory()"
                    [attr.aria-label]="'Edit ' + product.name"
                    class="min-h-10 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    (click)="confirmDelete(product)"
                    [disabled]="!auth.canDeleteInventory()"
                    [attr.aria-label]="'Delete ' + product.name"
                    class="min-h-10 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    Delete
                  </button>
                </div>
              </div>
            </article>
          }
        </div>
      }

      <!-- Pagination -->
      @if (totalPages() > 1) {
        <nav aria-label="Product catalog pagination" class="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-5 py-3 text-sm">
          <span class="text-slate-700">
            Page <strong>{{ page() }}</strong> of <strong>{{ totalPages() }}</strong>
          </span>
          <div class="flex items-center gap-2">
            <button
              type="button"
              [disabled]="page() <= 1"
              (click)="changePage(page() - 1)"
              class="min-h-10 rounded-lg border border-slate-300 px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              [disabled]="page() >= totalPages()"
              (click)="changePage(page() + 1)"
              class="min-h-10 rounded-lg border border-slate-300 px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </nav>
      }
    </div>

    <!-- Drawers & Modals -->
    <app-product-drawer
      [open]="drawerOpen()"
      [editingProduct]="editingProduct()"
      [categories]="categories()"
      (closed)="drawerOpen.set(false)"
      (saved)="onProductSaved()"
    />

    <app-stock-adjustment-modal
      [product]="stockModalProduct()"
      [defaultType]="stockModalDefaultType()"
      (closed)="stockModalProduct.set(null)"
      (adjusted)="onStockAdjusted()"
    />

    <app-confirm-dialog
      [open]="deleteTarget() !== null"
      title="Delete Product?"
      [message]="'Are you sure you want to delete ' + (deleteTarget()?.name ?? '') + ' (' + (deleteTarget()?.sku ?? '') + ')?'"
      detailNote="PostgreSQL Foreign Key ON DELETE CASCADE will permanently remove this product and its associated stock movement ledger rows."
      confirmLabel="Delete Product"
      [loading]="deleting()"
      (cancelled)="deleteTarget.set(null)"
      (confirmed)="executeDelete()"
    />
  `,
})
export class ProductsPageComponent implements OnInit {
  readonly auth = inject(AuthService);
  readonly realtime = inject(RealtimeSyncService);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly search$ = new Subject<string>();

  readonly stockChips: Array<{ value: StockStatusFilter; label: string }> = [
    { value: 'all', label: 'All Stock' },
    { value: 'in_stock', label: 'Healthy Stock' },
    { value: 'low_stock', label: 'Low Stock' },
    { value: 'out_of_stock', label: 'Out of Stock' },
  ];

  readonly loading = signal(true);
  readonly products = signal<Product[]>([]);
  readonly categories = signal<Category[]>([]);
  readonly totalItems = signal(0);
  readonly totalPages = signal(1);

  readonly searchQuery = signal('');
  readonly selectedCategoryId = signal('');
  readonly stockStatus = signal<StockStatusFilter>('all');
  readonly sortOption = signal('updatedAt:DESC');
  readonly page = signal(1);
  readonly viewMode = signal<'table' | 'grid'>('table');

  readonly drawerOpen = signal(false);
  readonly editingProduct = signal<Product | null>(null);
  readonly stockModalProduct = signal<Product | null>(null);
  readonly stockModalDefaultType = signal<StockMovementType>('IN');
  readonly deleteTarget = signal<Product | null>(null);
  readonly deleting = signal(false);

  constructor() {
    this.search$
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((term) => {
        this.searchQuery.set(term);
        this.page.set(1);
        void this.loadProducts();
      });

    this.realtime.events$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        void this.loadProducts();
      });
  }

  async ngOnInit(): Promise<void> {
    await Promise.all([this.loadCategories(), this.loadProducts()]);
  }

  async loadCategories(): Promise<void> {
    try {
      this.categories.set(await firstValueFrom(this.api.getCategories()));
    } catch (err) {
      this.toast.error('Failed to load categories', this.api.parseError(err).message);
    }
  }

  async loadProducts(): Promise<void> {
    this.loading.set(true);
    const [sortBy, sortOrder] = this.sortOption().split(':') as [
      'name' | 'sku' | 'price' | 'quantity' | 'updatedAt' | 'createdAt',
      'ASC' | 'DESC',
    ];

    try {
      const res = await firstValueFrom(
        this.api.getProducts({
          search: this.searchQuery(),
          categoryId: this.selectedCategoryId() || undefined,
          stockStatus: this.stockStatus(),
          sortBy,
          sortOrder,
          page: this.page(),
          limit: 12,
        }),
      );
      this.products.set(res.items);
      this.totalItems.set(res.meta.total);
      this.totalPages.set(res.meta.totalPages);
    } catch (err) {
      this.toast.error('Failed to load products', this.api.parseError(err).message);
    } finally {
      this.loading.set(false);
    }
  }

  onSearchChange(value: string): void {
    this.search$.next(value);
  }

  onCategoryFilterChange(catId: string): void {
    this.selectedCategoryId.set(catId);
    this.page.set(1);
    void this.loadProducts();
  }

  onSortChange(value: string): void {
    this.sortOption.set(value);
    this.page.set(1);
    void this.loadProducts();
  }

  onStockStatusChange(status: StockStatusFilter): void {
    this.stockStatus.set(status);
    this.page.set(1);
    void this.loadProducts();
  }

  changePage(nextPage: number): void {
    this.page.set(nextPage);
    void this.loadProducts();
  }

  openCreate(): void {
    this.editingProduct.set(null);
    this.drawerOpen.set(true);
  }

  openEdit(product: Product): void {
    this.editingProduct.set(product);
    this.drawerOpen.set(true);
  }

  openStockModal(product: Product, defaultType: StockMovementType): void {
    this.stockModalDefaultType.set(defaultType);
    this.stockModalProduct.set(product);
  }

  confirmDelete(product: Product): void {
    this.deleteTarget.set(product);
  }

  async executeDelete(): Promise<void> {
    const target = this.deleteTarget();
    if (!target) return;
    this.deleting.set(true);
    try {
      await firstValueFrom(this.api.deleteProduct(target.id));
      this.toast.success('Product deleted', `${target.name} removed from PostgreSQL.`);
      this.deleteTarget.set(null);
      await this.loadProducts();
    } catch (err) {
      this.toast.error('Delete failed', this.api.parseError(err).message);
    } finally {
      this.deleting.set(false);
    }
  }

  onProductSaved(): void {
    this.drawerOpen.set(false);
    void this.loadProducts();
  }

  onStockAdjusted(): void {
    this.stockModalProduct.set(null);
    void this.loadProducts();
  }
}
