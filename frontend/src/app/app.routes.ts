import { Routes } from '@angular/router';
import { authGuard, roleGuard } from './core/guards/auth.guard';
import { ArchitecturePageComponent } from './features/architecture/architecture-page.component';
import { AdminPageComponent } from './features/auth/admin-page.component';
import { LoginPageComponent } from './features/auth/login-page.component';
import { ManagerPageComponent } from './features/auth/manager-page.component';
import { ProfilePageComponent } from './features/auth/profile-page.component';
import { UnauthorizedPageComponent } from './features/auth/unauthorized-page.component';
import { CategoriesPageComponent } from './features/categories/categories-page.component';
import { DashboardComponent } from './features/dashboard/dashboard.component';
import { MovementsPageComponent } from './features/movements/movements-page.component';
import { OrdersPageComponent } from './features/orders/orders-page.component';
import { ProductsPageComponent } from './features/products/products-page.component';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
  { path: 'login', component: LoginPageComponent, title: 'Sign In — IVM Console' },
  {
    path: 'unauthorized',
    component: UnauthorizedPageComponent,
    title: 'Access Forbidden — IVM Console',
  },
  {
    path: 'dashboard',
    component: DashboardComponent,
    canActivate: [authGuard],
    title: 'Dashboard — IVM Console',
  },
  {
    path: 'products',
    component: ProductsPageComponent,
    canActivate: [authGuard],
    title: 'Products — IVM Console',
  },
  {
    path: 'orders',
    component: OrdersPageComponent,
    canActivate: [authGuard],
    title: 'Orders — IVM Console',
  },
  {
    path: 'categories',
    component: CategoriesPageComponent,
    canActivate: [authGuard],
    title: 'Categories — IVM Console',
  },
  {
    path: 'movements',
    component: MovementsPageComponent,
    canActivate: [authGuard],
    title: 'Stock Ledger — IVM Console',
  },
  {
    path: 'profile',
    component: ProfilePageComponent,
    canActivate: [authGuard],
    title: 'Profile & JWT — IVM Console',
  },
  {
    path: 'manager',
    component: ManagerPageComponent,
    canActivate: [authGuard, roleGuard('Admin', 'Manager')],
    title: 'Manager Hub — IVM Console',
  },
  {
    path: 'admin',
    component: AdminPageComponent,
    canActivate: [authGuard, roleGuard('Admin')],
    title: 'Admin Console — IVM Console',
  },
  {
    path: 'architecture',
    component: ArchitecturePageComponent,
    canActivate: [authGuard],
    title: 'Architecture Lab — IVM Console',
  },
  { path: '**', redirectTo: 'dashboard' },
];
