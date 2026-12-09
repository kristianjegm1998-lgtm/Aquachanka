import { inject } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { CanActivateFn, Router } from '@angular/router';
import { filter, firstValueFrom } from 'rxjs';
import { AuthService } from './auth.service';

/** Espera a que se conozca la sesión y redirige si el rol no puede abrir la ruta. */
export const roleGuard: CanActivateFn = async (route) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  void auth.initialize();
  await firstValueFrom(toObservable(auth.state).pipe(filter((state) => state !== 'loading')));
  if (auth.state() !== 'ready') return true; // La pantalla de inicio de sesión se muestra en App.
  const path = `/${route.routeConfig?.path ?? ''}`;
  return auth.canAccess(path) ? true : router.parseUrl(auth.homeForRole());
};
