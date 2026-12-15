import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

export interface LoginRequest {
  email: string;
  password: string;
}

export interface RegisterRequest {
  name: string;
  email: string;
  password: string;
  phone: string | null;
}

export interface VerificationRequest {
  email: string;
}

export interface ActivateAccountRequest {
  email: string;
  code: string;
  password: string;
}

export interface VerificationResponse {
  message: string;
  /**
   * Solo sin servidor de correo (demo local): el código se enseña en pantalla. En
   * producción llega por correo y aquí viene nulo.
   */
  demoCode?: string | null;
}

/** Alta hecha: falta confirmar el correo con el código que le ha llegado. */
export interface RegisterResponse {
  email: string;
  message: string;
  demoCode?: string | null;
}

/** Texto a mostrar tras pedir un código. */
export function verificationMessage(response: VerificationResponse): string {
  return response.demoCode
    ? 'Código generado. Caduca en 10 minutos.'
    : 'Te hemos enviado un código de seis cifras al correo. Caduca en 10 minutos.';
}

export interface AuthResponse {
  token: string;
  id: number;
  name: string;
  phone: string | null;
  email: string;
  role: string;
  /** El administrador ha fijado el nombre: el socio ya no puede cambiarlo. */
  nameLocked?: boolean;
}

export interface AuthUser {
  id: number;
  name: string;
  phone: string | null;
  email: string;
  role: string;
  nameLocked?: boolean;
}

/** Motivo del último cierre de sesión forzado, para explicarlo en el login. */
export type SessionEndReason = 'expired' | 'blocked' | null;

@Injectable({
  providedIn: 'root',
})
export class Auth {
  private http = inject(HttpClient);
  private readonly apiUrl = '/api/auth';

  readonly isAuthenticated = signal(this.hasStoredSession());
  readonly sessionEndReason = signal<SessionEndReason>(null);

  login(request: LoginRequest): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${this.apiUrl}/login`, request);
  }

  /**
   * La sesión dura 90 días y se renueva cada vez que se abre la web o la app, así
   * que en la práctica solo se cierra si el usuario sale o pasa 90 días sin entrar.
   * Si el servidor la rechaza (caducada o cuenta bloqueada), el interceptor la cierra.
   */
  refreshSession(): void {
    if (!this.hasStoredSession()) return;

    this.http.post<AuthResponse>(`${this.apiUrl}/refresh`, {}).subscribe({
      next: (response) => this.saveSession(response),
      // Sin conexión (o servidor caído) se mantiene la sesión guardada.
      error: () => undefined,
    });
  }

  /** Cierra la sesión porque el servidor la ha rechazado. */
  endSession(reason: Exclude<SessionEndReason, null>): void {
    if (!this.hasStoredSession()) return;
    this.logout();
    this.sessionEndReason.set(reason);
  }

  /** Crea la cuenta y envía el código para confirmar el correo (la sesión se abre al confirmarlo). */
  register(request: RegisterRequest): Observable<RegisterResponse> {
    return this.http.post<RegisterResponse>(`${this.apiUrl}/register`, request);
  }

  /** Confirma el correo con el código y devuelve la sesión iniciada. */
  confirmEmail(email: string, code: string): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${this.apiUrl}/confirm-email`, { email, code });
  }

  requestVerification(request: VerificationRequest): Observable<VerificationResponse> {
    return this.http.post<VerificationResponse>(`${this.apiUrl}/verification/request`, request);
  }

  activateAccount(request: ActivateAccountRequest): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${this.apiUrl}/activate`, request);
  }

  saveSession(response: AuthResponse): void {
    localStorage.setItem('pulso_token', response.token);

    const user: AuthUser = {
      id: response.id,
      name: response.name,
      phone: response.phone,
      email: response.email,
      role: response.role,
      nameLocked: !!response.nameLocked,
    };

    localStorage.setItem('pulso_user', JSON.stringify(user));
    this.isAuthenticated.set(true);
    this.sessionEndReason.set(null);
  }

  getUser(): AuthUser | null {
    const storedUser = localStorage.getItem('pulso_user');

    if (!storedUser) {
      return null;
    }

    try {
      return JSON.parse(storedUser) as AuthUser;
    } catch {
      return null;
    }
  }

  updateStoredUser(updatedData: { name: string; email: string; phone: string | null }): void {
    const currentUser = this.getUser();

    if (!currentUser) {
      return;
    }

    const updatedUser: AuthUser = {
      ...currentUser,
      name: updatedData.name,
      email: updatedData.email,
      phone: updatedData.phone,
    };

    localStorage.setItem('pulso_user', JSON.stringify(updatedUser));
  }

  logout(): void {
    localStorage.removeItem('pulso_token');
    localStorage.removeItem('pulso_user');
    this.isAuthenticated.set(false);
  }

  private hasStoredSession(): boolean {
    return typeof localStorage !== 'undefined' && !!localStorage.getItem('pulso_token');
  }
}
