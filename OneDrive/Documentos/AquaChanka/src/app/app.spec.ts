import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App } from './app';
import { money, shortDaysSlash, whatsappLink } from './core/utils';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([])],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    expect(fixture.componentInstance).toBeTruthy();
  });
});

describe('utils', () => {
  it('ordena los días de la semana', () => {
    expect(shortDaysSlash(['Martes', 'Jueves', 'Miércoles'])).toBe('Mar/Mié/Jue');
  });

  it('agrega el código de Perú a los celulares de 9 dígitos', () => {
    expect(whatsappLink('987 654 321', 'Hola')).toContain('wa.me/51987654321');
  });

  it('formatea montos en soles', () => {
    expect(money(80)).toBe('S/ 80.00');
  });
});
