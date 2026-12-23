import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { DashboardSummary, Product } from '../../core/models/inventory.models';
import { ApiService } from '../../core/services/api.service';
import { RealtimeSyncService } from '../../core/services/realtime-sync.service';
import { ToastService } from '../../core/services/toast.service';
import { StatusBadgeComponent } from '../../shared/components/status-badge.component';
import { StockAdjustmentModalComponent } from '../products/stock-adjustment-modal.component';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    CurrencyPipe,
    DatePipe,
    RouterLink,
    StatusBadgeComponent,
    StockAdjustmentModalComponent,
  ],
  template: `
    <div class="space-y-6">
      <!-- Executive Hero Header -->
      <div class="relative overflow-hidden rounded-3xl bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-6 text-white shadow-lg sm:p-8">
        <div class="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full bg-indigo-500/20 blur-2xl" aria-hidden="true"></div>
        <div class="pointer-events-none absolute -bottom-14 left-1/3 h-40 w-40 rounded-full bg-sky-500/15 blur-2xl" aria-hidden="true"></div>

        <div class="relative flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <span class="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-indigo-200 backdrop-blur-xs">
              <span
                class="h-2 w-2 rounded-full"
                [class]="realtime.connected() ? 'bg-emerald-400 animate-pulse' : 'bg-slate-400'"
              ></span>
              {{ realtime.transport() === 'firebase_rtdb' ? 'Live Cloud Sync' : realtime.connected() ? 'Live Sync Active' : 'Live Sync Offline' }}
            </span>
            <h1 class="mt-3 text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Inventory Operations Overview
            </h1>
            <p class="mt-1.5 max-w-2xl text-sm text-slate-300">
              Real-time stock valuation, category performance, low-stock alerts, and recent inventory activity.
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              (click)="loadSummary()"
              class="min-h-11 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold text-white backdrop-blur-xs transition hover:bg-white/20"
            >
              Refresh Metrics
            </button>
            <a
              routerLink="/products"
              class="inline-flex min-h-11 items-center rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-400"
            >
              Manage Catalog <span aria-hidden="true" class="ml-1.5">→</span>
            </a>
          </div>
        </div>
      </div>

      @if (loading() && !summary()) {
        <div role="status" aria-label="Loading dashboard metrics" class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          @for (i of [1, 2, 3, 4]; track i) {
            <div class="h-36 animate-pulse rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-sm"></div>
          }
        </div>
      } @else if (summary(); as data) {
        <!-- 4 Executive KPI Cards -->
        <section aria-label="Key performance metrics" class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div class="relative overflow-hidden rounded-2xl border border-indigo-100 bg-white p-5 shadow-sm transition hover:shadow-md">
            <div class="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-indigo-500 to-violet-500" aria-hidden="true"></div>
            <div class="flex items-center justify-between">
              <span class="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Total Valuation
              </span>
              <span class="rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700">
                Asset Value
              </span>
            </div>
            <p class="mt-3 text-3xl font-bold tracking-tight text-slate-900">
              {{ data.metrics.totalInventoryValue | currency }}
            </p>
            <p class="mt-1.5 text-xs text-slate-600">
              Across {{ data.metrics.totalCategories }} active categories
            </p>
          </div>

          <div class="relative overflow-hidden rounded-2xl border border-sky-100 bg-white p-5 shadow-sm transition hover:shadow-md">
            <div class="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-sky-500 to-cyan-500" aria-hidden="true"></div>
            <div class="flex items-center justify-between">
              <span class="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Active SKUs
              </span>
              <span class="rounded-lg bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800">
                Catalog
              </span>
            </div>
            <p class="mt-3 text-3xl font-bold tracking-tight text-slate-900">
              {{ data.metrics.totalProducts }}
            </p>
            <p class="mt-1.5 text-xs text-slate-600">
              Distinct products in catalog
            </p>
          </div>

          <div class="relative overflow-hidden rounded-2xl border border-emerald-100 bg-white p-5 shadow-sm transition hover:shadow-md">
            <div class="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-emerald-500 to-teal-500" aria-hidden="true"></div>
            <div class="flex items-center justify-between">
              <span class="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Units On Hand
              </span>
              <span class="rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                Stock
              </span>
            </div>
            <p class="mt-3 text-3xl font-bold tracking-tight text-slate-900">
              {{ data.metrics.totalUnits }}
            </p>
            <p class="mt-1.5 text-xs text-slate-600">
              Total verified units in stock
            </p>
          </div>

          <div class="relative overflow-hidden rounded-2xl border border-amber-100 bg-white p-5 shadow-sm transition hover:shadow-md">
            <div
              class="absolute inset-x-0 top-0 h-1 bg-gradient-to-r"
              [class]="
                data.metrics.lowStockCount + data.metrics.outOfStockCount > 0
                  ? 'from-amber-500 to-rose-500'
                  : 'from-emerald-500 to-teal-500'
              "
              aria-hidden="true"
            ></div>
            <div class="flex items-center justify-between">
              <span class="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Attention Required
              </span>
              <span
                class="rounded-lg px-2.5 py-1 text-xs font-semibold"
                [class]="
                  data.metrics.lowStockCount + data.metrics.outOfStockCount > 0
                    ? 'bg-amber-50 text-amber-800'
                    : 'bg-emerald-50 text-emerald-800'
                "
              >
                Alerts
              </span>
            </div>
            <p class="mt-3 text-3xl font-bold tracking-tight text-slate-900">
              {{ data.metrics.lowStockCount + data.metrics.outOfStockCount }}
            </p>
            <p class="mt-1.5 text-xs text-slate-600">
              {{ data.metrics.lowStockCount }} low stock • {{ data.metrics.outOfStockCount }} out of stock
            </p>
          </div>
        </section>

        <!-- Visualization + Low Stock Queue -->
        <div class="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <!-- Category Valuation Chart -->
          <section aria-labelledby="cat-valuation-heading" class="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm lg:col-span-7">
            <div class="flex items-center justify-between">
              <div>
                <h2 id="cat-valuation-heading" class="text-base font-semibold text-slate-900">
                  Inventory Value by Category
                </h2>
                <p class="text-xs text-slate-600">
                  Valuation breakdown across product categories
                </p>
              </div>
              <a routerLink="/categories" class="inline-flex min-h-10 items-center rounded-lg px-2.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-50 hover:text-indigo-800">
                Categories <span aria-hidden="true" class="ml-1">→</span>
              </a>
            </div>

            <div class="mt-5 space-y-4">
              @for (cat of data.categoryBreakdown; track cat.id) {
                <div class="rounded-xl border border-slate-100 bg-slate-50/60 p-3">
                  <div class="flex items-center justify-between text-xs">
                    <div class="flex items-center gap-2 font-medium text-slate-800">
                      <span
                        aria-hidden="true"
                        class="h-2.5 w-2.5 rounded-full"
                        [style.background-color]="cat.color"
                      ></span>
                      <span class="font-semibold text-slate-900">{{ cat.name }}</span>
                      <span class="text-slate-500">({{ cat.productCount }} SKUs • {{ cat.totalUnits }} units)</span>
                    </div>
                    <span class="font-mono font-semibold text-slate-900">
                      {{ cat.totalValue | currency }}
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    [attr.aria-label]="cat.name + ' inventory value share'"
                    [attr.aria-valuenow]="valuePercent(cat.totalValue)"
                    aria-valuemin="0"
                    aria-valuemax="100"
                    class="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-200/80"
                  >
                    <div
                      class="h-full rounded-full transition-all duration-500"
                      [style.width.%]="valuePercent(cat.totalValue)"
                      [style.background-color]="cat.color"
                    ></div>
                  </div>
                </div>
              }
            </div>
          </section>

          <!-- Low Stock Action Queue -->
          <section aria-labelledby="low-stock-heading" class="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm lg:col-span-5">
            <div class="flex items-center justify-between">
              <div>
                <h2 id="low-stock-heading" class="text-base font-semibold text-slate-900">Low-Stock Queue</h2>
                <p class="text-xs text-slate-600">Items at or below alert threshold</p>
              </div>
              <a routerLink="/products" class="inline-flex min-h-10 items-center rounded-lg px-2.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-50 hover:text-indigo-800">
                View All <span aria-hidden="true" class="ml-1">→</span>
              </a>
            </div>

            @if (data.lowStockProducts.length === 0) {
              <div class="mt-6 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-medium text-emerald-900">
                All SKUs are currently above their low-stock thresholds.
              </div>
            } @else {
              <div class="mt-4 divide-y divide-slate-100">
                @for (item of data.lowStockProducts; track item.id) {
                  <div class="flex items-center justify-between gap-3 rounded-lg px-2 py-3 transition hover:bg-slate-50">
                    <div class="min-w-0 flex-1">
                      <div class="flex items-center gap-2">
                        <span class="font-mono text-[11px] font-semibold text-slate-600">
                          {{ item.sku }}
                        </span>
                        <app-status-badge
                          [quantity]="item.quantity"
                          [threshold]="item.lowStockThreshold"
                        />
                      </div>
                      <p class="mt-0.5 truncate text-sm font-medium text-slate-900">
                        {{ item.name }}
                      </p>
                      <p class="text-xs text-slate-600">
                        {{ item.quantity }} left (threshold {{ item.lowStockThreshold }})
                      </p>
                    </div>
                    <button
                      type="button"
                      (click)="restockProduct.set(item)"
                      [attr.aria-label]="'Restock ' + item.name"
                      class="min-h-10 shrink-0 rounded-xl bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
                    >
                      + Restock
                    </button>
                  </div>
                }
              </div>
            }
          </section>
        </div>

        <!-- Recent Stock Movements Timeline -->
        <section aria-labelledby="recent-movements-heading" class="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
          <div class="flex items-center justify-between">
            <div>
              <h2 id="recent-movements-heading" class="text-base font-semibold text-slate-900">
                Recent Stock Activity
              </h2>
              <p class="text-xs text-slate-600">
                Audit trail of recent inventory updates
              </p>
            </div>
            <a routerLink="/movements" class="inline-flex min-h-10 items-center rounded-lg px-2.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-50 hover:text-indigo-800">
              Full Ledger <span aria-hidden="true" class="ml-1">→</span>
            </a>
          </div>

          <div class="mt-4 overflow-x-auto">
            <table class="min-w-full divide-y divide-slate-100 text-left text-xs">
              <caption class="sr-only">Recent stock activity</caption>
              <thead class="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th scope="col" class="rounded-l-lg py-2.5 pl-3 pr-4">Type</th>
                  <th scope="col" class="py-2.5 pr-4">Product</th>
                  <th scope="col" class="py-2.5 pr-4">Flow</th>
                  <th scope="col" class="py-2.5 pr-4">Reason</th>
                  <th scope="col" class="rounded-r-lg py-2.5 pr-3 text-right">Time</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                @for (mov of data.recentMovements; track mov.id) {
                  <tr class="transition hover:bg-slate-50/80">
                    <td class="py-3 pl-3 pr-4">
                      <span
                        class="rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold"
                        [class]="
                          mov.type === 'IN'
                            ? 'bg-emerald-50 text-emerald-800'
                            : mov.type === 'OUT'
                              ? 'bg-rose-50 text-rose-800'
                              : 'bg-indigo-50 text-indigo-800'
                        "
                      >
                        {{ mov.type }}
                      </span>
                    </td>
                    <td class="py-3 pr-4">
                      <span class="font-medium text-slate-900">{{ mov.product?.name }}</span>
                      <span class="ml-1.5 font-mono text-[11px] text-slate-500">
                        {{ mov.product?.sku }}
                      </span>
                    </td>
                    <td class="py-3 pr-4 font-mono">
                      <span class="text-slate-600">{{ mov.previousQuantity }}</span>
                      <span aria-hidden="true" class="mx-1 text-slate-400">→</span>
                      <span class="font-bold text-slate-900">{{ mov.newQuantity }}</span>
                      <span
                        class="ml-1.5 font-semibold"
                        [class.text-emerald-700]="mov.quantityChange > 0"
                        [class.text-rose-700]="mov.quantityChange < 0"
                      >
                        ({{ mov.quantityChange > 0 ? '+' : '' }}{{ mov.quantityChange }})
                      </span>
                    </td>
                    <td class="py-3 pr-4 text-slate-700">{{ mov.reason }}</td>
                    <td class="py-3 pr-3 text-right text-slate-500">
                      {{ mov.createdAt | date: 'short' }}
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      }
    </div>

    <app-stock-adjustment-modal
      [product]="restockProduct()"
      defaultType="IN"
      (closed)="restockProduct.set(null)"
      (adjusted)="onRestocked()"
    />
  `,
})
export class DashboardComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  readonly realtime = inject(RealtimeSyncService);

  readonly loading = signal(true);
  readonly summary = signal<DashboardSummary | null>(null);
  readonly restockProduct = signal<Product | null>(null);

  readonly maxCategoryValue = computed(() => {
    const breakdown = this.summary()?.categoryBreakdown ?? [];
    return Math.max(1, ...breakdown.map((c) => c.totalValue));
  });

  async ngOnInit(): Promise<void> {
    this.realtime.events$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        void this.loadSummary();
      });
    await this.loadSummary();
  }

  async loadSummary(): Promise<void> {
    this.loading.set(true);
    try {
      this.summary.set(await firstValueFrom(this.api.getDashboardSummary()));
    } catch (err) {
      this.toast.error('Failed to load dashboard', this.api.parseError(err).message);
    } finally {
      this.loading.set(false);
    }
  }

  valuePercent(value: number): number {
    if (value <= 0) return 4;
    return Math.max(6, Math.round((value / this.maxCategoryValue()) * 100));
  }

  onRestocked(): void {
    this.restockProduct.set(null);
    void this.loadSummary();
  }
}
