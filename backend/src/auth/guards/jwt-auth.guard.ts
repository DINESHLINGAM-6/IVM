import {
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

/**
 * Global JWT Authentication Guard.
 * Enforces valid Keycloak Bearer access tokens unless a route is marked @Public().
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    return super.canActivate(context);
  }

  handleRequest<TUser = unknown>(
    err: unknown,
    user: TUser,
    info: { name?: string; message?: string } | undefined,
  ): TUser {
    if (err || !user) {
      if (info?.name === 'TokenExpiredError') {
        throw new UnauthorizedException(
          'Access token has expired. Please refresh your session or sign in again.',
        );
      }
      if (info?.name === 'JsonWebTokenError') {
        throw new UnauthorizedException(
          `Invalid JWT access token: ${info.message ?? 'signature or claims failed verification'}.`,
        );
      }
      if (info?.message === 'No auth token') {
        throw new UnauthorizedException(
          'Authentication required. Missing Authorization: Bearer <token> header.',
        );
      }
      if (err instanceof UnauthorizedException) {
        throw err;
      }
      throw new UnauthorizedException(
        info?.message ?? 'Unauthorized: valid Keycloak access token required.',
      );
    }

    return user;
  }
}
