import { Component, computed, input } from '@angular/core';

@Component({
  selector: 'app-status-badge',
  standalone: true,
  template: `
    <span
      class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset"
      [class]="badgeClasses()"
    >
      <span aria-hidden="true" class="h-1.5 w-1.5 rounded-full" [class]="dotClasses()"></span>
      {{ label() }}
    </span>
  `,
})
export class StatusBadgeComponent {
  quantity = input.required<number>();
  threshold = input.required<number>();

  readonly status = computed<'out' | 'low' | 'healthy'>(() => {
    if (this.quantity() <= 0) return 'out';
    if (this.quantity() <= this.threshold()) return 'low';
    return 'healthy';
  });

  readonly label = computed(() => {
    switch (this.status()) {
      case 'out':
        return 'Out of Stock';
      case 'low':
        return 'Low Stock';
      default:
        return 'In Stock';
    }
  });

  readonly badgeClasses = computed(() => {
    switch (this.status()) {
      case 'out':
        return 'bg-rose-50 text-rose-700 ring-rose-600/20';
      case 'low':
        return 'bg-amber-50 text-amber-800 ring-amber-600/20';
      default:
        return 'bg-emerald-50 text-emerald-700 ring-emerald-600/20';
    }
  });

  readonly dotClasses = computed(() => {
    switch (this.status()) {
      case 'out':
        return 'bg-rose-500';
      case 'low':
        return 'bg-amber-500';
      default:
        return 'bg-emerald-500';
    }
  });
}
