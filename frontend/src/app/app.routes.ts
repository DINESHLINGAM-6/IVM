import { Routes } from '@angular/router';
import { ArchitecturePageComponent } from './features/architecture/architecture-page.component';
import { CategoriesPageComponent } from './features/categories/categories-page.component';
import { DashboardComponent } from './features/dashboard/dashboard.component';
import { MovementsPageComponent } from './features/movements/movements-page.component';
import { ProductsPageComponent } from './features/products/products-page.component';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
  { path: 'dashboard', component: DashboardComponent, title: 'Dashboard — IVM Console' },
  { path: 'products', component: ProductsPageComponent, title: 'Products — IVM Console' },
  { path: 'categories', component: CategoriesPageComponent, title: 'Categories — IVM Console' },
  { path: 'movements', component: MovementsPageComponent, title: 'Stock Ledger — IVM Console' },
  { path: 'architecture', component: ArchitecturePageComponent, title: 'Architecture Lab — IVM Console' },
  { path: '**', redirectTo: 'dashboard' },
];
