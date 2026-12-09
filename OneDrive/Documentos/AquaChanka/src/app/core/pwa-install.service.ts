import { Inject, Injectable, PLATFORM_ID, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

@Injectable({ providedIn: 'root' })
export class PwaInstallService {
  readonly canInstall = signal(false);
  readonly isInstalled = signal(false);
  readonly message = signal('');
  private installPrompt: InstallPromptEvent | null = null;

  constructor(@Inject(PLATFORM_ID) platformId: object) {
    if (!isPlatformBrowser(platformId)) return;

    this.isInstalled.set(
      window.matchMedia('(display-mode: standalone)').matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true,
    );

    window.addEventListener('beforeinstallprompt', (event: Event) => {
      event.preventDefault();
      this.installPrompt = event as InstallPromptEvent;
      this.canInstall.set(true);
    });

    window.addEventListener('appinstalled', () => {
      this.installPrompt = null;
      this.canInstall.set(false);
      this.isInstalled.set(true);
      this.message.set('AquaChanka quedó instalada en este dispositivo.');
    });
  }

  async install(): Promise<void> {
    if (this.isInstalled()) {
      this.message.set('AquaChanka ya está instalada en este dispositivo.');
      return;
    }

    if (this.installPrompt) {
      const prompt = this.installPrompt;
      this.installPrompt = null;
      this.canInstall.set(false);
      await prompt.prompt();
      const choice = await prompt.userChoice;
      this.message.set(
        choice.outcome === 'accepted'
          ? 'Se inició la instalación de AquaChanka.'
          : 'Puedes instalarla cuando quieras desde el menú del navegador.',
      );
      return;
    }

    const isIPhone =
      /iphone|ipad|ipod/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    this.message.set(
      isIPhone
        ? 'En Safari, toca Compartir y luego “Añadir a pantalla de inicio”.'
        : 'En Chrome, abre el menú ⋮ y elige “Instalar aplicación” o “Agregar a la pantalla principal”.',
    );
  }
}
