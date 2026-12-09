import { Component, inject, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { FirebaseService } from './core/firebase.service';
import { PwaInstallService } from './core/pwa-install.service';
import { AuthService } from './core/auth.service';

@Component({
  selector: 'app-root',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, FormsModule],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App implements OnInit {
  protected readonly auth = inject(AuthService);
  protected readonly firebase = inject(FirebaseService);
  protected readonly pwaInstall = inject(PwaInstallService);
  protected email = '';
  protected password = '';

  ngOnInit(): void { void this.auth.initialize(); }
  protected async login(): Promise<void> { await this.auth.signIn(this.email, this.password); }
  protected async logout(): Promise<void> { await this.auth.signOut(); }
}
