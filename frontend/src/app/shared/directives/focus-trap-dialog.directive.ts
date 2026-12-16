import {
  Directive,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  inject,
  output,
} from '@angular/core';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/**
 * Provides accessible modal/drawer keyboard behavior:
 * - Captures and restores prior focus on close
 * - Moves initial focus inside the dialog
 * - Traps Tab / Shift+Tab focus within the dialog
 * - Emits escapePressed on Escape key
 */
@Directive({
  selector: '[appDialogTrap]',
  standalone: true,
})
export class FocusTrapDialogDirective implements OnInit, OnDestroy {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly escapePressed = output<void>();

  private previousFocus: HTMLElement | null = null;

  ngOnInit(): void {
    const active = document.activeElement;
    this.previousFocus = active instanceof HTMLElement ? active : null;

    queueMicrotask(() => {
      const container = this.el.nativeElement;
      const focusables = this.getFocusableElements();
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        if (!container.hasAttribute('tabindex')) {
          container.setAttribute('tabindex', '-1');
        }
        container.focus();
      }
    });
  }

  ngOnDestroy(): void {
    if (this.previousFocus && document.contains(this.previousFocus)) {
      this.previousFocus.focus();
    }
  }

  @HostListener('keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.stopPropagation();
      this.escapePressed.emit();
      return;
    }

    if (event.key !== 'Tab') {
      return;
    }

    const focusables = this.getFocusableElements();
    if (focusables.length === 0) {
      event.preventDefault();
      return;
    }

    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;

    if (event.shiftKey) {
      if (active === first || !this.el.nativeElement.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || !this.el.nativeElement.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  }

  private getFocusableElements(): HTMLElement[] {
    return Array.from(
      this.el.nativeElement.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
    ).filter((node) => node.offsetParent !== null || node === document.activeElement);
  }
}
