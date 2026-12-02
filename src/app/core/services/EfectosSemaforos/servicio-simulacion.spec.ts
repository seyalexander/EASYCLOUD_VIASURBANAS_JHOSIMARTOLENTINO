import { TestBed } from '@angular/core/testing';

import { ServicioSimulacion } from './servicio-simulacion';

describe('ServicioSimulacion', () => {
  let service: ServicioSimulacion;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ServicioSimulacion);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
