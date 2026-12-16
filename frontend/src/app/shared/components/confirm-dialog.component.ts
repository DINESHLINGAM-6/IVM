import { Component, input, output } from '@angular/core';
import { FocusTrapDialogDirective } from '../directives/focus-trap-dialog.directive';

@Component({
  selector: 'app-confirm-dialog',
  standalone: true,
  imports: [FocusTrapDialogDirective],
  template: `
    @if (open()) {
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div
          class="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
          aria-hidden="true"
          (click)="cancelled.emit()"
        ></div>
        <div
          appDialogTrap
          (escapePressed)="cancelled.emit()"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-dialog-title"
          aria-describedby="confirm-dialog-message"
          class="relative z-10 w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
        >
          <div class="flex items-start gap-3">
            <div
              aria-hidden="true"
              class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-700"
            >
              <svg class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
              </svg>
            </div>
            <div class="flex-1">
              <h2 id="confirm-dialog-title" class="text-base font-semibold text-slate-900">
                {{ title() }}
              </h2>
              <p id="confirm-dialog-message" class="mt-1.5 text-sm leading-relaxed text-slate-700">
                {{ message() }}
              </p>
              @if (detailNote()) {
                <div class="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  {{ detailNote() }}
                </div>
              }
            </div>
          </div>

          <div class="mt-6 flex items-center justify-end gap-3">
            <button
              type="button"
              (click)="cancelled.emit()"
              [disabled]="loading()"
              class="min-h-11 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              (click)="confirmed.emit()"
              [disabled]="loading()"
              class="min-h-11 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-rose-700 disabled:opacity-50"
            >
              {{ loading() ? 'Deleting...' : confirmLabel() }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
})
export class ConfirmDialogComponent {
  open = input.required<boolean>();
  title = input.required<string>();
  message = input.required<string>();
  detailNote = input<string>('');
  confirmLabel = input<string>('Delete');
  loading = input<boolean>(false);

  confirmed = output<void>();
  cancelled = output<void>();
}
