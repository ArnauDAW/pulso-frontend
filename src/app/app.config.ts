import { ApplicationConfig, ErrorHandler, LOCALE_ID, inject, isDevMode, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { registerLocaleData } from '@angular/common';
import localeEs from '@angular/common/locales/es';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TitleStrategy, provideRouter, withInMemoryScrolling } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { routes } from './app.routes';
import { authInterceptor } from './core/services/auth.interceptor';
import { ReportingErrorHandler } from './core/utils/error-reporter';
import { Business } from './core/services/business';
import { BusinessTitleStrategy } from './core/services/business-title';

// Fechas y números en español (DatePipe y DecimalPipe usan en-US si no se indica)
registerLocaleData(localeEs);

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    { provide: LOCALE_ID, useValue: 'es' },
    // Los errores de la web llegan al log del servidor (core/utils/error-reporter.ts)
    { provide: ErrorHandler, useClass: ReportingErrorHandler },
    provideRouter(
      routes,
      withInMemoryScrolling({ anchorScrolling: 'enabled', scrollPositionRestoration: 'enabled' }),
    ),
    provideHttpClient(withInterceptors([authInterceptor])),
    // Nombre, colores, términos y módulos del negocio (los edita el admin en «Mi negocio»)
    provideAppInitializer(() => inject(Business).load()),
    { provide: TitleStrategy, useClass: BusinessTitleStrategy },
    // App instalable: el service worker solo se activa en producción (ng serve no lo usa).
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
