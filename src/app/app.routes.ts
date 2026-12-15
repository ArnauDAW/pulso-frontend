import { Routes } from '@angular/router';
import { Home } from './pages/home/home';
import { authGuard } from './core/guards/auth.guard';
import { adminGuard } from './core/guards/admin.guard';
import { memberPanelGuard } from './core/guards/member-panel.guard';

// Solo la portada va en el bundle inicial; el resto de páginas se descargan
// al visitarlas, de modo que la web pública no carga el panel de administración.
export const routes: Routes = [
  { path: '', component: Home, title: 'PULSO · Gimnasio de clases dirigidas' },
  {
    path: 'login',
    title: 'Iniciar sesión · PULSO',
    loadComponent: () => import('./pages/login/login').then((m) => m.Login),
  },
  {
    path: 'registro',
    title: 'Crear cuenta · PULSO',
    loadComponent: () => import('./pages/registro/registro').then((m) => m.Registro),
  },
  {
    path: 'confirmar-correo',
    title: 'Confirma tu correo · PULSO',
    loadComponent: () =>
      import('./pages/confirmar-correo/confirmar-correo').then((m) => m.ConfirmarCorreo),
  },
  {
    path: 'activar-cuenta',
    title: 'Activa tu cuenta · PULSO',
    loadComponent: () =>
      import('./pages/activar-cuenta/activar-cuenta').then((m) => m.ActivarCuenta),
  },
  {
    path: 'entrenar',
    title: 'Entrenar · PULSO',
    loadComponent: () => import('./pages/entrenar/entrenar').then((m) => m.Entrenar),
    canActivate: [authGuard, memberPanelGuard],
  },
  {
    path: 'entrenar/entreno/:id',
    title: 'Entreno en curso · PULSO',
    loadComponent: () => import('./pages/entreno/entreno').then((m) => m.Entreno),
    canActivate: [authGuard, memberPanelGuard],
  },
  {
    path: 'bienvenida',
    title: 'Tu perfil · PULSO',
    loadComponent: () => import('./pages/bienvenida/bienvenida').then((m) => m.Bienvenida),
    canActivate: [authGuard, memberPanelGuard],
  },
  // Enlaces antiguos a la pantalla de recomendaciones de clases
  { path: 'para-ti', redirectTo: 'entrenar' },
  {
    path: 'reservar',
    title: 'Reservar clase · PULSO',
    // Pública: se puede mirar el horario sin cuenta; el login se pide al reservar.
    loadComponent: () => import('./pages/reservar/reservar').then((m) => m.Reservar),
  },
  {
    path: 'panel',
    title: 'Mi cuenta · PULSO',
    loadComponent: () =>
      import('./pages/panel-socio/panel-socio').then((m) => m.PanelSocio),
    canActivate: [authGuard, memberPanelGuard],
  },
  {
    path: 'admin',
    title: 'Panel de administración · PULSO',
    loadComponent: () => import('./pages/panel-admin/panel-admin').then((m) => m.PanelAdmin),
    canActivate: [adminGuard],
  },
  {
    path: 'aviso-legal',
    title: 'Aviso legal · PULSO',
    loadComponent: () => import('./pages/legal/legal').then((m) => m.Legal),
    data: { document: 'aviso-legal' },
  },
  {
    path: 'politica-de-privacidad',
    title: 'Privacidad · PULSO',
    loadComponent: () => import('./pages/legal/legal').then((m) => m.Legal),
    data: { document: 'privacidad' },
  },
  {
    path: 'politica-de-cookies',
    title: 'Cookies · PULSO',
    loadComponent: () => import('./pages/legal/legal').then((m) => m.Legal),
    data: { document: 'cookies' },
  },
  { path: '**', redirectTo: '' },
];
