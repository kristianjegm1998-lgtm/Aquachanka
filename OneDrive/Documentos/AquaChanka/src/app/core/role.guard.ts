import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

export const roleGuard: CanActivateFn = (route) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (auth.state() !== 'ready') return true;
  const path = `/${route.routeConfig?.path ?? ''}`;
  return auth.canAccess(path) ? true : router.parseUrl(auth.homeForRole());
};
