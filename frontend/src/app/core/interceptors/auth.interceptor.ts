import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, from, switchMap, throwError } from 'rxjs';
import { ToastService } from '../services/toast.service';
import { AuthService } from '../auth/auth.service';

const API_BASE_URL = 'http://localhost:3000/api';

/**
 * Attaches the Keycloak Bearer JWT access token to backend API calls
 * and surfaces standardized 401 (Authentication) and 403 (Authorization) feedback.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const authService = inject(AuthService);
  const toastService = inject(ToastService);
  const router = inject(Router);

  const isBackendApiRequest = req.url.startsWith(API_BASE_URL);
  const isHealthEndpoint = req.url.startsWith(`${API_BASE_URL}/health`);

  if (!isBackendApiRequest || isHealthEndpoint) {
    return next(req);
  }

  const dispatchWithToken = (token: string | null) => {
    const authedReq =
      token && !req.headers.has('Authorization')
        ? req.clone({
            setHeaders: {
              Authorization: `Bearer ${token}`,
            },
          })
        : req;

    return next(authedReq).pipe(
      catchError((error: HttpErrorResponse) => {
        if (error.status === 401) {
          const message =
            (error.error?.message as string | undefined) ??
            'Your session is missing or expired. Please sign in with Keycloak.';
          toastService.error('401 Unauthorized', message);
          if (!router.url.startsWith('/login')) {
            void router.navigate(['/login'], {
              queryParams: { reason: 'unauthorized', returnUrl: router.url },
            });
          }
        } else if (error.status === 403) {
          const message =
            (error.error?.message as string | undefined) ??
            'You do not have the required role permission for this action.';
          toastService.error('403 Forbidden (RBAC)', message);
        }

        return throwError(() => error);
      }),
    );
  };

  if (authService.authenticated()) {
    return from(authService.refreshToken(30)).pipe(
      switchMap((freshToken) =>
        dispatchWithToken(freshToken ?? authService.accessToken()),
      ),
    );
  }

  return dispatchWithToken(authService.accessToken());
};
