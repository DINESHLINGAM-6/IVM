import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { Product, StockMovementType } from '../../core/models/inventory.models';
import { ApiService } from '../../core/services/api.service';
import { ToastService } from '../../core/services/toast.service';
import { StatusBadgeComponent } from '../../shared/components/status-badge.component';
import { FocusTrapDialogDirective } from '../../shared/directives/focus-trap-dialog.directive';

@Component({
  selector: 'app-stock-adjustment-modal',
  standalone: true,
  imports: [ReactiveFormsModule, StatusBadgeComponent, FocusTrapDialogDirective],
  template: `
    @if (product(); as prod) {
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div
          class="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
          aria-hidden="true"
          (click)="closed.emit()"
        ></div>

        <div
          appDialogTrap
          (escapePressed)="closed.emit()"
          role="dialog"
          aria-modal="true"
          aria-labelledby="stock-modal-title"
          class="relative z-10 w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl"
        >
          <!-- Header -->
          <div class="flex items-start justify-between border-b border-slate-200 px-6 py-4">
            <div>
              <div class="flex items-center gap-2">
                <span class="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
                  {{ prod.sku }}
                </span>
                <app-status-badge
                  [quantity]="prod.quantity"
                  [threshold]="prod.lowStockThreshold"
                />
              </div>
              <h2 id="stock-modal-title" class="mt-1.5 text-lg font-semibold text-slate-900">
                Adjust Stock — {{ prod.name }}
              </h2>
              <p class="mt-0.5 text-xs text-slate-600">
                Executes inside an ACID PostgreSQL transaction with <code class="font-mono">SELECT ... FOR UPDATE</code>.
              </p>
            </div>
            <button
              type="button"
              (click)="closed.emit()"
              aria-label="Close stock adjustment modal"
              class="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              <span aria-hidden="true">✕</span>
            </button>
          </div>

          <form [formGroup]="form" (ngSubmit)="onSubmit()" novalidate class="space-y-4 p-6">
            <!-- Operation Type Tabs -->
            <div
              role="tablist"
              aria-label="Adjustment type"
              class="grid grid-cols-3 gap-2 rounded-xl bg-slate-100 p-1"
            >
              @for (opt of movementTypes; track opt.value) {
                <button
                  type="button"
                  role="tab"
                  [attr.aria-selected]="selectedType() === opt.value"
                  (click)="setMovementType(opt.value)"
                  class="min-h-11 rounded-lg px-3 py-2 text-xs font-semibold transition-all"
                  [class]="
                    selectedType() === opt.value
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-700 hover:text-slate-900'
                  "
                >
                  {{ opt.label }}
                </button>
              }
            </div>

            <!-- Live Stock Delta Preview -->
            <div
              aria-live="polite"
              class="flex items-center justify-between rounded-xl border px-4 py-3"
              [class]="
                projectedQuantity() < 0
                  ? 'border-rose-200 bg-rose-50'
                  : 'border-slate-200 bg-slate-50'
              "
            >
              <div>
                <p class="text-[11px] font-medium uppercase tracking-wider text-slate-600">
                  Current
                </p>
                <p class="text-xl font-bold text-slate-900">{{ prod.quantity }}</p>
              </div>
              <div class="text-center">
                <p class="text-[11px] font-medium uppercase tracking-wider text-slate-600">
                  Delta
                </p>
                <p
                  class="font-mono text-base font-bold"
                  [class.text-emerald-700]="delta() > 0"
                  [class.text-rose-700]="delta() < 0"
                  [class.text-slate-600]="delta() === 0"
                >
                  {{ delta() > 0 ? '+' : '' }}{{ delta() }}
                </p>
              </div>
              <div class="text-right">
                <p class="text-[11px] font-medium uppercase tracking-wider text-slate-600">
                  Projected
                </p>
                <p
                  class="text-xl font-bold"
                  [class.text-rose-700]="projectedQuantity() < 0"
                  [class.text-slate-900]="projectedQuantity() >= 0"
                >
                  {{ projectedQuantity() }}
                </p>
              </div>
            </div>

            @if (projectedQuantity() < 0) {
              <div role="status" class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                Projected stock is below zero. Submitting will send the request to NestJS so you can observe the PostgreSQL <strong>409 Conflict ACID rollback</strong> live!
              </div>
            }

            @if (serverError()) {
              <div role="alert" class="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900">
                <p class="font-semibold">Transaction Rolled Back (HTTP {{ serverStatusCode() }})</p>
                <p class="mt-0.5">{{ serverError() }}</p>
              </div>
            }

            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label for="adj-amount" class="block text-xs font-semibold text-slate-700">
                  {{
                    selectedType() === 'ADJUSTMENT'
                      ? 'New Physical Count'
                      : 'Quantity Units'
                  }}
                  <span class="text-rose-700" aria-hidden="true">*</span>
                </label>
                <input
                  id="adj-amount"
                  type="number"
                  required
                  min="0"
                  step="1"
                  formControlName="amount"
                  [attr.aria-invalid]="form.controls.amount.touched && !!form.controls.amount.errors"
                  class="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              <div>
                <label for="adj-ref" class="block text-xs font-semibold text-slate-700">
                  Reference Code
                </label>
                <input
                  id="adj-ref"
                  type="text"
                  formControlName="referenceCode"
                  placeholder="e.g. PO-8421 / INV-19"
                  class="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
            </div>

            <div>
              <label for="adj-reason" class="block text-xs font-semibold text-slate-700">
                Audit Reason <span class="text-rose-700" aria-hidden="true">*</span>
              </label>
              <input
                id="adj-reason"
                type="text"
                required
                formControlName="reason"
                placeholder="e.g. Vendor restock delivery / Engineering team allocation"
                [attr.aria-invalid]="form.controls.reason.touched && !!form.controls.reason.errors"
                [attr.aria-describedby]="form.controls.reason.touched && form.controls.reason.errors ? 'adj-reason-err' : null"
                class="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
              @if (form.controls.reason.touched && form.controls.reason.errors) {
                <p id="adj-reason-err" role="alert" class="mt-1 text-xs font-medium text-rose-700">
                  Reason is required (minimum 3 characters).
                </p>
              }
            </div>

            <div class="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
              <button
                type="button"
                (click)="closed.emit()"
                [disabled]="saving()"
                class="min-h-11 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                [disabled]="saving()"
                class="min-h-11 rounded-lg px-5 py-2 text-sm font-semibold text-white shadow-xs disabled:opacity-50"
                [class]="
                  selectedType() === 'OUT'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-indigo-600 hover:bg-indigo-700'
                "
              >
                {{ saving() ? 'Executing Transaction...' : 'Commit Adjustment' }}
              </button>
            </div>
          </form>
        </div>
      </div>
    }
  `,
})
export class StockAdjustmentModalComponent {
  private readonly fb = inject(FormBuilder);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);

  product = input<Product | null>(null);
  defaultType = input<StockMovementType>('IN');

  closed = output<void>();
  adjusted = output<Product>();

  readonly movementTypes: Array<{ value: StockMovementType; label: string }> = [
    { value: 'IN', label: '+ Stock In' },
    { value: 'OUT', label: '− Stock Out' },
    { value: 'ADJUSTMENT', label: '= Cycle Count' },
  ];

  readonly selectedType = signal<StockMovementType>('IN');
  readonly amountSignal = signal<number>(5);
  readonly saving = signal(false);
  readonly serverError = signal<string | null>(null);
  readonly serverStatusCode = signal<number | null>(null);

  readonly form = this.fb.nonNullable.group({
    amount: [5, [Validators.required, Validators.min(0)]],
    reason: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(255)]],
    referenceCode: [''],
  });

  readonly delta = computed(() => {
    const prod = this.product();
    if (!prod) return 0;
    const amt = Number(this.amountSignal()) || 0;
    switch (this.selectedType()) {
      case 'IN':
        return amt;
      case 'OUT':
        return -amt;
      case 'ADJUSTMENT':
        return amt - prod.quantity;
    }
  });

  readonly projectedQuantity = computed(() => {
    const prod = this.product();
    return prod ? prod.quantity + this.delta() : 0;
  });

  constructor() {
    this.form.controls.amount.valueChanges.subscribe((val) => {
      this.amountSignal.set(Number(val) || 0);
    });

    effect(() => {
      const prod = this.product();
      if (!prod) return;
      const initialType = this.defaultType();
      this.selectedType.set(initialType);
      const initialAmount = initialType === 'ADJUSTMENT' ? prod.quantity : 5;
      this.amountSignal.set(initialAmount);
      this.serverError.set(null);
      this.serverStatusCode.set(null);

      this.form.reset({
        amount: initialAmount,
        reason:
          initialType === 'IN'
            ? 'Supplier restock delivery'
            : initialType === 'OUT'
              ? 'Order fulfillment'
              : 'Physical inventory cycle count',
        referenceCode: '',
      });
    });
  }

  setMovementType(type: StockMovementType): void {
    this.selectedType.set(type);
    this.serverError.set(null);
    const prod = this.product();
    if (type === 'ADJUSTMENT' && prod) {
      this.form.patchValue({ amount: prod.quantity });
      this.amountSignal.set(prod.quantity);
    }
  }

  async onSubmit(): Promise<void> {
    const prod = this.product();
    if (!prod) return;

    this.form.markAllAsTouched();
    this.serverError.set(null);
    if (this.form.invalid) return;

    const raw = this.form.getRawValue();
    this.saving.set(true);

    try {
      const res = await firstValueFrom(
        this.api.adjustStock(prod.id, {
          type: this.selectedType(),
          amount: Math.trunc(Number(raw.amount)),
          reason: raw.reason.trim(),
          referenceCode: raw.referenceCode.trim() || undefined,
        }),
      );

      this.toast.success(
        'Stock transaction committed',
        `${res.product.sku}: ${res.movement.previousQuantity} → ${res.movement.newQuantity} units.`,
      );
      this.adjusted.emit(res.product);
    } catch (err) {
      const parsed = this.api.parseError(err);
      this.serverError.set(parsed.message);
      this.serverStatusCode.set(parsed.statusCode);
    } finally {
      this.saving.set(false);
    }
  }
}
