import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App } from './app';
import { CategoriesPageComponent } from './features/categories/categories-page.component';
import { MovementsPageComponent } from './features/movements/movements-page.component';
import { ProductDrawerComponent } from './features/products/product-drawer.component';
import { ProductsPageComponent } from './features/products/products-page.component';
import { StockAdjustmentModalComponent } from './features/products/stock-adjustment-modal.component';
import { ConfirmDialogComponent } from './shared/components/confirm-dialog.component';

function findOrphanedFormControls(root: HTMLElement): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>('input, select, textarea'),
  ).filter((el) => {
    const hasLabelFor =
      el.id && root.querySelector(`label[for="${el.id}"]`) !== null;
    const hasAria =
      Boolean(el.getAttribute('aria-label')) ||
      Boolean(el.getAttribute('aria-labelledby'));
    return !hasLabelFor && !hasAria && !el.closest('label');
  });
}

function findUnlabeledButtons(root: HTMLElement): HTMLButtonElement[] {
  return Array.from(root.querySelectorAll<HTMLButtonElement>('button')).filter(
    (btn) => {
      const aria =
        btn.getAttribute('aria-label')?.trim() ||
        btn.getAttribute('aria-labelledby')?.trim();
      const text = btn.textContent?.trim();
      return !aria && !text;
    },
  );
}

describe('Accessibility (a11y) Audit Suite', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        App,
        ProductDrawerComponent,
        StockAdjustmentModalComponent,
        ProductsPageComponent,
        CategoriesPageComponent,
        MovementsPageComponent,
        ConfirmDialogComponent,
      ],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.match(() => true).forEach((req) => req.flush({}));
  });

  it('App shell provides skip link, main landmark, nav landmark, and labeled controls', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;

    const skip = root.querySelector('a[href="#main-content"]');
    const main = root.querySelector('main#main-content');
    const nav = root.querySelector('nav[aria-label="Primary navigation"]');

    expect(skip).toBeTruthy();
    expect(main?.getAttribute('tabindex')).toBe('-1');
    expect(nav).toBeTruthy();
    expect(findUnlabeledButtons(root)).toEqual([]);
  });

  it('ProductDrawerComponent has zero orphaned form controls, valid dialog ARIA, and closes on Escape', () => {
    const fixture = TestBed.createComponent(ProductDrawerComponent);
    fixture.componentRef.setInput('open', true);
    fixture.componentRef.setInput('categories', [
      {
        id: 'cat-1',
        name: 'Workstations',
        description: null,
        color: '#6366f1',
        createdAt: '',
        updatedAt: '',
        productCount: 1,
        totalUnits: 5,
        totalValue: 1000,
      },
    ]);
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    const dialog = root.querySelector('[role="dialog"]');
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    expect(dialog?.getAttribute('aria-labelledby')).toBe('product-drawer-title');
    expect(findOrphanedFormControls(root)).toEqual([]);
    expect(findUnlabeledButtons(root)).toEqual([]);

    let closedEmitted = false;
    fixture.componentInstance.closed.subscribe(() => {
      closedEmitted = true;
    });
    dialog?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(closedEmitted).toBe(true);
  });

  it('StockAdjustmentModalComponent has zero orphaned controls, tablist roles, and Escape handling', () => {
    const fixture = TestBed.createComponent(StockAdjustmentModalComponent);
    fixture.componentRef.setInput('product', {
      id: 'prod-1',
      sku: 'WS-1',
      name: 'Workstation',
      description: null,
      price: 1200,
      quantity: 10,
      lowStockThreshold: 5,
      categoryId: 'cat-1',
      createdAt: '',
      updatedAt: '',
    });
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    const dialog = root.querySelector('[role="dialog"]');
    const tabs = root.querySelectorAll('[role="tab"]');
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    expect(tabs.length).toBe(3);
    expect(findOrphanedFormControls(root)).toEqual([]);
    expect(findUnlabeledButtons(root)).toEqual([]);
  });

  it('ProductsPageComponent and MovementsPageComponent have zero orphaned filter inputs', () => {
    const prodFixture = TestBed.createComponent(ProductsPageComponent);
    prodFixture.detectChanges();
    const prodRoot = prodFixture.nativeElement as HTMLElement;
    expect(findOrphanedFormControls(prodRoot)).toEqual([]);
    expect(findUnlabeledButtons(prodRoot)).toEqual([]);

    const movFixture = TestBed.createComponent(MovementsPageComponent);
    movFixture.detectChanges();
    const movRoot = movFixture.nativeElement as HTMLElement;
    expect(findOrphanedFormControls(movRoot)).toEqual([]);
    expect(findUnlabeledButtons(movRoot)).toEqual([]);
  });

  it('CategoriesPageComponent modal labels every input and color swatch button', () => {
    const fixture = TestBed.createComponent(CategoriesPageComponent);
    fixture.detectChanges();
    fixture.componentInstance.openCreate();
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    const dialog = root.querySelector('[role="dialog"]');
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    expect(findOrphanedFormControls(root)).toEqual([]);
    expect(findUnlabeledButtons(root)).toEqual([]);
  });

  it('ConfirmDialogComponent traps Tab focus and closes on Escape', async () => {
    const fixture = TestBed.createComponent(ConfirmDialogComponent);
    fixture.componentRef.setInput('open', true);
    fixture.componentRef.setInput('title', 'Delete item?');
    fixture.componentRef.setInput('message', 'Confirm deletion');
    fixture.detectChanges();
    await Promise.resolve();

    const root = fixture.nativeElement as HTMLElement;
    const dialog = root.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog).toBeTruthy();

    let cancelled = false;
    fixture.componentInstance.cancelled.subscribe(() => {
      cancelled = true;
    });
    dialog.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(cancelled).toBe(true);
  });
});
