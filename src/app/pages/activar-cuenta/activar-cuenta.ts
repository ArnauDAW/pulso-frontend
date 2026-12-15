import { TranslatePipe } from '../../core/i18n/i18n';
import { AuthPanel } from '../../shared/components/auth-panel/auth-panel';
import { ChangeDetectorRef, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { Auth, verificationMessage } from '../../core/services/auth';
import { refreshView } from '../../core/utils/refresh-view';

/**
 * Crear la contraseña con un código enviado al correo. Sirve para dos cosas:
 * activar una cuenta dada de alta en recepción y recuperar el acceso
 * (?modo=recuperar) si se ha olvidado la contraseña.
 */
@Component({
  selector: 'app-activar-cuenta',
  imports: [TranslatePipe, FormsModule, RouterLink, AuthPanel],
  templateUrl: './activar-cuenta.html',
  styleUrl: '../auth-shared.css',
})
export class ActivarCuenta {
  private auth = inject(Auth);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private cdr = inject(ChangeDetectorRef);

  readonly recover = this.route.snapshot.queryParamMap.get('modo') === 'recuperar';

  codeStep = false;
  demoCode: string | null = null;
  email = this.route.snapshot.queryParamMap.get('correo') ?? '';
  code = '';
  password = '';
  confirmPassword = '';
  showPassword = false;

  loading = false;
  errorMessage = '';
  successMessage = '';

  requestCode(): void {
    if (this.loading) return;

    const email = this.email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      this.errorMessage = 'Introduce un correo electrónico válido.';
      return;
    }

    this.errorMessage = '';
    this.successMessage = '';
    this.loading = true;

    this.auth
      .requestVerification({ email })
      .pipe(
        finalize(() => (this.loading = false)),
        refreshView(this.cdr),
      )
      .subscribe({
        next: (response) => {
          this.email = email;
          this.codeStep = true;
          this.demoCode = response.demoCode ?? null;
          this.successMessage = verificationMessage(response);
        },
        error: (error) => {
          if (error.status === 0) {
            this.errorMessage = 'No se ha podido conectar con el servidor.';
          } else if (error.status === 429) {
            this.errorMessage = 'Has pedido demasiados códigos. Espera un poco.';
          } else {
            this.errorMessage =
              error.error?.message || 'No se ha podido enviar el código. Inténtalo de nuevo.';
          }
        },
      });
  }

  activate(): void {
    if (this.loading) return;

    if (!/^\d{6}$/.test(this.code)) {
      this.errorMessage = 'Introduce el código de seis cifras.';
      return;
    }
    if (this.password.length < 8 || !/[A-Za-z]/.test(this.password) || !/\d/.test(this.password)) {
      this.errorMessage = 'La contraseña necesita al menos 8 caracteres, con letras y números.';
      return;
    }
    if (this.password !== this.confirmPassword) {
      this.errorMessage = 'Las contraseñas no coinciden.';
      return;
    }

    this.errorMessage = '';
    this.successMessage = '';
    this.loading = true;

    this.auth
      .activateAccount({ email: this.email, code: this.code, password: this.password })
      .pipe(
        finalize(() => (this.loading = false)),
        refreshView(this.cdr),
      )
      .subscribe({
        next: (response) => {
          this.auth.saveSession(response);
          void this.router.navigateByUrl(response.role === 'ADMIN' ? '/admin' : '/entrenar');
        },
        error: (error) => {
          if (error.status === 0) {
            this.errorMessage = 'No se ha podido conectar con el servidor.';
          } else if (error.status === 429) {
            this.errorMessage = 'Demasiados intentos. Pide un código nuevo.';
          } else {
            this.errorMessage = error.error?.message || 'El código no es correcto. Revísalo o pide uno nuevo.';
          }
        },
      });
  }

  changeEmail(): void {
    this.codeStep = false;
    this.demoCode = null;
    this.code = '';
    this.errorMessage = '';
    this.successMessage = '';
  }
}
