import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  Router,
  RouterStateSnapshot,
  UrlTree,
  provideRouter,
} from '@angular/router';
import { ApiService } from '../services/api.service';
import { authGuard, roleGuard } from '../guards/auth.guard';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { AuthService } from './auth.service';

describe('Day 2 Auth Guards & JWT Interceptor', () => {
  let authService: AuthService;
  let api: ApiService;
  let httpMock: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    authService = TestBed.inject(AuthService);
    api = TestBed.inject(ApiService);
    httpMock = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('authGuard redirects unauthenticated users to /login with returnUrl', () => {
    authService.authenticated.set(false);
    const result = TestBed.runInInjectionContext(() =>
      authGuard(
        {} as ActivatedRouteSnapshot,
        { url: '/products' } as RouterStateSnapshot,
      ),
    );
    expect(result instanceof UrlTree).toBe(true);
    expect(router.serializeUrl(result as UrlTree)).toBe(
      '/login?returnUrl=%2Fproducts',
    );
  });

  it('roleGuard allows matching roles and redirects mismatched roles to /unauthorized', () => {
    authService.authenticated.set(true);
    authService.profile.set({
      sub: 'user-1',
      username: 'employee_user',
      email: 'employee@ivm.local',
      emailVerified: true,
      firstName: 'Sam',
      lastName: 'Employee',
      fullName: 'Sam Employee',
      roles: ['Employee'],
      allRoles: ['Employee'],
    });

    const guard = roleGuard('Admin');
    const denied = TestBed.runInInjectionContext(() =>
      guard(
        {} as ActivatedRouteSnapshot,
        { url: '/admin' } as RouterStateSnapshot,
      ),
    );
    expect(denied instanceof UrlTree).toBe(true);
    expect(router.serializeUrl(denied as UrlTree)).toContain('/unauthorized');

    const employeeGuard = roleGuard('Admin', 'Employee');
    const allowed = TestBed.runInInjectionContext(() =>
      employeeGuard(
        {} as ActivatedRouteSnapshot,
        { url: '/dashboard' } as RouterStateSnapshot,
      ),
    );
    expect(allowed).toBe(true);
  });

  it('authInterceptor skips Authorization header for public /api/health', () => {
    authService.authenticated.set(true);
    authService.accessToken.set('mock-jwt-token');

    api.checkHealth().subscribe();
    const req = httpMock.expectOne('http://localhost:3000/api/health');
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush({ status: 'ok', database: 'connected' });
  });
});
