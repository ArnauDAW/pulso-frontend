import { TranslatePipe } from '../../core/i18n/i18n';
import { AuthPanel } from '../../shared/components/auth-panel/auth-panel';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { Auth, verificationMessage } from '../../core/services/auth';
import { refreshView } from '../../core/utils/refresh-view';

/**
 * Segundo paso del alta: el socio introduce el código que le ha llegado al correo y así
 * demuestra que la dirección es suya. Hasta entonces no puede entrar en PULSO.
 * Se llega desde el registro (el código ya va de camino) o desde el login (se pide uno).
 */
@Component({
  selector: 'app-confirmar-correo',
  imports: [TranslatePipe, FormsModule, RouterLink, AuthPanel],
  templateUrl: './confirmar-correo.html',
  styleUrl: '../auth-shared.css',
})
export class ConfirmarCorreo implements OnInit {
  private auth = inject(Auth);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private cdr = inject(ChangeDetectorRef);

  readonly email = (this.route.snapshot.queryParamMap.get('correo') ?? '').trim().toLowerCase();
  code = '';
  demoCode: string | null = null;

  loading = false;
  errorMessage = '';
  successMessage = '';

  ngOnInit(): void {
    if (!this.email) {
      void this.router.navigate(['/registro']);
      return;
    }
    const state = (this.router.lastSuccessfulNavigation()?.extras.state ?? history.state) as
      | { demoCode?: string | null; sent?: boolean }
      | undefined;
    if (state?.sent) {
      this.demoCode = state.demoCode ?? null;
      this.successMessage = this.demoCode
        ? 'Código generado. Caduca en 10 minutos.'
        : 'Te hemos enviado un código de seis cifras. Mira también en la carpeta de spam.';
    } else {
      // Desde el login: la cuenta existe pero no está confirmada, se envía un código nuevo
      this.resend();
    }
  }

  confirm(): void {
    if (this.loading) return;
    if (!/^\d{6}$/.test(this.code.trim())) {
      this.errorMessage = 'Introduce el código de seis cifras.';
      return;
    }

    this.errorMessage = '';
    this.loading = true;
    this.auth
      .confirmEmail(this.email, this.code.trim())
      .pipe(
        finalize(() => (this.loading = false)),
        refreshView(this.cdr),
      )
      .subscribe({
        next: (response) => {
          this.auth.saveSession(response);
          // Primer paso tras registrarse: la encuesta para adaptar las rutinas
          void this.router.navigate(['/bienvenida']);
        },
        error: (error) => {
          this.successMessage = '';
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

  resend(): void {
    if (this.loading) return;
    this.errorMessage = '';
    this.successMessage = '';
    this.loading = true;
    this.auth
      .requestVerification({ email: this.email })
      .pipe(
        finalize(() => (this.loading = false)),
        refreshView(this.cdr),
      )
      .subscribe({
        next: (response) => {
          this.demoCode = response.demoCode ?? null;
          this.code = '';
          this.successMessage = verificationMessage(response);
        },
        error: (error) => {
          if (error.status === 0) {
            this.errorMessage = 'No se ha podido conectar con el servidor.';
          } else if (error.status === 429) {
            this.errorMessage = 'Has pedido demasiados códigos. Espera un poco.';
          } else {
            this.errorMessage = error.error?.message || 'No se ha podido enviar el código. Inténtalo de nuevo.';
          }
        },
      });
  }
}
