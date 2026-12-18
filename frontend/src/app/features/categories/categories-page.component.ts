import { CurrencyPipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { Category } from '../../core/models/inventory.models';
import { ApiService } from '../../core/services/api.service';
import { ToastService } from '../../core/services/toast.service';
import { ConfirmDialogComponent } from '../../shared/components/confirm-dialog.component';
import { FocusTrapDialogDirective } from '../../shared/directives/focus-trap-dialog.directive';

@Component({
  selector: 'app-categories-page',
  standalone: true,
  imports: [
    CurrencyPipe,
    ReactiveFormsModule,
    ConfirmDialogComponent,
    FocusTrapDialogDirective,
  ],
  template: `
    <div class="space-y-6">
      <!-- Header -->
      <div class="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 class="text-2xl font-bold tracking-tight text-slate-900">
            Category Management
          </h1>
          <p class="mt-1 text-sm text-slate-600">
            Parent table in a 1:N relationship with <code class="font-mono">products</code> using <code class="font-mono">ON DELETE RESTRICT</code>.
          </p>
        </div>
        <button
          type="button"
          (click)="openCreate()"
          [disabled]="!auth.canManageInventory()"
          [title]="auth.canManageInventory() ? 'Create a new category' : 'Requires Manager or Admin role'"
          class="inline-flex min-h-11 items-center justify-center rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-45"
        >
          + New Category
        </button>
      </div>

      @if (auth.authenticated() && !auth.canDeleteInventory()) {
        <div
          class="rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-sky-900"
        >
          <strong>RBAC Policy Active:</strong>
          @if (auth.canManageInventory()) {
            Signed in as <strong>Manager</strong> — create &amp; edit permitted; category deletion requires <strong>Admin</strong>.
          } @else {
            Signed in as <strong>Employee</strong> — read-only category access.
          }
        </div>
      }

      @if (fkConflictBanner()) {
        <div
          role="alert"
          class="flex items-start justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900"
        >
          <div>
            <p class="font-semibold">
              Foreign Key Integrity Triggered (409 Conflict — ON DELETE RESTRICT)
            </p>
            <p class="mt-1 text-xs leading-relaxed text-amber-900">
              {{ fkConflictBanner() }}
            </p>
          </div>
          <button
            type="button"
            (click)="fkConflictBanner.set(null)"
            class="min-h-10 rounded-md px-3 py-1.5 text-xs font-semibold hover:bg-amber-100"
          >
            Dismiss
          </button>
        </div>
      }

      @if (loading()) {
        <div role="status" class="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-600">
          Loading categories...
        </div>
      } @else {
        <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          @for (cat of categories(); track cat.id) {
            <article class="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:shadow-md">
              <div>
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      class="h-4 w-4 rounded-md shadow-xs"
                      [style.background-color]="cat.color"
                    ></span>
                    <h2 class="text-base font-semibold text-slate-900">{{ cat.name }}</h2>
                  </div>
                  <span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                    {{ cat.productCount }} SKUs
                  </span>
                </div>
                <p class="mt-2 text-xs leading-relaxed text-slate-600">
                  {{ cat.description || 'No description provided.' }}
                </p>
              </div>

              <div class="mt-5 space-y-3 border-t border-slate-100 pt-4">
                <div class="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 text-xs">
                  <div>
                    <span class="text-slate-600">Units in Stock</span>
                    <p class="mt-0.5 font-mono text-sm font-bold text-slate-900">
                      {{ cat.totalUnits }}
                    </p>
                  </div>
                  <div class="text-right">
                    <span class="text-slate-600">Valuation</span>
                    <p class="mt-0.5 font-mono text-sm font-bold text-slate-900">
                      {{ cat.totalValue | currency }}
                    </p>
                  </div>
                </div>

                <div class="flex items-center gap-2">
                  <button
                    type="button"
                    (click)="openEdit(cat)"
                    [disabled]="!auth.canManageInventory()"
                    [attr.aria-label]="'Edit category ' + cat.name"
                    class="min-h-10 flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    (click)="confirmDelete(cat)"
                    [disabled]="!auth.canDeleteInventory()"
                    [attr.aria-label]="'Delete category ' + cat.name"
                    class="min-h-10 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    Delete
                  </button>
                </div>
              </div>
            </article>
          }
        </div>
      }
    </div>

    <!-- Category Modal -->
    @if (modalOpen()) {
      <div class="fixed inset-0 z-40 flex items-center justify-center p-4">
        <div
          class="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
          aria-hidden="true"
          (click)="modalOpen.set(false)"
        ></div>

        <div
          appDialogTrap
          (escapePressed)="modalOpen.set(false)"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cat-modal-title"
          class="relative z-10 w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
        >
          <div class="flex items-start justify-between gap-2">
            <div>
              <h2 id="cat-modal-title" class="text-lg font-semibold text-slate-900">
                {{ editingCategory() ? 'Edit Category' : 'Create Category' }}
              </h2>
              <p class="mt-0.5 text-xs text-slate-600">
                Category names enforce a PostgreSQL <code class="font-mono">UNIQUE</code> constraint.
              </p>
            </div>
            <button
              type="button"
              (click)="modalOpen.set(false)"
              aria-label="Close category modal"
              class="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              <span aria-hidden="true">✕</span>
            </button>
          </div>

          <form [formGroup]="form" (ngSubmit)="onSubmit()" novalidate class="mt-4 space-y-4">
            @if (serverError()) {
              <div role="alert" class="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900">
                {{ serverError() }}
              </div>
            }

            <div>
              <label for="cat-name" class="block text-xs font-semibold text-slate-700">
                Name <span class="text-rose-700" aria-hidden="true">*</span>
              </label>
              <input
                id="cat-name"
                type="text"
                required
                formControlName="name"
                placeholder="e.g. Audio & Conferencing"
                [attr.aria-invalid]="form.controls.name.touched && !!form.controls.name.errors"
                [attr.aria-describedby]="form.controls.name.touched && form.controls.name.errors ? 'cat-name-err' : null"
                class="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
              @if (form.controls.name.touched && form.controls.name.errors) {
                <p id="cat-name-err" role="alert" class="mt-1 text-xs font-medium text-rose-700">
                  Category name is required (2–80 characters).
                </p>
              }
            </div>

            <div>
              <label for="cat-desc" class="block text-xs font-semibold text-slate-700">Description</label>
              <textarea
                id="cat-desc"
                rows="2"
                formControlName="description"
                class="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              ></textarea>
            </div>

            <div>
              <span id="cat-color-label" class="block text-xs font-semibold text-slate-700">Tag Color</span>
              <div
                role="group"
                aria-labelledby="cat-color-label"
                class="mt-2 flex flex-wrap gap-1.5"
              >
                @for (swatch of swatches; track swatch.hex) {
                  <button
                    type="button"
                    (click)="form.patchValue({ color: swatch.hex })"
                    [attr.aria-label]="'Select ' + swatch.label + ' color'"
                    [attr.aria-pressed]="form.controls.color.value === swatch.hex"
                    class="inline-flex h-11 w-11 items-center justify-center rounded-full border transition hover:bg-slate-100"
                    [class.border-slate-900]="form.controls.color.value === swatch.hex"
                    [class.bg-slate-100]="form.controls.color.value === swatch.hex"
                    [class.border-transparent]="form.controls.color.value !== swatch.hex"
                  >
                    <span
                      aria-hidden="true"
                      class="h-6 w-6 rounded-full shadow-xs"
                      [style.background-color]="swatch.hex"
                    ></span>
                  </button>
                }
              </div>
            </div>

            <div class="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
              <button
                type="button"
                (click)="modalOpen.set(false)"
                class="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                [disabled]="saving()"
                class="min-h-11 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {{ saving() ? 'Saving...' : editingCategory() ? 'Save Changes' : 'Create Category' }}
              </button>
            </div>
          </form>
        </div>
      </div>
    }

    <app-confirm-dialog
      [open]="deleteTarget() !== null"
      title="Delete Category?"
      [message]="'Delete category ' + (deleteTarget()?.name ?? '') + '?'"
      [detailNote]="
        (deleteTarget()?.productCount ?? 0) > 0
          ? 'This category currently owns ' + (deleteTarget()?.productCount ?? 0) + ' product(s). Submitting will demonstrate PostgreSQL ON DELETE RESTRICT returning 409 Conflict.'
          : 'This category has 0 linked products and can be safely removed.'
      "
      confirmLabel="Delete Category"
      [loading]="deleting()"
      (cancelled)="deleteTarget.set(null)"
      (confirmed)="executeDelete()"
    />
  `,
})
export class CategoriesPageComponent implements OnInit {
  readonly auth = inject(AuthService);
  private readonly fb = inject(FormBuilder);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);

  readonly swatches = [
    { hex: '#6366f1', label: 'Indigo' },
    { hex: '#0ea5e9', label: 'Sky Blue' },
    { hex: '#10b981', label: 'Emerald' },
    { hex: '#f59e0b', label: 'Amber' },
    { hex: '#ec4899', label: 'Pink' },
    { hex: '#8b5cf6', label: 'Violet' },
    { hex: '#ef4444', label: 'Rose Red' },
    { hex: '#14b8a6', label: 'Teal' },
  ];

  readonly loading = signal(true);
  readonly categories = signal<Category[]>([]);
  readonly modalOpen = signal(false);
  readonly editingCategory = signal<Category | null>(null);
  readonly saving = signal(false);
  readonly serverError = signal<string | null>(null);
  readonly deleteTarget = signal<Category | null>(null);
  readonly deleting = signal(false);
  readonly fkConflictBanner = signal<string | null>(null);

  readonly form = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(80)]],
    description: [''],
    color: ['#6366f1', [Validators.required]],
  });

  async ngOnInit(): Promise<void> {
    await this.loadCategories();
  }

  async loadCategories(): Promise<void> {
    this.loading.set(true);
    try {
      this.categories.set(await firstValueFrom(this.api.getCategories()));
    } catch (err) {
      this.toast.error('Failed to load categories', this.api.parseError(err).message);
    } finally {
      this.loading.set(false);
    }
  }

  openCreate(): void {
    this.editingCategory.set(null);
    this.serverError.set(null);
    this.form.reset({ name: '', description: '', color: '#6366f1' });
    this.modalOpen.set(true);
  }

  openEdit(cat: Category): void {
    this.editingCategory.set(cat);
    this.serverError.set(null);
    this.form.reset({
      name: cat.name,
      description: cat.description ?? '',
      color: cat.color,
    });
    this.modalOpen.set(true);
  }

  async onSubmit(): Promise<void> {
    this.form.markAllAsTouched();
    this.serverError.set(null);
    if (this.form.invalid) return;

    const raw = this.form.getRawValue();
    this.saving.set(true);

    try {
      const existing = this.editingCategory();
      if (existing) {
        const updated = await firstValueFrom(
          this.api.updateCategory(existing.id, {
            name: raw.name.trim(),
            description: raw.description.trim() || undefined,
            color: raw.color,
          }),
        );
        this.toast.success('Category updated', `${updated.name} saved.`);
      } else {
        const created = await firstValueFrom(
          this.api.createCategory({
            name: raw.name.trim(),
            description: raw.description.trim() || undefined,
            color: raw.color,
          }),
        );
        this.toast.success('Category created', `${created.name} added.`);
      }
      this.modalOpen.set(false);
      await this.loadCategories();
    } catch (err) {
      this.serverError.set(this.api.parseError(err).message);
    } finally {
      this.saving.set(false);
    }
  }

  confirmDelete(cat: Category): void {
    this.fkConflictBanner.set(null);
    this.deleteTarget.set(cat);
  }

  async executeDelete(): Promise<void> {
    const target = this.deleteTarget();
    if (!target) return;
    this.deleting.set(true);

    try {
      await firstValueFrom(this.api.deleteCategory(target.id));
      this.toast.success('Category deleted', `${target.name} was removed.`);
      this.deleteTarget.set(null);
      await this.loadCategories();
    } catch (err) {
      const parsed = this.api.parseError(err);
      this.deleteTarget.set(null);
      if (parsed.statusCode === 409) {
        this.fkConflictBanner.set(parsed.message);
        this.toast.warning('Delete blocked (409 Conflict)', parsed.message);
      } else {
        this.toast.error('Delete failed', parsed.message);
      }
    } finally {
      this.deleting.set(false);
    }
  }
}
