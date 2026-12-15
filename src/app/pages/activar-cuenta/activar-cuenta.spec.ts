import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivarCuenta } from './activar-cuenta';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';

describe('ActivarCuenta', () => {
  let component: ActivarCuenta;
  let fixture: ComponentFixture<ActivarCuenta>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ActivarCuenta],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(ActivarCuenta);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
