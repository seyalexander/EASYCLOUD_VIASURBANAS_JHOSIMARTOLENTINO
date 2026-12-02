import { TestBed } from '@angular/core/testing';

import { ServicioAudioCiudad } from './servicio-audio-ciudad';

describe('ServicioAudioCiudad', () => {
  let service: ServicioAudioCiudad;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ServicioAudioCiudad);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
