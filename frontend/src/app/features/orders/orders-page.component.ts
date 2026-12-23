import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import {
  DeadLetterEventRecord,
  EventsOverview,
  Order,
  OrderNotificationRecord,
  OutboxEventRecord,
  ProcessedEventRecord,
  Product,
} from '../../core/models/inventory.models';
import { ApiService } from '../../core/services/api.service';
import { ToastService } from '../../core/services/toast.service';

interface DraftLineItem {
  productId: string;
  quantity: number;
}

@Component({
  selector: 'app-orders-page',
  standalone: true,
  imports: [CurrencyPipe, DatePipe, FormsModule],
  template: `
    <div class="space-y-6">
      <!-- Executive Header -->
      <div class="relative overflow-hidden rounded-3xl bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-6 text-white shadow-lg sm:p-7">
        <div class="pointer-events-none absolute -right-10 -top-10 h-44 w-44 rounded-full bg-indigo-500/20 blur-2xl" aria-hidden="true"></div>
        <div class="relative flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <span class="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-indigo-200">
              <span
                class="h-2 w-2 rounded-full"
                [class]="overview()?.broker?.status === 'connected' ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'"
              ></span>
              {{ overview()?.broker?.status === 'connected' ? 'Message Broker Connected' : 'Broker Unavailable (Outbox Buffering)' }}
            </span>
            <h1 class="mt-2.5 text-2xl font-bold tracking-tight sm:text-3xl">
              Orders &amp; Async Processing
            </h1>
            <p class="mt-1 max-w-2xl text-sm text-slate-300">
              Create orders instantaneously using the Transactional Outbox Pattern while inventory reservation and customer confirmations run asynchronously via RabbitMQ.
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              (click)="refreshAll()"
              class="min-h-11 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
            >
              Refresh Status
            </button>
            <div role="tablist" aria-label="Orders workspace views" class="inline-flex rounded-xl bg-white/10 p-1">
              <button
                type="button"
                role="tab"
                [attr.aria-selected]="activeTab() === 'orders'"
                (click)="activeTab.set('orders')"
                class="min-h-9 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition"
                [class]="activeTab() === 'orders' ? 'bg-indigo-500 text-white shadow-xs' : 'text-slate-200 hover:text-white'"
              >
                Orders ({{ orders().length }})
              </button>
              <button
                type="button"
                role="tab"
                [attr.aria-selected]="activeTab() === 'pipeline'"
                (click)="activeTab.set('pipeline')"
                class="min-h-9 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition"
                [class]="activeTab() === 'pipeline' ? 'bg-indigo-500 text-white shadow-xs' : 'text-slate-200 hover:text-white'"
              >
                Event Pipeline
                @if ((overview()?.dlq?.dead ?? 0) > 0) {
                  <span class="ml-1 rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] text-white">
                    {{ overview()?.dlq?.dead }}
                  </span>
                }
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Summary KPIs -->
      <section aria-label="Order processing summary" class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div class="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
          <p class="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Orders Tracked</p>
          <p class="mt-1 text-2xl font-bold text-slate-900">{{ orders().length }}</p>
          <p class="mt-0.5 text-xs text-slate-500">{{ pendingOrdersCount() }} pending async processing</p>
        </div>
        <div class="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
          <p class="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Outbox Events</p>
          <p class="mt-1 text-2xl font-bold text-slate-900">
            {{ overview()?.outbox?.published ?? 0 }}
            <span class="text-sm font-medium text-amber-700">({{ overview()?.outbox?.pending ?? 0 }} pending)</span>
          </p>
          <p class="mt-0.5 text-xs text-slate-500">Guaranteed durable publish</p>
        </div>
        <div class="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
          <p class="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Idempotent Receipts</p>
          <p class="mt-1 text-2xl font-bold text-slate-900">{{ overview()?.processedTotal ?? 0 }}</p>
          <p class="mt-0.5 text-xs text-slate-500">{{ notifications().length }} notifications sent</p>
        </div>
        <div class="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
          <p class="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Dead Letter Queue</p>
          <p
            class="mt-1 text-2xl font-bold"
            [class]="(overview()?.dlq?.dead ?? 0) > 0 ? 'text-rose-600' : 'text-emerald-700'"
          >
            {{ overview()?.dlq?.dead ?? 0 }}
          </p>
          <p class="mt-0.5 text-xs text-slate-500">{{ overview()?.broker?.metrics?.retriedCount ?? 0 }} retries attempted</p>
        </div>
      </section>

      @if (activeTab() === 'orders') {
        <div class="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <!-- Place New Order Form -->
          <section aria-labelledby="new-order-heading" class="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm lg:col-span-5">
            <h2 id="new-order-heading" class="text-base font-semibold text-slate-900">
              Place New Order
            </h2>
            <p class="mt-0.5 text-xs text-slate-600">
              Saves order + <code class="font-mono">ORDER_PLACED</code> outbox event in one transaction.
            </p>

            <form (ngSubmit)="submitOrder()" class="mt-4 space-y-4">
              <div>
                <label for="order-customer-name" class="block text-xs font-semibold text-slate-700">
                  Customer Name
                </label>
                <input
                  id="order-customer-name"
                  name="customerName"
                  type="text"
                  required
                  [(ngModel)]="customerName"
                  placeholder="e.g. Priya Nair"
                  class="mt-1 min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              <div>
                <label for="order-customer-email" class="block text-xs font-semibold text-slate-700">
                  Customer Email
                </label>
                <input
                  id="order-customer-email"
                  name="customerEmail"
                  type="email"
                  required
                  [(ngModel)]="customerEmail"
                  placeholder="e.g. priya@acme.io"
                  class="mt-1 min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              <div class="space-y-2">
                <div class="flex items-center justify-between">
                  <span class="text-xs font-semibold text-slate-700">Order Items</span>
                  <button
                    type="button"
                    (click)="addLineItem()"
                    class="text-xs font-semibold text-indigo-700 hover:text-indigo-800"
                  >
                    + Add Item
                  </button>
                </div>

                @for (item of draftItems(); track $index) {
                  <div class="flex items-center gap-2">
                    <label [for]="'order-item-product-' + $index" class="sr-only">Product for item {{ $index + 1 }}</label>
                    <select
                      [id]="'order-item-product-' + $index"
                      [name]="'productId-' + $index"
                      [(ngModel)]="item.productId"
                      required
                      class="min-h-11 min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    >
                      <option value="">Select product...</option>
                      @for (p of products(); track p.id) {
                        <option [value]="p.id">
                          {{ p.name }} ({{ p.quantity }} in stock — {{ p.price | currency }})
                        </option>
                      }
                    </select>

                    <label [for]="'order-item-qty-' + $index" class="sr-only">Quantity for item {{ $index + 1 }}</label>
                    <input
                      [id]="'order-item-qty-' + $index"
                      [name]="'qty-' + $index"
                      type="number"
                      min="1"
                      [(ngModel)]="item.quantity"
                      required
                      class="min-h-11 w-20 rounded-xl border border-slate-300 px-2.5 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    />

                    @if (draftItems().length > 1) {
                      <button
                        type="button"
                        (click)="removeLineItem($index)"
                        [attr.aria-label]="'Remove item ' + ($index + 1)"
                        class="inline-flex h-11 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-xs text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                      >
                        ✕
                      </button>
                    }
                  </div>
                }
              </div>

              <div>
                <label for="order-notes" class="block text-xs font-semibold text-slate-700">
                  Notes (optional)
                </label>
                <input
                  id="order-notes"
                  name="notes"
                  type="text"
                  [(ngModel)]="notes"
                  placeholder="Delivery or reference notes"
                  class="mt-1 min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              <button
                type="submit"
                [disabled]="submitting()"
                class="min-h-11 w-full rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
              >
                {{ submitting() ? 'Submitting Order...' : 'Place Order' }}
              </button>
            </form>
          </section>

          <!-- Orders List -->
          <section aria-labelledby="orders-list-heading" class="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm lg:col-span-7">
            <div class="flex items-center justify-between">
              <div>
                <h2 id="orders-list-heading" class="text-base font-semibold text-slate-900">
                  Recent Orders
                </h2>
                <p class="text-xs text-slate-600">
                  Watch <code class="font-mono">PENDING</code> orders transition asynchronously as consumers finish.
                </p>
              </div>
              <select
                aria-label="Filter orders by status"
                [ngModel]="statusFilter()"
                (ngModelChange)="statusFilter.set($event); loadOrders()"
                class="min-h-10 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-800"
              >
                <option value="">All Statuses</option>
                <option value="PENDING">Pending</option>
                <option value="CONFIRMED">Confirmed</option>
                <option value="INSUFFICIENT_STOCK">Insufficient Stock</option>
                <option value="CANCELLED">Cancelled</option>
              </select>
            </div>

            @if (orders().length === 0) {
              <div class="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-600">
                No orders yet. Place an order on the left to trigger the async event pipeline.
              </div>
            } @else {
              <div class="mt-4 overflow-x-auto">
                <table class="min-w-full divide-y divide-slate-100 text-left text-xs">
                  <caption class="sr-only">Orders list</caption>
                  <thead class="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                    <tr>
                      <th scope="col" class="rounded-l-lg py-2.5 pl-3 pr-3">Order</th>
                      <th scope="col" class="py-2.5 pr-3">Customer</th>
                      <th scope="col" class="py-2.5 pr-3">Total</th>
                      <th scope="col" class="py-2.5 pr-3">Status</th>
                      <th scope="col" class="py-2.5 pr-3">Inventory / Notify</th>
                      <th scope="col" class="rounded-r-lg py-2.5 pr-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-100">
                    @for (order of orders(); track order.id) {
                      <tr class="transition hover:bg-slate-50/80">
                        <td class="py-3 pl-3 pr-3">
                          <p class="font-mono font-semibold text-slate-900">{{ order.orderNumber }}</p>
                          <p class="text-[11px] text-slate-500">{{ order.createdAt | date: 'short' }}</p>
                        </td>
                        <td class="py-3 pr-3">
                          <p class="font-medium text-slate-900">{{ order.customerName }}</p>
                          <p class="text-[11px] text-slate-500">{{ order.customerEmail }}</p>
                        </td>
                        <td class="py-3 pr-3 font-mono font-semibold text-slate-900">
                          {{ order.totalAmount | currency }}
                        </td>
                        <td class="py-3 pr-3">
                          <span
                            class="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                            [class]="orderStatusClass(order.status)"
                          >
                            {{ order.status }}
                          </span>
                          @if (order.failureReason) {
                            <p class="mt-1 max-w-44 truncate text-[10px] text-rose-700" [title]="order.failureReason">
                              {{ order.failureReason }}
                            </p>
                          }
                        </td>
                        <td class="py-3 pr-3 space-y-1">
                          <span class="block text-[11px] text-slate-700">
                            Stock: <strong class="font-mono">{{ order.inventoryStatus }}</strong>
                          </span>
                          <span class="block text-[11px] text-slate-700">
                            Email: <strong class="font-mono">{{ order.notificationStatus }}</strong>
                          </span>
                        </td>
                        <td class="py-3 pr-3 text-right">
                          <button
                            type="button"
                            (click)="inspectOrder(order.id)"
                            class="min-h-9 rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                          >
                            Details
                          </button>
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }

            @if (selectedOrder(); as detail) {
              <div class="mt-5 rounded-2xl border border-indigo-100 bg-indigo-50/40 p-4">
                <div class="flex items-center justify-between">
                  <h3 class="text-sm font-semibold text-slate-900">
                    {{ detail.orderNumber }} — Async Lifecycle Trace
                  </h3>
                  <button
                    type="button"
                    (click)="selectedOrder.set(null)"
                    aria-label="Close order details"
                    class="rounded-lg px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-white"
                  >
                    Close ✕
                  </button>
                </div>

                <div class="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div class="rounded-xl bg-white p-3 text-xs shadow-xs">
                    <p class="font-semibold text-slate-800">Line Items</p>
                    <ul class="mt-2 space-y-1">
                      @for (item of detail.items; track item.id) {
                        <li class="flex justify-between text-slate-700">
                          <span>{{ item.quantity }}× {{ item.productSku }} ({{ item.productName }})</span>
                          <span class="font-mono font-medium">{{ item.lineTotal | currency }}</span>
                        </li>
                      }
                    </ul>
                  </div>

                  <div class="rounded-xl bg-white p-3 text-xs shadow-xs">
                    <p class="font-semibold text-slate-800">Customer Notifications</p>
                    @if (detail.notifications.length === 0) {
                      <p class="mt-2 text-slate-500">No notification sent yet.</p>
                    } @else {
                      @for (note of detail.notifications; track note.id) {
                        <div class="mt-2 rounded-lg bg-emerald-50 p-2 text-emerald-900">
                          <p class="font-semibold">{{ note.subject }}</p>
                          <p class="mt-0.5 text-[11px]">{{ note.message }}</p>
                          <p class="mt-1 font-mono text-[10px] text-emerald-700">
                            To: {{ note.recipientEmail }} • Attempt #{{ note.attemptCount }}
                          </p>
                        </div>
                      }
                    }
                  </div>
                </div>
              </div>
            }
          </section>
        </div>
      } @else {
        <!-- Event Pipeline / Broker Lab -->
        <div class="space-y-6">
          <!-- Consumer Fault-Tolerance Controls -->
          <section aria-labelledby="consumer-controls-heading" class="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
            <div class="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h2 id="consumer-controls-heading" class="text-base font-semibold text-slate-900">
                  Consumer Availability &amp; Failure Controls
                </h2>
                <p class="text-xs text-slate-600">
                  Pause individual consumers to verify messages buffer in RabbitMQ, or simulate notification outages to trigger retries → DLQ without blocking orders.
                </p>
              </div>
              <button
                type="button"
                (click)="triggerOutboxDispatch()"
                class="min-h-10 shrink-0 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Dispatch Pending Outbox
              </button>
            </div>

            <div class="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
              <div class="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div class="flex items-center justify-between">
                  <span class="text-xs font-semibold text-slate-900">Inventory Consumer</span>
                  <span
                    class="rounded-full px-2 py-0.5 text-[10px] font-bold"
                    [class]="isConsumerPaused('inventory.order-consumer') ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'"
                  >
                    {{ isConsumerPaused('inventory.order-consumer') ? 'PAUSED' : 'ACTIVE' }}
                  </span>
                </div>
                <p class="mt-1 font-mono text-[11px] text-slate-600">inventory.order-placed.q</p>
                <button
                  type="button"
                  [disabled]="!auth.canManageInventory()"
                  (click)="toggleConsumer('inventory')"
                  class="mt-3 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-45"
                >
                  {{ isConsumerPaused('inventory.order-consumer') ? 'Resume Consumer' : 'Pause Consumer (Offline)' }}
                </button>
              </div>

              <div class="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div class="flex items-center justify-between">
                  <span class="text-xs font-semibold text-slate-900">Notification Consumer</span>
                  <span
                    class="rounded-full px-2 py-0.5 text-[10px] font-bold"
                    [class]="isConsumerPaused('notification.order-consumer') ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'"
                  >
                    {{ isConsumerPaused('notification.order-consumer') ? 'PAUSED' : 'ACTIVE' }}
                  </span>
                </div>
                <p class="mt-1 font-mono text-[11px] text-slate-600">notification.order-events.q</p>
                <button
                  type="button"
                  [disabled]="!auth.canManageInventory()"
                  (click)="toggleConsumer('notification')"
                  class="mt-3 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-45"
                >
                  {{ isConsumerPaused('notification.order-consumer') ? 'Resume Consumer' : 'Pause Consumer (Offline)' }}
                </button>
              </div>

              <div class="rounded-xl border border-rose-200 bg-rose-50/50 p-4">
                <div class="flex items-center justify-between">
                  <span class="text-xs font-semibold text-slate-900">Simulate Email Outage</span>
                  <span
                    class="rounded-full px-2 py-0.5 text-[10px] font-bold"
                    [class]="simulateNotifyFailure() ? 'bg-rose-600 text-white' : 'bg-slate-200 text-slate-700'"
                  >
                    {{ simulateNotifyFailure() ? 'FAILING' : 'HEALTHY' }}
                  </span>
                </div>
                <p class="mt-1 text-[11px] text-slate-600">Triggers {{ overview()?.broker?.maxRetries ?? 3 }} retries → DLQ</p>
                <button
                  type="button"
                  [disabled]="!auth.canManageInventory()"
                  (click)="toggleNotificationFailure()"
                  class="mt-3 min-h-10 w-full rounded-lg px-3 py-1.5 text-xs font-semibold transition disabled:opacity-45"
                  [class]="simulateNotifyFailure() ? 'bg-emerald-600 text-white hover:bg-emerald-700' : 'bg-rose-600 text-white hover:bg-rose-700'"
                >
                  {{ simulateNotifyFailure() ? 'Restore Notification Service' : 'Simulate Failure' }}
                </button>
              </div>
            </div>

            <!-- Live Queue Depths -->
            @if ((overview()?.broker?.queues?.length ?? 0) > 0) {
              <div class="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                @for (q of overview()!.broker.queues; track q.queue) {
                  <div class="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-900 px-3.5 py-2.5 text-xs text-slate-100">
                    <span class="truncate font-mono text-[11px]">{{ q.queue }}</span>
                    <span class="ml-2 shrink-0 font-mono text-[11px]">
                      <strong class="text-emerald-300">{{ q.messageCount }}</strong> msg · {{ q.consumerCount }} c
                    </span>
                  </div>
                }
              </div>
            }
          </section>

          <!-- Transactional Outbox + Idempotency Replay -->
          <section aria-labelledby="outbox-heading" class="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
            <h2 id="outbox-heading" class="text-base font-semibold text-slate-900">
              Transactional Outbox Events
            </h2>
            <p class="text-xs text-slate-600">
              Click <strong>Replay Duplicate</strong> to republish an event with the same <code class="font-mono">eventId</code> and prove consumers skip duplicate processing idempotently.
            </p>
            <div class="mt-3 overflow-x-auto">
              <table class="min-w-full divide-y divide-slate-100 text-left text-xs">
                <caption class="sr-only">Outbox events</caption>
                <thead class="bg-slate-50 text-[11px] font-semibold uppercase text-slate-600">
                  <tr>
                    <th scope="col" class="py-2 pl-3 pr-3">Event Type</th>
                    <th scope="col" class="py-2 pr-3">Routing Key</th>
                    <th scope="col" class="py-2 pr-3">Status</th>
                    <th scope="col" class="py-2 pr-3">Attempts</th>
                    <th scope="col" class="py-2 pr-3">Event ID</th>
                    <th scope="col" class="py-2 pr-3 text-right">Test</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  @for (ev of outboxEvents(); track ev.id) {
                    <tr>
                      <td class="py-2.5 pl-3 pr-3 font-mono font-semibold text-slate-900">{{ ev.eventType }}</td>
                      <td class="py-2.5 pr-3 font-mono text-slate-600">{{ ev.routingKey }}</td>
                      <td class="py-2.5 pr-3">
                        <span
                          class="rounded-full px-2 py-0.5 text-[10px] font-bold"
                          [class]="ev.status === 'PUBLISHED' ? 'bg-emerald-50 text-emerald-800' : ev.status === 'PENDING' ? 'bg-amber-50 text-amber-800' : 'bg-rose-50 text-rose-800'"
                        >
                          {{ ev.status }}
                        </span>
                      </td>
                      <td class="py-2.5 pr-3 font-mono text-slate-700">{{ ev.attempts }}/{{ ev.maxAttempts }}</td>
                      <td class="py-2.5 pr-3 font-mono text-[11px] text-slate-500">{{ ev.id.slice(0, 12) }}…</td>
                      <td class="py-2.5 pr-3 text-right">
                        <button
                          type="button"
                          (click)="replayDuplicate(ev.id)"
                          class="min-h-8 rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                        >
                          Replay Duplicate
                        </button>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>

          <!-- Dead Letter Queue + Notifications -->
          <div class="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section aria-labelledby="dlq-heading" class="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
              <h2 id="dlq-heading" class="text-base font-semibold text-slate-900">
                Dead Letter Queue (DLQ)
              </h2>
              @if (dlqEvents().length === 0) {
                <p class="mt-3 rounded-xl bg-emerald-50 p-4 text-xs text-emerald-900">
                  No dead-lettered messages. Enable "Simulate Failure" and place an order to watch retries escalate to DLQ.
                </p>
              } @else {
                <div class="mt-3 space-y-2.5">
                  @for (dlq of dlqEvents(); track dlq.id) {
                    <div class="rounded-xl border border-rose-200 bg-rose-50/50 p-3 text-xs">
                      <div class="flex items-center justify-between">
                        <span class="font-mono font-bold text-rose-900">{{ dlq.eventType }}</span>
                        <span class="rounded-full bg-white px-2 py-0.5 font-mono text-[10px] font-bold text-rose-700">
                          {{ dlq.status }} · {{ dlq.retryCount }} retries
                        </span>
                      </div>
                      <p class="mt-1 font-mono text-[10px] text-slate-600">{{ dlq.queueName }}</p>
                      <p class="mt-1 text-rose-800">{{ dlq.errorMessage }}</p>
                      @if (dlq.status === 'DEAD') {
                        <button
                          type="button"
                          [disabled]="!auth.canManageInventory()"
                          (click)="requeueDlq(dlq.id)"
                          class="mt-2 min-h-8 rounded-lg bg-slate-900 px-3 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:opacity-45"
                        >
                          Requeue to Consumer
                        </button>
                      }
                    </div>
                  }
                </div>
              }
            </section>

            <section aria-labelledby="notifications-heading" class="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
              <h2 id="notifications-heading" class="text-base font-semibold text-slate-900">
                Order Notifications Sent
              </h2>
              @if (notifications().length === 0) {
                <p class="mt-3 rounded-xl bg-slate-50 p-4 text-xs text-slate-600">
                  No notifications dispatched yet.
                </p>
              } @else {
                <div class="mt-3 max-h-80 space-y-2.5 overflow-y-auto">
                  @for (note of notifications(); track note.id) {
                    <div class="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 text-xs">
                      <div class="flex items-center justify-between">
                        <span class="font-semibold text-emerald-950">{{ note.subject }}</span>
                        <span class="font-mono text-[10px] text-emerald-700">attempt #{{ note.attemptCount }}</span>
                      </div>
                      <p class="mt-1 text-slate-700">{{ note.message }}</p>
                      <p class="mt-1 font-mono text-[10px] text-slate-500">
                        To: {{ note.recipientEmail }} • {{ note.createdAt | date: 'short' }}
                      </p>
                    </div>
                  }
                </div>
              }
            </section>
          </div>
        </div>
      }
    </div>
  `,
})
export class OrdersPageComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  readonly auth = inject(AuthService);

  readonly activeTab = signal<'orders' | 'pipeline'>('orders');
  readonly products = signal<Product[]>([]);
  readonly orders = signal<Order[]>([]);
  readonly overview = signal<EventsOverview | null>(null);
  readonly outboxEvents = signal<OutboxEventRecord[]>([]);
  readonly processedEvents = signal<ProcessedEventRecord[]>([]);
  readonly dlqEvents = signal<DeadLetterEventRecord[]>([]);
  readonly notifications = signal<OrderNotificationRecord[]>([]);
  readonly selectedOrder = signal<
    (Order & { outboxEvents: OutboxEventRecord[]; notifications: OrderNotificationRecord[] }) | null
  >(null);
  readonly simulateNotifyFailure = signal(false);
  readonly statusFilter = signal('');
  readonly submitting = signal(false);

  customerName = '';
  customerEmail = '';
  notes = '';
  readonly draftItems = signal<DraftLineItem[]>([{ productId: '', quantity: 1 }]);

  readonly pendingOrdersCount = computed(
    () => this.orders().filter((o) => o.status === 'PENDING').length,
  );

  private pollTimer: ReturnType<typeof setInterval> | null = null;

  ngOnInit(): void {
    void this.loadProducts();
    void this.refreshAll();

    // Auto-refresh every 3s so async PENDING -> CONFIRMED transitions show live
    this.pollTimer = setInterval(() => {
      if (this.pendingOrdersCount() > 0 || this.activeTab() === 'pipeline') {
        void this.refreshAll(true);
      }
    }, 3000);

    this.destroyRef.onDestroy(() => {
      if (this.pollTimer) clearInterval(this.pollTimer);
    });
  }

  async refreshAll(silent = false): Promise<void> {
    try {
      await Promise.all([
        this.loadOrders(),
        this.loadEventsData(),
        this.loadNotifications(),
      ]);
      if (this.selectedOrder()) {
        await this.inspectOrder(this.selectedOrder()!.id);
      }
    } catch (err) {
      if (!silent) {
        this.toast.error('Failed to refresh orders', this.api.parseError(err).message);
      }
    }
  }

  async loadProducts(): Promise<void> {
    try {
      const res = await firstValueFrom(this.api.getProducts({ limit: 100 }));
      this.products.set(res.items);
    } catch {
      // handled silently on init
    }
  }

  async loadOrders(): Promise<void> {
    const res = await firstValueFrom(
      this.api.getOrders({ status: this.statusFilter() || undefined, limit: 50 }),
    );
    this.orders.set(res.items);
  }

  async loadEventsData(): Promise<void> {
    const [overview, outbox, processed, dlq, failureMode] = await Promise.all([
      firstValueFrom(this.api.getEventsOverview()),
      firstValueFrom(this.api.getOutboxEvents()),
      firstValueFrom(this.api.getProcessedEvents()),
      firstValueFrom(this.api.getDlqEvents()),
      firstValueFrom(this.api.getNotificationFailureMode()),
    ]);
    this.overview.set(overview);
    this.outboxEvents.set(outbox);
    this.processedEvents.set(processed);
    this.dlqEvents.set(dlq);
    this.simulateNotifyFailure.set(failureMode.simulateFailure);
  }

  async loadNotifications(): Promise<void> {
    this.notifications.set(await firstValueFrom(this.api.getNotifications()));
  }

  addLineItem(): void {
    this.draftItems.update((list) => [...list, { productId: '', quantity: 1 }]);
  }

  removeLineItem(index: number): void {
    this.draftItems.update((list) => list.filter((_, i) => i !== index));
  }

  async submitOrder(): Promise<void> {
    const validItems = this.draftItems().filter(
      (i) => i.productId.trim().length > 0 && i.quantity >= 1,
    );
    if (validItems.length === 0) {
      this.toast.error('Invalid order', 'Select at least one product and quantity.');
      return;
    }

    this.submitting.set(true);
    try {
      const res = await firstValueFrom(
        this.api.createOrder({
          customerName: this.customerName,
          customerEmail: this.customerEmail,
          notes: this.notes || undefined,
          items: validItems,
        }),
      );
      this.toast.success(
        `Order ${res.order.orderNumber} queued`,
        'ORDER_PLACED persisted to outbox for async stock & email processing.',
      );
      this.customerName = '';
      this.customerEmail = '';
      this.notes = '';
      this.draftItems.set([{ productId: '', quantity: 1 }]);
      await this.refreshAll(true);
      void this.loadProducts();
    } catch (err) {
      this.toast.error('Order creation failed', this.api.parseError(err).message);
    } finally {
      this.submitting.set(false);
    }
  }

  async inspectOrder(id: string): Promise<void> {
    try {
      this.selectedOrder.set(await firstValueFrom(this.api.getOrder(id)));
    } catch (err) {
      this.toast.error('Failed to load order', this.api.parseError(err).message);
    }
  }

  isConsumerPaused(consumerName: string): boolean {
    return Boolean(
      this.overview()?.broker.consumers.find((c) => c.consumerName === consumerName)?.paused,
    );
  }

  async toggleConsumer(consumer: 'inventory' | 'notification'): Promise<void> {
    const fullName =
      consumer === 'inventory' ? 'inventory.order-consumer' : 'notification.order-consumer';
    const nextPaused = !this.isConsumerPaused(fullName);
    try {
      await firstValueFrom(this.api.toggleConsumerState(consumer, nextPaused));
      this.toast.success(
        `${consumer} consumer ${nextPaused ? 'paused' : 'resumed'}`,
        nextPaused
          ? 'Messages will buffer safely inside RabbitMQ queue.'
          : 'Draining buffered messages from RabbitMQ.',
      );
      await this.refreshAll(true);
    } catch (err) {
      this.toast.error('Consumer toggle failed', this.api.parseError(err).message);
    }
  }

  async toggleNotificationFailure(): Promise<void> {
    const next = !this.simulateNotifyFailure();
    try {
      await firstValueFrom(this.api.setNotificationFailureMode(next));
      this.simulateNotifyFailure.set(next);
      this.toast.success(
        next ? 'Notification failure simulated' : 'Notification service restored',
        next
          ? 'New order confirmations will retry and route to DLQ while orders still succeed.'
          : 'Requeue any DLQ items to deliver confirmations.',
      );
    } catch (err) {
      this.toast.error('Toggle failed', this.api.parseError(err).message);
    }
  }

  async triggerOutboxDispatch(): Promise<void> {
    try {
      const res = await firstValueFrom(this.api.dispatchOutbox());
      this.toast.success(
        'Outbox relay executed',
        `Claimed ${res.claimed}, published ${res.published}, failed ${res.failed}.`,
      );
      await this.refreshAll(true);
    } catch (err) {
      this.toast.error('Outbox dispatch failed', this.api.parseError(err).message);
    }
  }

  async replayDuplicate(outboxId: string): Promise<void> {
    try {
      const res = await firstValueFrom(this.api.replayOutboxEvent(outboxId));
      this.toast.success('Duplicate event replayed', res.message);
      await this.refreshAll(true);
    } catch (err) {
      this.toast.error('Replay failed', this.api.parseError(err).message);
    }
  }

  async requeueDlq(dlqId: string): Promise<void> {
    try {
      const res = await firstValueFrom(this.api.requeueDlqEvent(dlqId));
      this.toast.success('DLQ event requeued', `Sent back to ${res.targetQueue}.`);
      await this.refreshAll(true);
    } catch (err) {
      this.toast.error('Requeue failed', this.api.parseError(err).message);
    }
  }

  orderStatusClass(status: string): string {
    switch (status) {
      case 'CONFIRMED':
        return 'bg-emerald-50 text-emerald-800';
      case 'INSUFFICIENT_STOCK':
        return 'bg-rose-50 text-rose-800';
      case 'CANCELLED':
        return 'bg-slate-200 text-slate-700';
      default:
        return 'bg-amber-50 text-amber-800';
    }
  }
}
