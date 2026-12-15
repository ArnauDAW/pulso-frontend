import { TranslatePipe } from '../../core/i18n/i18n';
import { AuthPanel } from '../../shared/components/auth-panel/auth-panel';
import { ChangeDetectorRef, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { Auth } from '../../core/services/auth';
import { refreshView } from '../../core/utils/refresh-view';

@Component({
  selector: 'app-login',
  imports: [TranslatePipe, FormsModule, RouterLink, AuthPanel],
  templateUrl: './login.html',
  styleUrl: '../auth-shared.css',
})
export class Login {
  private auth = inject(Auth);
  private router = inject(Router);
  private cdr = inject(ChangeDetectorRef);

  email = '';
  password = '';
  showPassword = false;

  loading = false;
  // Si se llega aquí porque el servidor cerró la sesión, se explica el motivo.
  errorMessage =
    this.auth.sessionEndReason() === 'blocked'
      ? 'Tu cuenta está bloqueada. Si crees que es un error, contacta con el gimnasio.'
      : this.auth.sessionEndReason() === 'expired'
        ? 'Tu sesión ha caducado. Vuelve a iniciar sesión.'
        : '';

  onSubmit(): void {
    if (this.loading) {
      return;
    }

    if (!this.email.trim()) {
      this.errorMessage = 'Introduce tu correo electrónico.';
      return;
    }

    this.errorMessage = '';
    this.loading = true;

    this.auth
      .login({ email: this.email.trim(), password: this.password })
      .pipe(
        finalize(() => {
          this.loading = false;
        }),
        // Sin zone.js el mensaje de error no se mostraría hasta la siguiente interacción.
        refreshView(this.cdr),
      )
      .subscribe({
        next: (response) => {
          this.auth.saveSession(response);

          const returnUrl = this.router.parseUrl(this.router.url).queryParams['returnUrl'];
          const destination =
            typeof returnUrl === 'string' && returnUrl.startsWith('/') && !returnUrl.startsWith('//')
              ? returnUrl
              : response.role === 'ADMIN'
                ? '/admin'
                : '/entrenar';

          void this.router.navigateByUrl(destination);
        },

        error: (error) => {
          if (error.status === 0) {
            this.errorMessage = 'No se ha podido conectar con el servidor. Inténtalo de nuevo.';
          } else if (error.status === 428) {
            // Cuenta sin confirmar: se le envía un código y se pasa a introducirlo
            void this.router.navigate(['/confirmar-correo'], {
              queryParams: { correo: this.email.trim().toLowerCase() },
            });
          } else if (error.status === 401) {
            this.errorMessage = 'Correo o contraseña incorrectos.';
          } else if (error.status === 400) {
            this.errorMessage = 'Revisa el correo: no parece válido.';
          } else if (error.status === 403 || error.status === 429) {
            this.errorMessage =
              error.error?.message ||
              'Tu cuenta está bloqueada. Si crees que es un error, contacta con el gimnasio.';
          } else {
            this.errorMessage = 'Ha ocurrido un error al iniciar sesión. Inténtalo de nuevo.';
          }
        },
      });
  }
}
