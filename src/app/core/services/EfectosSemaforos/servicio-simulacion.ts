import { Injectable } from '@angular/core';
import { Punto2D } from '../../modelos/modelo-curva';
import { SemaforoInterseccion } from '../../modelos/modelo-simulacion';

export type EstadoLuzSemaforo = 'verde' | 'amarillo' | 'rojo';
export type GrupoSemaforoInterseccion = 'fase-1-arriba-abajo' | 'fase-2-laterales';

@Injectable({
  providedIn: 'root'
})
export class ServicioSimulacion {
  public readonly duracionCicloSegundos = 50;

  /**
   * Diagrama de tiempos en dos fases (C = 50 s):
   * - Fase 1 (arriba y abajo): Verde [0..22), Amarillo [22..25), Rojo [25..50)
   * - Fase 2 (laterales horizontales): Rojo [0..26), Verde [26..45), Amarillo [45..48), Rojo [48..50)
   */
  public obtenerEstadoLuzPorDiagrama50s(
    tiempoSegundos: number,
    grupo: GrupoSemaforoInterseccion
  ): EstadoLuzSemaforo {
    const ciclo = this.duracionCicloSegundos;
    const t = ((tiempoSegundos % ciclo) + ciclo) % ciclo;

    if (grupo === 'fase-1-arriba-abajo') {
      if (t < 22) return 'verde';
      if (t < 25) return 'amarillo';
      return 'rojo';
    }

    if (t < 26) return 'rojo';
    if (t < 45) return 'verde';
    if (t < 48) return 'amarillo';
    return 'rojo';
  }

  public resolverGrupoSemaforo(sem: SemaforoInterseccion): GrupoSemaforoInterseccion {
    return Math.abs(sem.posicion.y) > Math.abs(sem.posicion.x)
      ? 'fase-1-arriba-abajo'
      : 'fase-2-laterales';
  }

  public crearSemaforosIniciales(
    medidasOvalo: { rxInt: number; ryInt: number; rxExt: number; ryExt: number },
    tiempoSegundos = 0
  ): SemaforoInterseccion[] {
    const posiciones: Punto2D[] = [
      { x: -5.5, y: medidasOvalo.ryExt + 2.5 }, // Arriba (Fase 1)
      { x: 5.5, y: -medidasOvalo.ryExt - 2.5 }, // Abajo (Fase 1)
      { x: -medidasOvalo.rxExt - 2.5, y: -5.5 }, // Lateral izquierdo (Fase 2)
      { x: medidasOvalo.rxExt + 2.5, y: 5.5 } // Lateral derecho (Fase 2)
    ];

    return posiciones.map((posicion, idx) => {
      const semBase: SemaforoInterseccion = {
        id: `sem-${idx + 1}`,
        posicion,
        estado: 'rojo'
      } as SemaforoInterseccion;

      return {
        ...semBase,
        estado: this.obtenerEstadoLuzPorDiagrama50s(
          tiempoSegundos,
          this.resolverGrupoSemaforo(semBase)
        )
      };
    });
  }

  public actualizarSemaforosPorTiempo(
    semaforosActuales: readonly SemaforoInterseccion[],
    tiempoSegundos: number
  ): SemaforoInterseccion[] {
    return semaforosActuales.map((sem) => ({
      ...sem,
      estado: this.obtenerEstadoLuzPorDiagrama50s(
        tiempoSegundos,
        this.resolverGrupoSemaforo(sem)
      )
    }));
  }
}