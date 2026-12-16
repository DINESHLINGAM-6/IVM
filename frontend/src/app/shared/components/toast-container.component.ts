import { Component, inject } from '@angular/core';
import { ToastService, ToastType } from '../../core/services/toast.service';

@Component({
  selector: 'app-toast-container',
  standalone: true,
  template: `
    <div
      class="pointer-events-none fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2.5 px-4 sm:px-0"
      aria-live="polite"
      aria-atomic="true"
    >
      @for (toast of toastService.toasts(); track toast.id) {
        <div
          [attr.role]="toast.type === 'error' ? 'alert' : 'status'"
          class="pointer-events-auto flex items-start gap-3 rounded-xl border bg-white p-4 shadow-lg ring-1 ring-slate-900/5 transition-all"
          [class]="containerBorder(toast.type)"
        >
          <div
            aria-hidden="true"
            class="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold"
            [class]="iconBadge(toast.type)"
          >
            @switch (toast.type) {
              @case ('success') { ✓ }
              @case ('error') { ! }
              @case ('warning') { ⚠ }
              @default { i }
            }
          </div>
          <div class="min-w-0 flex-1">
            <p class="text-sm font-semibold text-slate-900">{{ toast.title }}</p>
            <p class="mt-0.5 text-xs leading-relaxed text-slate-700">
              {{ toast.message }}
            </p>
          </div>
          <button
            type="button"
            (click)="toastService.dismiss(toast.id)"
            class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            [attr.aria-label]="'Dismiss ' + toast.title"
          >
            <span aria-hidden="true">✕</span>
          </button>
        </div>
      }
    </div>
  `,
})
export class ToastContainerComponent {
  readonly toastService = inject(ToastService);

  containerBorder(type: ToastType): string {
    switch (type) {
      case 'success':
        return 'border-emerald-200';
      case 'error':
        return 'border-rose-200';
      case 'warning':
        return 'border-amber-200';
      default:
        return 'border-indigo-200';
    }
  }

  iconBadge(type: ToastType): string {
    switch (type) {
      case 'success':
        return 'bg-emerald-100 text-emerald-800';
      case 'error':
        return 'bg-rose-100 text-rose-800';
      case 'warning':
        return 'bg-amber-100 text-amber-900';
      default:
        return 'bg-indigo-100 text-indigo-800';
    }
  }
}
