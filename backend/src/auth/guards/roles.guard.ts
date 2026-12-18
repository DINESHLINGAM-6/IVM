import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { AuthenticatedUser } from '../interfaces/authenticated-user.interface';
import { Role } from '../roles.enum';

/**
 * Role-Based Access Control (RBAC) Guard.
 * Runs after JwtAuthGuard and verifies that the authenticated user holds
 * at least one role declared via @Roles(...).
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const requiredRoles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context
      .switchToHttp()
      .getRequest<{ user?: AuthenticatedUser }>();
    const user = request.user;

    if (!user) {
      throw new ForbiddenException(
        'Access denied: authenticated user context is missing.',
      );
    }

    const userRoles = user.roles ?? [];
    const hasRole = requiredRoles.some((role) => userRoles.includes(role));

    if (!hasRole) {
      const appRoles = userRoles.filter((r) =>
        Object.values(Role).includes(r as Role),
      );
      throw new ForbiddenException(
        `Insufficient permissions. Required role(s): [${requiredRoles.join(', ')}]. Your assigned role(s): [${appRoles.length > 0 ? appRoles.join(', ') : 'none'}].`,
      );
    }

    return true;
  }
}
