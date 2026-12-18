import { SetMetadata } from '@nestjs/common';
import { Role } from '../roles.enum';

export const ROLES_KEY = 'roles';

/**
 * Restricts access to users holding at least one of the specified Keycloak roles.
 */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
