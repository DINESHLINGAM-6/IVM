import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AppRole } from '../auth/auth.models';
import { AuthService } from '../auth/auth.service';

/**
 * Protects frontend routes requiring an authenticated Keycloak session.
 */
export const authGuard: CanActivateFn = (_route, state) => {
  const authService = inject(AuthService);
  const router = inject(Router);

  if (authService.authenticated()) {
    return true;
  }

  return router.createUrlTree(['/login'], {
    queryParams: { returnUrl: state.url },
  });
};

/**
 * Protects frontend routes requiring one of the specified Keycloak roles.
 */
export function roleGuard(...allowedRoles: AppRole[]): CanActivateFn {
  return (_route, state) => {
    const authService = inject(AuthService);
    const router = inject(Router);

    if (!authService.authenticated()) {
      return router.createUrlTree(['/login'], {
        queryParams: { returnUrl: state.url },
      });
    }

    if (authService.hasAnyRole(allowedRoles)) {
      return true;
    }

    return router.createUrlTree(['/unauthorized'], {
      queryParams: {
        required: allowedRoles.join(','),
        attempted: state.url,
      },
    });
  };
}
