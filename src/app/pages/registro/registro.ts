import { TranslatePipe } from '../../core/i18n/i18n';
import { AuthPanel } from '../../shared/components/auth-panel/auth-panel';
import { ChangeDetectorRef, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { Auth } from '../../core/services/auth';
import { refreshView } from '../../core/utils/refresh-view';

/** Alta en un solo paso: nombre, correo y contraseña. El teléfono es opcional. */
@Component({
  selector: 'app-registro',
  imports: [TranslatePipe, FormsModule, RouterLink, AuthPanel],
  templateUrl: './registro.html',
  styleUrl: '../auth-shared.css',
})
export class Registro {
  private auth = inject(Auth);
  private router = inject(Router);
  private cdr = inject(ChangeDetectorRef);

  name = '';
  email = '';
  phone = '';
  password = '';
  confirmPassword = '';
  acceptTerms = false;

  showPassword = false;
  loading = false;
  errorMessage = '';

  /** Fuerza de la contraseña de 0 a 4, para la barra bajo el campo. */
  get strength(): number {
    const p = this.password;
    let score = 0;
    if (p.length >= 8) score++;
    if (p.length >= 12) score++;
    if (/[a-z]/.test(p) && /[A-Z]/.test(p)) score++;
    if (/\d/.test(p) && /[^A-Za-z0-9]/.test(p)) score++;
    return score;
  }

  get strengthLabel(): string {
    return ['Muy débil', 'Débil', 'Aceptable', 'Buena', 'Muy buena'][this.strength];
  }

  onRegister(): void {
    if (this.loading) {
      return;
    }

    const email = this.email.trim();

    if (!this.name.trim()) {
      this.errorMessage = 'Introduce tu nombre.';
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      this.errorMessage = 'Introduce un correo electrónico válido.';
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
    if (!this.acceptTerms) {
      this.errorMessage = 'Acepta el aviso legal y la política de privacidad para continuar.';
      return;
    }

    this.errorMessage = '';
    this.loading = true;

    this.auth
      .register({
        name: this.name.trim(),
        email,
        password: this.password,
        phone: this.phone.trim() || null,
      })
      .pipe(
        finalize(() => {
          this.loading = false;
        }),
        // Sin zone.js el mensaje de error no se mostraría hasta la siguiente interacción.
        refreshView(this.cdr),
      )
      .subscribe({
        next: (response) => {
          // Falta confirmar el correo: el código ya va de camino
          void this.router.navigate(['/confirmar-correo'], {
            queryParams: { correo: response.email },
            state: { demoCode: response.demoCode ?? null, sent: true },
          });
        },
        error: (error) => {
          if (error.status === 0) {
            this.errorMessage = 'No se ha podido conectar con el servidor.';
          } else if (error.status === 409 || error.status === 400) {
            this.errorMessage =
              error.error?.message || error.error?.detail || 'Revisa los datos introducidos.';
          } else if (error.status === 429) {
            this.errorMessage = 'Demasiados intentos. Espera un poco y vuelve a probar.';
          } else if (error.status === 503) {
            this.errorMessage = error.error?.message || 'No hemos podido enviarte el correo. Inténtalo de nuevo.';
          } else {
            this.errorMessage = 'No se ha podido completar el registro. Inténtalo de nuevo.';
          }
        },
      });
  }
}
