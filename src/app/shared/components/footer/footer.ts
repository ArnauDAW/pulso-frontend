import { ChangeDetectorRef, Component, HostListener, inject } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter } from 'rxjs';
import { Business } from '../../../core/services/business';
import { Auth } from '../../../core/services/auth';
import { Brand } from '../brand/brand';
import { PublicHours } from '../../../core/services/public-hours';
import { TranslatePipe } from '../../../core/i18n/i18n';
import { PwaInstall } from '../../../core/services/pwa-install';

@Component({
  selector: 'app-footer',
  imports: [RouterLink, NgTemplateOutlet, TranslatePipe, Brand],
  templateUrl: './footer.html',
  styleUrl: './footer.css',
})
export class Footer {
  private readonly router = inject(Router);

  readonly business = inject(Business);
  readonly auth = inject(Auth);
  readonly hours = inject(PublicHours);
  readonly pwa = inject(PwaInstall);
  readonly year = new Date().getFullYear();

  showBackToTop = false;

  constructor() {
    // Sin zone.js el pie no se repinta solo al cambiar de página (se oculta en los paneles).
    const cdr = inject(ChangeDetectorRef);
    this.router.events
      .pipe(filter((event) => event instanceof NavigationEnd))
      .subscribe(() => cdr.markForCheck());
  }

  // Los paneles de socio y administración tienen su propio diseño a pantalla completa.
  get hidden(): boolean {
    const path = this.router.url.split(/[?#]/)[0];
    return ['/panel', '/admin'].some((base) => path === base || path.startsWith(base + '/'));
  }

  @HostListener('window:scroll')
  onWindowScroll(): void {
    this.showBackToTop = window.scrollY > 600;
  }

  backToTop(): void {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // Clases y Contacto son secciones de la portada: si ya estamos en ella, solo se desplaza.
  goToSection(id: string, event: Event): void {
    const section = document.getElementById(id);

    if (this.router.url.split(/[?#]/)[0] === '/' && section) {
      event.preventDefault();
      section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }
}
