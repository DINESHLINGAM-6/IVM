import { Component, effect, inject, input, output, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { Category, Product } from '../../core/models/inventory.models';
import { ApiService } from '../../core/services/api.service';
import { ToastService } from '../../core/services/toast.service';
import { FocusTrapDialogDirective } from '../../shared/directives/focus-trap-dialog.directive';

@Component({
  selector: 'app-product-drawer',
  standalone: true,
  imports: [ReactiveFormsModule, FocusTrapDialogDirective],
  template: `
    @if (open()) {
      <div class="fixed inset-0 z-40 flex justify-end">
        <div
          class="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
          aria-hidden="true"
          (click)="closed.emit()"
        ></div>

        <div
          appDialogTrap
          (escapePressed)="closed.emit()"
          role="dialog"
          aria-modal="true"
          aria-labelledby="product-drawer-title"
          class="relative z-10 flex h-full w-full max-w-lg flex-col bg-white shadow-2xl"
        >
          <!-- Header -->
          <div class="flex items-center justify-between border-b border-slate-200 px-6 py-4">
            <div>
              <h2 id="product-drawer-title" class="text-lg font-semibold text-slate-900">
                {{ editingProduct() ? 'Edit Product Metadata' : 'Create New Product' }}
              </h2>
              <p class="mt-0.5 text-xs text-slate-600">
                {{
                  editingProduct()
                    ? 'Updates execute PATCH /api/products/:id (quantity is protected by ACID stock adjustments).'
                    : 'Creates product + opening stock ledger entry inside one PostgreSQL transaction.'
                }}
              </p>
            </div>
            <button
              type="button"
              (click)="closed.emit()"
              aria-label="Close product form"
              class="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              <span aria-hidden="true">✕</span>
            </button>
          </div>

          <!-- Form Body -->
          <form
            [formGroup]="form"
            (ngSubmit)="onSubmit()"
            novalidate
            class="flex flex-1 flex-col justify-between overflow-y-auto p-6"
          >
            <div class="space-y-4">
              @if (serverBannerError()) {
                <div role="alert" class="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900">
                  <p class="font-semibold">API Error ({{ serverStatusCode() }})</p>
                  <p class="mt-0.5">{{ serverBannerError() }}</p>
                </div>
              }

              <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label for="prod-sku" class="block text-xs font-semibold text-slate-700">
                    SKU <span class="text-rose-700" aria-hidden="true">*</span>
                  </label>
                  <input
                    id="prod-sku"
                    type="text"
                    required
                    formControlName="sku"
                    placeholder="e.g. WS-MBP-16"
                    [attr.aria-invalid]="!!fieldError('sku')"
                    [attr.aria-describedby]="fieldError('sku') ? 'prod-sku-err' : null"
                    class="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase text-slate-900 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                  @if (fieldError('sku'); as err) {
                    <p id="prod-sku-err" role="alert" class="mt-1 text-xs font-medium text-rose-700">{{ err }}</p>
                  }
                </div>

                <div>
                  <label for="prod-category" class="block text-xs font-semibold text-slate-700">
                    Category <span class="text-rose-700" aria-hidden="true">*</span>
                  </label>
                  <select
                    id="prod-category"
                    required
                    formControlName="categoryId"
                    [attr.aria-invalid]="!!fieldError('categoryId')"
                    [attr.aria-describedby]="fieldError('categoryId') ? 'prod-category-err' : null"
                    class="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  >
                    <option value="">Select category...</option>
                    @for (cat of categories(); track cat.id) {
                      <option [value]="cat.id">{{ cat.name }}</option>
                    }
                  </select>
                  @if (fieldError('categoryId'); as err) {
                    <p id="prod-category-err" role="alert" class="mt-1 text-xs font-medium text-rose-700">{{ err }}</p>
                  }
                </div>
              </div>

              <div>
                <label for="prod-name" class="block text-xs font-semibold text-slate-700">
                  Product Name <span class="text-rose-700" aria-hidden="true">*</span>
                </label>
                <input
                  id="prod-name"
                  type="text"
                  required
                  formControlName="name"
                  placeholder="e.g. UltraSharp 32&quot; 4K Monitor"
                  [attr.aria-invalid]="!!fieldError('name')"
                  [attr.aria-describedby]="fieldError('name') ? 'prod-name-err' : null"
                  class="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
                @if (fieldError('name'); as err) {
                  <p id="prod-name-err" role="alert" class="mt-1 text-xs font-medium text-rose-700">{{ err }}</p>
                }
              </div>

              <div>
                <label for="prod-desc" class="block text-xs font-semibold text-slate-700">
                  Description
                </label>
                <textarea
                  id="prod-desc"
                  rows="3"
                  formControlName="description"
                  placeholder="Specs, supplier notes, or warehouse bin location..."
                  [attr.aria-invalid]="!!fieldError('description')"
                  [attr.aria-describedby]="fieldError('description') ? 'prod-desc-err' : null"
                  class="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                ></textarea>
                @if (fieldError('description'); as err) {
                  <p id="prod-desc-err" role="alert" class="mt-1 text-xs font-medium text-rose-700">{{ err }}</p>
                }
              </div>

              <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label for="prod-price" class="block text-xs font-semibold text-slate-700">
                    Unit Price ($) <span class="text-rose-700" aria-hidden="true">*</span>
                  </label>
                  <input
                    id="prod-price"
                    type="number"
                    required
                    step="0.01"
                    min="0"
                    formControlName="price"
                    [attr.aria-invalid]="!!fieldError('price')"
                    [attr.aria-describedby]="fieldError('price') ? 'prod-price-err' : null"
                    class="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                  @if (fieldError('price'); as err) {
                    <p id="prod-price-err" role="alert" class="mt-1 text-xs font-medium text-rose-700">{{ err }}</p>
                  }
                </div>

                @if (!editingProduct()) {
                  <div>
                    <label for="prod-qty" class="block text-xs font-semibold text-slate-700">
                      Opening Stock
                    </label>
                    <input
                      id="prod-qty"
                      type="number"
                      min="0"
                      step="1"
                      formControlName="quantity"
                      [attr.aria-invalid]="!!fieldError('quantity')"
                      [attr.aria-describedby]="fieldError('quantity') ? 'prod-qty-err' : null"
                      class="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    />
                    @if (fieldError('quantity'); as err) {
                      <p id="prod-qty-err" role="alert" class="mt-1 text-xs font-medium text-rose-700">{{ err }}</p>
                    }
                  </div>
                } @else {
                  <div>
                    <span id="prod-current-stock-label" class="block text-xs font-semibold text-slate-600">
                      Current Stock
                    </span>
                    <div
                      aria-labelledby="prod-current-stock-label"
                      class="mt-1.5 flex min-h-11 items-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-700"
                    >
                      {{ editingProduct()?.quantity }} units
                    </div>
                  </div>
                }

                <div>
                  <label for="prod-threshold" class="block text-xs font-semibold text-slate-700">
                    Low-Stock Alert
                  </label>
                  <input
                    id="prod-threshold"
                    type="number"
                    min="0"
                    step="1"
                    formControlName="lowStockThreshold"
                    [attr.aria-invalid]="!!fieldError('lowStockThreshold')"
                    [attr.aria-describedby]="fieldError('lowStockThreshold') ? 'prod-threshold-err' : null"
                    class="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                  @if (fieldError('lowStockThreshold'); as err) {
                    <p id="prod-threshold-err" role="alert" class="mt-1 text-xs font-medium text-rose-700">{{ err }}</p>
                  }
                </div>
              </div>
            </div>

            <!-- Footer Actions -->
            <div class="mt-6 flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
              <button
                type="button"
                (click)="closed.emit()"
                [disabled]="saving()"
                class="min-h-11 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                [disabled]="saving()"
                class="min-h-11 rounded-lg bg-indigo-600 px-5 py-2 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-50"
              >
                {{
                  saving()
                    ? 'Saving...'
                    : editingProduct()
                      ? 'Save Changes'
                      : 'Create Product'
                }}
              </button>
            </div>
          </form>
        </div>
      </div>
    }
  `,
})
export class ProductDrawerComponent {
  private readonly fb = inject(FormBuilder);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);

  open = input.required<boolean>();
  editingProduct = input<Product | null>(null);
  categories = input.required<Category[]>();

  closed = output<void>();
  saved = output<Product>();

  readonly saving = signal(false);
  readonly serverBannerError = signal<string | null>(null);
  readonly serverStatusCode = signal<number | null>(null);
  readonly serverFieldErrors = signal<Record<string, string[]>>({});

  readonly form = this.fb.nonNullable.group({
    sku: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(50)]],
    name: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(140)]],
    description: [''],
    price: [0, [Validators.required, Validators.min(0)]],
    quantity: [0, [Validators.min(0)]],
    lowStockThreshold: [10, [Validators.required, Validators.min(0)]],
    categoryId: ['', [Validators.required]],
  });

  constructor() {
    effect(() => {
      if (!this.open()) return;
      this.serverBannerError.set(null);
      this.serverStatusCode.set(null);
      this.serverFieldErrors.set({});

      const product = this.editingProduct();
      if (product) {
        this.form.reset({
          sku: product.sku,
          name: product.name,
          description: product.description ?? '',
          price: product.price,
          quantity: product.quantity,
          lowStockThreshold: product.lowStockThreshold,
          categoryId: product.categoryId,
        });
      } else {
        this.form.reset({
          sku: '',
          name: '',
          description: '',
          price: 0,
          quantity: 10,
          lowStockThreshold: 5,
          categoryId: this.categories()[0]?.id ?? '',
        });
      }
    });
  }

  fieldError(controlName: string): string | null {
    const serverMsgs = this.serverFieldErrors()[controlName];
    if (serverMsgs && serverMsgs.length > 0) {
      return serverMsgs[0];
    }

    const ctrl = this.form.get(controlName);
    if (!ctrl || !ctrl.touched || !ctrl.errors) return null;

    if (ctrl.errors['required']) return 'This field is required.';
    if (ctrl.errors['minlength']) {
      return `Minimum ${ctrl.errors['minlength'].requiredLength} characters required.`;
    }
    if (ctrl.errors['min']) {
      return `Value must be at least ${ctrl.errors['min'].min}.`;
    }
    return 'Invalid input.';
  }

  async onSubmit(): Promise<void> {
    this.form.markAllAsTouched();
    this.serverBannerError.set(null);
    this.serverFieldErrors.set({});

    if (this.form.invalid) {
      return;
    }

    const raw = this.form.getRawValue();
    this.saving.set(true);

    try {
      const existing = this.editingProduct();
      let result: Product;

      if (existing) {
        result = await firstValueFrom(
          this.api.updateProduct(existing.id, {
            sku: raw.sku.trim().toUpperCase(),
            name: raw.name.trim(),
            description: raw.description.trim() || undefined,
            price: Number(raw.price),
            lowStockThreshold: Number(raw.lowStockThreshold),
            categoryId: raw.categoryId,
          }),
        );
        this.toast.success('Product updated', `${result.name} (${result.sku}) saved.`);
      } else {
        result = await firstValueFrom(
          this.api.createProduct({
            sku: raw.sku.trim().toUpperCase(),
            name: raw.name.trim(),
            description: raw.description.trim() || undefined,
            price: Number(raw.price),
            quantity: Number(raw.quantity ?? 0),
            lowStockThreshold: Number(raw.lowStockThreshold),
            categoryId: raw.categoryId,
          }),
        );
        this.toast.success('Product created', `${result.name} (${result.sku}) added to PostgreSQL.`);
      }

      this.saved.emit(result);
    } catch (err) {
      const parsed = this.api.parseError(err);
      this.serverBannerError.set(parsed.message);
      this.serverStatusCode.set(parsed.statusCode);
      this.serverFieldErrors.set(parsed.fieldErrors);
    } finally {
      this.saving.set(false);
    }
  }
}
