import {
  Component,
  OnDestroy,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  signal
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { PanelVehiculos } from '../../../../components/panel-vehiculos/panel-vehiculos/panel-vehiculos';
import { PanelParametrosCurva } from '../../../../components/panel-parametros-curva/panel-parametros-curva/panel-parametros-curva';
import { LienzoSimulacion } from '../../../../components/lienzo-simulacion/lienzo-simulacion/lienzo-simulacion';
import { ServicioGeometriaCurva } from '../../../../core/services/geometria/servicio-geometria-curva';
import { ServicioCinematicaVehiculo } from '../../../../core/services/cinematica/servicio-cinematica-vehiculo';

import { EspecificacionVehiculo, IdVehiculo } from '../../../../core/modelos/modelo-vehiculos';
import { CATALOGO_VEHICULOS } from '../../../../core/datos/catalogo-vehiculos';
import {
  NumeroCarril,
  ParametrosCurva,
  Punto2D,
  ResultadoGeometriaCurva,
  RutaOvalo
} from '../../../../core/modelos/modelo-curva';
import {
  ColorSemaforo,
  ConfiguracionTrafico,
  ModoMovimiento,
  PosturaVehiculo,
  SemaforoInterseccion,
  VehiculoEnEscena
} from '../../../../core/modelos/modelo-simulacion';
import { ServicioAudioCiudad } from '../../../../core/services/SonidoCiudad/servicio-audio-ciudad';

interface EstadoActorInterno {
  idInstancia: string;
  idVehiculo: IdVehiculo;
  ruta: RutaOvalo;
  carril: NumeroCarril;
  progreso: number;
  factorVelocidad: number;
  detenidoPorSemaforo?: boolean;
  /** false = el vehículo está fuera del mapa esperando volver a entrar por una vía de entrada. */
  activo?: boolean;
  /** Segundos de espera antes de intentar entrar de nuevo (solo si activo === false). */
  esperaSegundos?: number;
}

interface EstadoActorEvaluado {
  actor: EstadoActorInterno;
  spec: EspecificacionVehiculo;
  longitudRuta: number;
  /** Fracción del recorrido (0..1) que corresponde al tramo de entrada, donde actúan los semáforos. */
  fraccionEntrada: number;
  postura: PosturaVehiculo;
}

/**
 * Si es true, también circulan vehículos por las vías rectas que pasan por debajo del óvalo
 * (norte-a-sur y sur-a-norte). Esos vehículos se ocultan al cruzar bajo el tablero del óvalo
 * y reaparecen al salir por el otro lado.
 */
const PERMITIR_PASO_INFERIOR: boolean = true;

const TODAS_LAS_RUTAS: RutaOvalo[] = [
  'ovalo-perimetral',
  'sur-a-norte',
  'norte-a-sur',
  'oeste-a-este',
  'este-a-oeste',
  'norte-a-ovalo',
  'sur-a-ovalo',
  'oeste-a-ovalo',
  'este-a-ovalo',
  'ovalo-a-norte',
  'ovalo-a-sur',
  'ovalo-a-oeste',
  'ovalo-a-este'
];

/** Vías de entrada al óvalo (siempre se entra por aquí y se sale por la salida correspondiente). */
const RUTAS_INGRESO_OVALO: RutaOvalo[] = [
  'norte-a-ovalo',
  'sur-a-ovalo',
  'oeste-a-ovalo',
  'este-a-ovalo'
];

/**
 * Rutas de ingreso directo desde los extremos exteriores de las vías.
 * En Perú: subida hacia el Norte por la derecha (+X), bajada hacia el Sur por la izquierda (-X).
 */
const RUTAS_INGRESO_EXTREMOS: RutaOvalo[] = PERMITIR_PASO_INFERIOR
  ? [...RUTAS_INGRESO_OVALO, 'norte-a-sur', 'sur-a-norte']
  : RUTAS_INGRESO_OVALO;

@Component({
  selector: 'app-pagina-simulacion',
  imports: [PanelVehiculos, PanelParametrosCurva, LienzoSimulacion],
  templateUrl: './pagina-simulacion.html',
  styleUrl: './pagina-simulacion.css'
})
export class PaginaSimulacion implements OnDestroy {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly servicioGeometria = inject(ServicioGeometriaCurva);
  private readonly servicioCinematica = inject(ServicioCinematicaVehiculo);
  private readonly servicioAudio = inject(ServicioAudioCiudad);

  public readonly listaVehiculos = signal<EspecificacionVehiculo[]>(
    CATALOGO_VEHICULOS.map((v) => ({ ...v }))
  );

  public readonly idVehiculoSeleccionado = signal<IdVehiculo>('auto-compacto');

  // Parámetros universales por defecto para óvalo circular perfecto apto para todo tipo de vehículo (incluyendo articulados WB-15 / WB-20)
  public readonly parametrosCurva = signal<ParametrosCurva>({
    tipoCurva: 'compuesta-3-radios',
    sentidoGiro: 'derecha',
    rutaOvalo: 'norte-a-ovalo',
    carrilSeleccionado: 1,
    anchoCarrilMetros: 4.5,
    semiejeXMetros: 34,
    semiejeYMetros: 34,
    anguloDeflexionGrados: 90,
    radio1Metros: 26,
    radio2Metros: 15,
    radio3Metros: 24,
    desplazamiento1Metros: 1.5,
    desplazamiento2Metros: 1.5,
    anchoCalzadaMetros: 9.0,
    longitudTramoRectoMetros: 16
  });

  public readonly configuracionTrafico = signal<ConfiguracionTrafico>({
    modoTrafico: 'unico',
    cantidadVehiculos: 1,
    tiposHabilitados: [
      'auto-compacto',
      'suv-sedan',
      'bus-urbano',
      'camion-rigido-su',
      'tractocamion-wb'
    ],
    incluirViaRecta: true
  });

  public readonly modoMovimiento = signal<ModoMovimiento>('automatico');
  public readonly estaReproduciendo = signal<boolean>(true);
  public readonly progreso = signal<number>(0);
  public readonly velocidad = signal<number>(1.0);
  public readonly tiempoCicloSemaforo = signal<number>(0);

  private readonly actoresInternos = signal<EstadoActorInterno[]>([
    {
      idInstancia: 'veh-principal',
      idVehiculo: 'auto-compacto',
      ruta: this.normalizarRutaIngresoDirecto('norte-a-ovalo'),
      carril: 1,
      progreso: 0,
      factorVelocidad: 1,
      detenidoPorSemaforo: false,
      activo: true,
      esperaSegundos: 0
    }
  ]);

  public readonly vehiculoActual = computed<EspecificacionVehiculo>(() => {
    const id = this.idVehiculoSeleccionado();
    const encontrado = this.listaVehiculos().find((v) => v.id === id);
    return encontrado ?? this.listaVehiculos()[0];
  });

  public readonly geometriaActual = computed(() =>
    this.servicioGeometria.calcularGeometria(this.parametrosCurva())
  );

  /**
   * Geometría de cada ruta y carril. Las rutas de entrada al óvalo se componen con su vía de
   * salida en UN solo recorrido continuo (entrada → óvalo → salida), así el vehículo nunca
   * salta de un punto a otro ni cambia de ruta a mitad de camino.
   * Se recalcula solo cuando cambian los parámetros de la curva (no en cada cuadro).
   */
  private readonly mapaGeometrias = computed(() => {
    const base = this.parametrosCurva();
    const carriles: NumeroCarril[] = [1, 2];

    const crudas = new Map<string, ResultadoGeometriaCurva>();
    for (const ruta of TODAS_LAS_RUTAS) {
      for (const carril of carriles) {
        crudas.set(
          `${ruta}:${carril}`,
          this.servicioGeometria.calcularGeometriaParaRuta(base, ruta, carril)
        );
      }
    }

    const anillos: Punto2D[][] = carriles.map(
      (carril) =>
        crudas.get(`ovalo-perimetral:${carril}`)?.puntosEje ??
        this.servicioGeometria.calcularGeometriaParaRuta(base, 'ovalo-perimetral', carril)
          .puntosEje
    );

    const mapa = new Map<string, ResultadoGeometriaCurva>();
    for (const ruta of TODAS_LAS_RUTAS) {
      for (const carril of carriles) {
        const clave = `${ruta}:${carril}`;
        const cruda = crudas.get(clave) as ResultadoGeometriaCurva;
        const rutaSalida = this.obtenerRutaSalidaCorrespondiente(ruta);

        if (!rutaSalida) {
          mapa.set(clave, cruda);
          continue;
        }

        const carrilSalida = this.obtenerCarrilSegunSentidoPeru(rutaSalida, carril);
        const salida = crudas.get(`${rutaSalida}:${carrilSalida}`);
        mapa.set(clave, salida ? this.componerRutaCompleta(cruda, salida, anillos) : cruda);
      }
    }

    return mapa;
  });

  public readonly semaforos = computed<SemaforoInterseccion[]>(() => {
    const base = this.parametrosCurva();
    const t = this.tiempoCicloSemaforo();
    const duracionCiclo = 50;
    const fase = ((t % duracionCiclo) + duracionCiclo) % duracionCiclo;

    // Semáforos en ANARANJADO -> Fase 1 (C = 50 s):
    // Verde [0..22), Amarillo [22..25), Rojo [25..50) [TR1: 25..26]
    const estadoFase1Anaranjado: ColorSemaforo =
      fase < 22 ? 'verde' : fase < 25 ? 'amarillo' : 'rojo';

    // Semáforos en AMARILLO -> Fase 2 (C = 50 s):
    // Rojo [0..26), Verde [26..45), Amarillo [45..48), Rojo [48..50) [TR2: 48..50]
    const estadoFase2Amarillo: ColorSemaforo =
      fase < 26 ? 'rojo' : fase < 45 ? 'verde' : fase < 48 ? 'amarillo' : 'rojo';

    const radioCircular = Math.max(base.semiejeXMetros, base.semiejeYMetros);
    const rx = radioCircular;
    const ry = radioCircular;
    const anchoDosCarriles = base.anchoCalzadaMetros;
    const separacionSentidos = Math.max(4.5, base.anchoCarrilMetros * 1.4);
    const xSubidaCentral = separacionSentidos / 2 + anchoDosCarriles / 2;
    const xBajadaCentral = -(separacionSentidos / 2 + anchoDosCarriles / 2);
    const xRamalIzquierdo = xBajadaCentral - anchoDosCarriles;
    const xRamalDerecho = xSubidaCentral + anchoDosCarriles;
    const yInferior = -(separacionSentidos / 2 + anchoDosCarriles / 2);
    const ySuperior = separacionSentidos / 2 + anchoDosCarriles / 2;

    const margenAntesOvalo = Math.max(3.5, anchoDosCarriles * 0.65);

    // Anaranjado superior (acceso norte) -> Fase 1
    const posNorteAnaranjado: Punto2D = {
      x: xRamalIzquierdo - anchoDosCarriles * 0.55,
      y: ry + margenAntesOvalo
    };
    // Anaranjado inferior (acceso sur) -> Fase 1
    const posSurAnaranjado: Punto2D = {
      x: xRamalDerecho + anchoDosCarriles * 0.55,
      y: -(ry + margenAntesOvalo)
    };
    // Amarillo derecho (acceso este) -> Fase 2
    const posEsteAmarillo: Punto2D = {
      x: rx + margenAntesOvalo,
      y: ySuperior + anchoDosCarriles * 0.55
    };
    // Amarillo izquierdo (acceso oeste) -> Fase 2
    const posOesteAmarillo: Punto2D = {
      x: -(rx + margenAntesOvalo),
      y: yInferior - anchoDosCarriles * 0.55
    };

    const progSn = this.calcularProgresoEnY(base, 'sur-a-norte', posSurAnaranjado.y);
    const progNs = this.calcularProgresoEnY(base, 'norte-a-sur', posNorteAnaranjado.y);

    return [
      {
        id: 'sem-norte-fase-1',
        etiqueta: '',
        ruta: 'norte-a-ovalo',
        posicion: posNorteAnaranjado,
        progresoLineaDetencion: progNs,
        estado: estadoFase1Anaranjado
      },
      {
        id: 'sem-sur-fase-1',
        etiqueta: '',
        ruta: 'sur-a-ovalo',
        posicion: posSurAnaranjado,
        progresoLineaDetencion: progSn,
        estado: estadoFase1Anaranjado
      },
      {
        id: 'sem-este-fase-2',
        etiqueta: '',
        ruta: 'este-a-ovalo',
        posicion: posEsteAmarillo,
        progresoLineaDetencion: 0.32,
        estado: estadoFase2Amarillo
      },
      {
        id: 'sem-oeste-fase-2',
        etiqueta: '',
        ruta: 'oeste-a-ovalo',
        posicion: posOesteAmarillo,
        progresoLineaDetencion: 0.32,
        estado: estadoFase2Amarillo
      }
    ];
  });

  /** Solo los vehículos que están dentro del mapa (los que esperan para entrar no se dibujan). */
  public readonly vehiculosEnEscena = computed<VehiculoEnEscena[]>(() => {
    const actores = this.actoresInternos();
    const catalogo = this.listaVehiculos();
    const mapaGeom = this.mapaGeometrias();
    const geomBase = this.geometriaActual();

    return actores
      .filter((actor) => actor.activo !== false)
      .map((actor) => {
        const spec =
          catalogo.find((v) => v.id === actor.idVehiculo) ?? this.vehiculoActual();
        const geomRuta = mapaGeom.get(`${actor.ruta}:${actor.carril}`) ?? geomBase;
        const postura = this.servicioCinematica.calcularPosturaEnProgreso(
          geomRuta,
          spec,
          actor.progreso
        );
        return {
          ...actor,
          postura
        };
      });
  });

  public readonly posturaActual = computed(() => {
    const principal = this.vehiculosEnEscena().find(
      (v) => v.idInstancia === 'veh-principal'
    );
    if (principal) {
      return principal.postura;
    }
    return this.servicioCinematica.calcularPosturaEnProgreso(
      this.geometriaActual(),
      this.vehiculoActual(),
      this.progreso()
    );
  });

  private idFrameAnimacion: number | null = null;
  private marcaTiempoAnterior: number | null = null;
  private contadorInstancias = 1;

  /** Fracción del recorrido compuesto que corresponde al tramo de entrada (por geometría). */
  private readonly fraccionEntradaPorGeometria = new WeakMap<ResultadoGeometriaCurva, number>();

  constructor() {
    effect(() => {
      const enFlujoAleatorio =
        this.configuracionTrafico().modoTrafico === 'fluido-aleatorio';
      const activo =
        this.modoMovimiento() === 'automatico' && this.estaReproduciendo();
      const audioActivo = activo && enFlujoAleatorio;

      this.servicioAudio.actualizarEstado(audioActivo, this.velocidad());

      if (activo) {
        this.iniciarBucleAnimacion();
      } else {
        this.detenerBucleAnimacion();
      }
    });
  }

  public ngOnDestroy(): void {
    this.detenerBucleAnimacion();
  }

  public alSeleccionarVehiculo(id: IdVehiculo): void {
    this.idVehiculoSeleccionado.set(id);
    const vehiculo = this.listaVehiculos().find((v) => v.id === id);
    if (vehiculo) {
      this.parametrosCurva.update((actuales) =>
        this.servicioGeometria.ajustarParametrosAVehiculo(actuales, vehiculo)
      );
    }
    this.regenerarFlotaVehicular();
  }

  public alAjustarCurvaAVehiculoActual(): void {
    this.parametrosCurva.update((actuales) =>
      this.servicioGeometria.ajustarParametrosAVehiculo(actuales, this.vehiculoActual())
    );
  }

  public alCambiarVehiculoPersonalizado(vehiculoActualizado: EspecificacionVehiculo): void {
    this.listaVehiculos.update((lista) =>
      lista.map((item) =>
        item.id === vehiculoActualizado.id ? { ...vehiculoActualizado } : item
      )
    );
    this.parametrosCurva.update((actuales) =>
      this.servicioGeometria.ajustarParametrosAVehiculo(actuales, vehiculoActualizado)
    );
  }

  public alCambiarParametros(nuevosParametros: ParametrosCurva): void {
    const anteriores = this.parametrosCurva();
    const calzadaCambio =
      nuevosParametros.anchoCalzadaMetros !== anteriores.anchoCalzadaMetros;

    const radioCircular =
      nuevosParametros.semiejeXMetros !== anteriores.semiejeXMetros
        ? nuevosParametros.semiejeXMetros
        : nuevosParametros.semiejeYMetros;

    this.parametrosCurva.set({
      ...nuevosParametros,
      semiejeXMetros: radioCircular,
      semiejeYMetros: radioCircular,
      anchoCarrilMetros: calzadaCambio
        ? Number((nuevosParametros.anchoCalzadaMetros / 2).toFixed(2))
        : nuevosParametros.anchoCarrilMetros
    });
  }

  public alCambiarConfiguracionTrafico(nuevaConfig: ConfiguracionTrafico): void {
    this.configuracionTrafico.set(nuevaConfig);
    this.regenerarFlotaVehicular();
    if (nuevaConfig.cantidadVehiculos > 1 && !this.estaReproduciendo()) {
      this.estaReproduciendo.set(true);
    }
  }

  public alCambiarModo(nuevoModo: ModoMovimiento): void {
    this.modoMovimiento.set(nuevoModo);
    if (nuevoModo === 'manual') {
      this.estaReproduciendo.set(false);
    }
  }

  public alAlternarReproduccion(): void {
    if (this.progreso() >= 1 && this.configuracionTrafico().cantidadVehiculos === 1) {
      this.progreso.set(0);
      this.actoresInternos.update((lista) =>
        lista.map((actor, indice) =>
          indice === 0
            ? { ...actor, progreso: 0, activo: true, detenidoPorSemaforo: false }
            : actor
        )
      );
    }
    this.estaReproduciendo.update((estado) => !estado);
  }

  public alReiniciarAnimacion(): void {
    this.progreso.set(0);
    this.tiempoCicloSemaforo.set(0);
    this.marcaTiempoAnterior = null;
    this.regenerarFlotaVehicular();
  }

  public alCambiarProgresoManual(nuevoProgreso: number): void {
    const acotado = Math.min(1, Math.max(0, nuevoProgreso));
    this.progreso.set(acotado);
    this.actoresInternos.update((lista) =>
      lista.map((actor, indice) =>
        indice === 0
          ? { ...actor, progreso: acotado, activo: true, detenidoPorSemaforo: false }
          : actor
      )
    );
  }

  public alCambiarVelocidad(nuevaVelocidad: number): void {
    this.velocidad.set(nuevaVelocidad);
  }

  public alAlternarAudio(): void {
    this.servicioAudio.alternarHabilitado();
    const audioActivo =
      this.modoMovimiento() === 'automatico' &&
      this.estaReproduciendo() &&
      this.configuracionTrafico().modoTrafico === 'fluido-aleatorio';
    this.servicioAudio.actualizarEstado(audioActivo, this.velocidad());
  }

  /**
   * Convierte cualquier ruta elegida en su vía de entrada al óvalo (o vía recta si está habilitada).
   */
  private normalizarRutaIngresoDirecto(ruta: RutaOvalo): RutaOvalo {
    if (RUTAS_INGRESO_EXTREMOS.includes(ruta)) {
      return ruta;
    }
    if (PERMITIR_PASO_INFERIOR && (ruta === 'norte-a-sur' || ruta === 'sur-a-norte')) {
      return ruta;
    }
    switch (ruta) {
      case 'ovalo-a-norte':
      case 'sur-a-norte':
        return 'sur-a-ovalo';
      case 'ovalo-a-sur':
      case 'norte-a-sur':
        return 'norte-a-ovalo';
      case 'ovalo-a-este':
      case 'oeste-a-este':
        return 'oeste-a-ovalo';
      case 'ovalo-a-oeste':
      case 'este-a-oeste':
        return 'este-a-ovalo';
      default:
        return 'norte-a-ovalo';
    }
  }

  /**
   * Une la ruta de entrada con la de salida en una sola geometría continua.
   * Los bordes se concatenan con un punto NaN como separador (el servicio de cinemática lo
   * interpreta como corte entre tramos).
   */
  private componerRutaCompleta(
    entrada: ResultadoGeometriaCurva,
    salida: ResultadoGeometriaCurva,
    anillos: Punto2D[][]
  ): ResultadoGeometriaCurva {
    const puntosEje = this.servicioCinematica.unirTrayectorias(
      entrada.puntosEje,
      salida.puntosEje,
      anillos
    );
    if (puntosEje.length < 2) {
      return entrada;
    }

    const longitudTotal = this.servicioCinematica.longitudPolilinea(puntosEje);
    const longitudEntrada = this.servicioCinematica.longitudPolilinea(
      this.servicioCinematica.limpiarTrayectoria(entrada.puntosEje)
    );

    const separador: Punto2D = { x: Number.NaN, y: Number.NaN };
    const compuesta: ResultadoGeometriaCurva = {
      ...entrada,
      puntosEje,
      puntosBordeInterno: [...entrada.puntosBordeInterno, separador, ...salida.puntosBordeInterno],
      puntosBordeExterno: [...entrada.puntosBordeExterno, separador, ...salida.puntosBordeExterno],
      longitudTotalRecorridoMetros: longitudTotal
    };
    this.fraccionEntradaPorGeometria.set(
      compuesta,
      longitudTotal > 0 ? Math.min(1, longitudEntrada / longitudTotal + 0.02) : 1
    );
    return compuesta;
  }

  private calcularProgresoEnY(
    base: ParametrosCurva,
    ruta: RutaOvalo,
    yObjetivo: number
  ): number {
    const geom = this.servicioGeometria.calcularGeometriaParaRuta(base, ruta, 1);
    const pts = geom.puntosEje;
    if (pts.length < 2) return 0.36;

    let mejorIdx = 0;
    let menorDifY = Number.POSITIVE_INFINITY;
    for (let i = 0; i < pts.length; i++) {
      const dif = Math.abs(pts[i].y - yObjetivo);
      if (dif < menorDifY) {
        menorDifY = dif;
        mejorIdx = i;
      }
    }
    return Math.max(0.05, Math.min(0.92, mejorIdx / (pts.length - 1)));
  }

  private obtenerCarrilSegunSentidoPeru(ruta: RutaOvalo, respaldo: NumeroCarril): NumeroCarril {
    switch (ruta) {
      case 'sur-a-norte':
      case 'sur-a-ovalo':
        return 2;
      case 'norte-a-sur':
      case 'norte-a-ovalo':
        return 1;
      default:
        return respaldo;
    }
  }

  private elegirRutaIngresoExtremo(
    indice: number,
    config: ConfiguracionTrafico,
    rutaBase: RutaOvalo
  ): RutaOvalo {
    const candidatas = RUTAS_INGRESO_OVALO.slice();
    if (PERMITIR_PASO_INFERIOR && config.incluirViaRecta) {
      candidatas.push('norte-a-sur', 'sur-a-norte');
    }

    if (config.modoTrafico === 'unico') {
      const rutaDirectaBase = this.normalizarRutaIngresoDirecto(rutaBase);
      return candidatas.includes(rutaDirectaBase) ? rutaDirectaBase : candidatas[0];
    }

    return candidatas[indice % candidatas.length];
  }

  private estaPuntoLibreEnEntrada(
    puntoInicio: Punto2D,
    largoNuevoVehiculo: number,
    posicionesOcupadas: { pos: Punto2D; largo: number }[]
  ): boolean {
    const distanciaMinimaEntrada = largoNuevoVehiculo + 6.5;
    return !posicionesOcupadas.some((o) => {
      const dist = Math.hypot(puntoInicio.x - o.pos.x, puntoInicio.y - o.pos.y);
      return dist < Math.max(distanciaMinimaEntrada, o.largo + 6.0);
    });
  }

  private regenerarFlotaVehicular(): void {
    const config = this.configuracionTrafico();
    const total = Math.max(1, config.cantidadVehiculos);
    const idBase = this.idVehiculoSeleccionado();
    const carrilBase = this.parametrosCurva().carrilSeleccionado;
    const rutaBase = this.normalizarRutaIngresoDirecto(this.parametrosCurva().rutaOvalo);
    const mapaGeom = this.mapaGeometrias();
    const catalogo = this.listaVehiculos();

    const nuevos: EstadoActorInterno[] = [];
    const posicionesOcupadas: { pos: Punto2D; largo: number }[] = [];

    for (let i = 0; i < total; i++) {
      if (i === 0) {
        const spec0 = catalogo.find((v) => v.id === idBase) ?? this.vehiculoActual();
        const geom0 = mapaGeom.get(`${rutaBase}:${carrilBase}`) ?? this.geometriaActual();
        const post0 = this.servicioCinematica.calcularPosturaEnProgreso(
          geom0,
          spec0,
          0
        );
        nuevos.push({
          idInstancia: 'veh-principal',
          idVehiculo: idBase,
          ruta: rutaBase,
          carril: carrilBase,
          progreso: 0,
          factorVelocidad: 1.0,
          detenidoPorSemaforo: false,
          activo: true,
          esperaSegundos: 0
        });
        posicionesOcupadas.push({
          pos: post0.posicionEjeTrasero,
          largo: spec0.largoMetros
        });
        continue;
      }

      const rutaAsignada = this.elegirRutaIngresoExtremo(i, config, rutaBase);
      const carrilAsignado = this.obtenerCarrilSegunSentidoPeru(
        rutaAsignada,
        i % 2 === 0 ? 1 : 2
      );
      const idVehiculoAsignado =
        config.modoTrafico === 'fluido-aleatorio'
          ? this.elegirTipoAleatorio(config.tiposHabilitados, idBase)
          : idBase;
      const spec =
        catalogo.find((v) => v.id === idVehiculoAsignado) ?? this.vehiculoActual();
      const geom = mapaGeom.get(`${rutaAsignada}:${carrilAsignado}`) ?? this.geometriaActual();

      const postExtremo = this.servicioCinematica.calcularPosturaEnProgreso(geom, spec, 0);
      const entradaLibre = this.estaPuntoLibreEnEntrada(
        postExtremo.posicionEjeTrasero,
        spec.largoMetros,
        posicionesOcupadas
      );

      if (entradaLibre) {
        posicionesOcupadas.push({
          pos: postExtremo.posicionEjeTrasero,
          largo: spec.largoMetros
        });
      }

      // Si la entrada está ocupada, el vehículo espera fuera del mapa y entra cuando haya hueco.
      nuevos.push({
        idInstancia: `veh-${++this.contadorInstancias}`,
        idVehiculo: idVehiculoAsignado,
        ruta: rutaAsignada,
        carril: carrilAsignado,
        progreso: 0,
        factorVelocidad:
          config.modoTrafico === 'fluido-aleatorio'
            ? 0.92 + ((i * 5) % 4) * 0.05
            : 1.0,
        detenidoPorSemaforo: false,
        activo: entradaLibre,
        esperaSegundos: entradaLibre ? 0 : 0.8 + i * 0.5
      });
    }

    this.progreso.set(0);
    this.actoresInternos.set(nuevos);
  }

  private elegirTipoAleatorio(
    habilitados: IdVehiculo[],
    respaldo: IdVehiculo
  ): IdVehiculo {
    if (habilitados.length === 0) {
      return respaldo;
    }
    const idx = Math.floor(Math.random() * habilitados.length);
    return habilitados[idx];
  }

  private iniciarBucleAnimacion(): void {
    if (!isPlatformBrowser(this.platformId) || this.idFrameAnimacion !== null) {
      return;
    }

    this.marcaTiempoAnterior = null;

    const pasoFrame = (timestamp: number): void => {
      if (this.marcaTiempoAnterior !== null) {
        const deltaSegundos = Math.min(
          0.1,
          (timestamp - this.marcaTiempoAnterior) / 1000
        );
        const velFactor = Math.max(0.1, this.velocidad());

        this.tiempoCicloSemaforo.update((prev) => prev + deltaSegundos * velFactor);

        const duracionCicloSegundos = 8 / velFactor;
        const incrementoBase = deltaSegundos / duracionCicloSegundos;
        const config = this.configuracionTrafico();
        const esFlujoContinuo =
          config.modoTrafico === 'fluido-aleatorio' || config.cantidadVehiculos > 1;

        const actualizados = this.avanzarActoresContinuo(
          this.actoresInternos(),
          incrementoBase,
          esFlujoContinuo,
          deltaSegundos
        );

        this.actoresInternos.set(actualizados);

        const principal = actualizados[0];
        if (principal) {
          this.progreso.set(principal.progreso);
          if (!esFlujoContinuo && principal.progreso >= 1) {
            this.estaReproduciendo.set(false);
            this.detenerBucleAnimacion();
            return;
          }
        }
      }

      this.marcaTiempoAnterior = timestamp;
      this.idFrameAnimacion = requestAnimationFrame(pasoFrame);
    };

    this.idFrameAnimacion = requestAnimationFrame(pasoFrame);
  }

  private aplicaSemaforoARuta(semRuta: RutaOvalo, actorRuta: RutaOvalo): boolean {
    return semRuta === actorRuta;
  }

  private evaluarActor(
    actor: EstadoActorInterno,
    catalogo: EspecificacionVehiculo[],
    mapaGeom: Map<string, ResultadoGeometriaCurva>,
    longBase: number
  ): EstadoActorEvaluado {
    const spec =
      catalogo.find((v) => v.id === actor.idVehiculo) ?? this.vehiculoActual();
    const geomRuta = mapaGeom.get(`${actor.ruta}:${actor.carril}`);
    const longitudRuta = Math.max(
      30,
      geomRuta?.longitudTotalRecorridoMetros ?? longBase
    );
    const postura = this.servicioCinematica.calcularPosturaEnProgreso(
      geomRuta ?? this.geometriaActual(),
      spec,
      actor.progreso
    );
    const fraccionEntrada = geomRuta
      ? (this.fraccionEntradaPorGeometria.get(geomRuta) ?? 1)
      : 1;
    return { actor, spec, longitudRuta, fraccionEntrada, postura };
  }

  /**
   * Intenta que un vehículo (que salió del mapa por su vía de salida) vuelva a entrar por el
   * extremo de una vía de entrada. Devuelve null si la entrada está ocupada.
   */
  private intentarReingreso(
    actor: EstadoActorInterno,
    indice: number,
    ocupadas: { pos: Punto2D; largo: number }[],
    catalogo: EspecificacionVehiculo[],
    mapaGeom: Map<string, ResultadoGeometriaCurva>,
    config: ConfiguracionTrafico
  ): EstadoActorInterno | null {
    const rutaBaseDirecta = this.normalizarRutaIngresoDirecto(
      this.parametrosCurva().rutaOvalo
    );
    const nuevaRuta =
      indice === 0
        ? rutaBaseDirecta
        : this.elegirRutaIngresoExtremo(
            indice + Math.floor(Math.random() * RUTAS_INGRESO_EXTREMOS.length),
            config,
            rutaBaseDirecta
          );
    const nuevoCarril = this.obtenerCarrilSegunSentidoPeru(
      nuevaRuta,
      indice === 0
        ? this.parametrosCurva().carrilSeleccionado
        : Math.random() < 0.5
          ? 1
          : 2
    );
    const nuevoTipo =
      indice === 0
        ? this.idVehiculoSeleccionado()
        : config.modoTrafico === 'fluido-aleatorio'
          ? this.elegirTipoAleatorio(
              config.tiposHabilitados,
              this.idVehiculoSeleccionado()
            )
          : this.idVehiculoSeleccionado();

    const nuevaSpec = catalogo.find((v) => v.id === nuevoTipo) ?? this.vehiculoActual();
    const nuevaGeom =
      mapaGeom.get(`${nuevaRuta}:${nuevoCarril}`) ?? this.geometriaActual();
    const postInicio = this.servicioCinematica.calcularPosturaEnProgreso(
      nuevaGeom,
      nuevaSpec,
      0
    );

    if (
      !this.estaPuntoLibreEnEntrada(
        postInicio.posicionEjeTrasero,
        nuevaSpec.largoMetros,
        ocupadas
      )
    ) {
      return null;
    }

    ocupadas.push({
      pos: postInicio.posicionEjeTrasero,
      largo: nuevaSpec.largoMetros
    });

    return {
      ...actor,
      idVehiculo: nuevoTipo,
      ruta: nuevaRuta,
      carril: nuevoCarril,
      progreso: 0,
      detenidoPorSemaforo: false,
      activo: true,
      esperaSegundos: 0
    };
  }

  private avanzarActoresContinuo(
    actores: EstadoActorInterno[],
    incrementoBase: number,
    flujoContinuo: boolean,
    deltaSegundos: number
  ): EstadoActorInterno[] {
    const config = this.configuracionTrafico();
    const catalogo = this.listaVehiculos();
    const mapaGeom = this.mapaGeometrias();
    const longBase = Math.max(40, this.geometriaActual().longitudTotalRecorridoMetros);
    const listaSemaforos = this.semaforos();

    // Solo los vehículos activos (dentro del mapa) se evalúan y participan en el tráfico.
    const evaluados: (EstadoActorEvaluado | null)[] = actores.map((actor) =>
      actor.activo === false ? null : this.evaluarActor(actor, catalogo, mapaGeom, longBase)
    );

    const posicionesActivas: { pos: Punto2D; largo: number }[] = [];
    for (const e of evaluados) {
      if (e) {
        posicionesActivas.push({
          pos: e.postura.posicionEjeTrasero,
          largo: e.spec.largoMetros
        });
      }
    }

    return actores.map((actorOriginal, indice) => {
      const actual = evaluados[indice];

      // --- Vehículo fuera del mapa: espera su turno y vuelve a entrar por una vía de entrada ---
      if (!actual) {
        const espera = (actorOriginal.esperaSegundos ?? 0) - deltaSegundos;
        if (espera > 0) {
          return { ...actorOriginal, esperaSegundos: espera };
        }
        const reingreso = this.intentarReingreso(
          actorOriginal,
          indice,
          posicionesActivas,
          catalogo,
          mapaGeom,
          config
        );
        return reingreso ?? { ...actorOriginal, esperaSegundos: 0.5 };
      }

      const { actor, spec, longitudRuta, fraccionEntrada, postura } = actual;
      const ajusteLongitud = longBase / longitudRuta;
      let paso = Math.max(0.0004, incrementoBase * actor.factorVelocidad * ajusteLongitud);
      let detenidoPorSemaforo = false;

      const dirX = Math.cos(postura.anguloCarroceriaRad);
      const dirY = Math.sin(postura.anguloCarroceriaRad);
      const frenteX =
        postura.posicionEjeTrasero.x +
        dirX * Math.max(1, spec.largoMetros - spec.vueloTraseroMetros);
      const frenteY =
        postura.posicionEjeTrasero.y +
        dirY * Math.max(1, spec.largoMetros - spec.vueloTraseroMetros);

      const distanciaZonaFrenado = Math.max(10, spec.largoMetros + 8.5);
      const distanciaLineaDetencion = 2.4;

      // Los semáforos regulan el tramo de entrada; ya dentro del óvalo no frenan al vehículo.
      const enTramoDeEntrada = actor.progreso <= fraccionEntrada;

      for (const sem of listaSemaforos) {
        if (!enTramoDeEntrada || !this.aplicaSemaforoARuta(sem.ruta, actor.ruta)) {
          continue;
        }
        if (sem.estado !== 'rojo' && sem.estado !== 'amarillo') {
          continue;
        }

        const dxSem = sem.posicion.x - frenteX;
        const dySem = sem.posicion.y - frenteY;
        const distanciaDirecta = Math.hypot(dxSem, dySem);

        if (distanciaDirecta > distanciaZonaFrenado) {
          continue;
        }

        const avanceHaciaSem =
          distanciaDirecta > 0.001
            ? (dxSem * dirX + dySem * dirY) / distanciaDirecta
            : 1;

        if (avanceHaciaSem > 0.25) {
          if (distanciaDirecta <= distanciaLineaDetencion) {
            paso = 0;
            detenidoPorSemaforo = true;
            break;
          }

          const debeDetener =
            sem.estado === 'rojo' || distanciaDirecta > distanciaZonaFrenado * 0.35;

          if (debeDetener) {
            const proporcion =
              (distanciaDirecta - distanciaLineaDetencion) /
              Math.max(0.5, distanciaZonaFrenado - distanciaLineaDetencion);
            paso *= Math.max(0.05, Math.min(1, proporcion));
          }
        }
      }

      if (!detenidoPorSemaforo && paso > 0) {
        const centroActualX =
          postura.posicionEjeTrasero.x +
          dirX * (spec.largoMetros * 0.5 - spec.vueloTraseroMetros);
        const centroActualY =
          postura.posicionEjeTrasero.y +
          dirY * (spec.largoMetros * 0.5 - spec.vueloTraseroMetros);

        let factorSeguimiento = 1;

        for (let j = 0; j < evaluados.length; j++) {
          if (indice === j) {
            continue;
          }
          const otro = evaluados[j];
          if (!otro) {
            continue;
          }
          const otroDirX = Math.cos(otro.postura.anguloCarroceriaRad);
          const otroDirY = Math.sin(otro.postura.anguloCarroceriaRad);
          const otroCentroX =
            otro.postura.posicionEjeTrasero.x +
            otroDirX * (otro.spec.largoMetros * 0.5 - otro.spec.vueloTraseroMetros);
          const otroCentroY =
            otro.postura.posicionEjeTrasero.y +
            otroDirY * (otro.spec.largoMetros * 0.5 - otro.spec.vueloTraseroMetros);

          const dx = otroCentroX - centroActualX;
          const dy = otroCentroY - centroActualY;
          const distanciaCentros = Math.hypot(dx, dy);

          const distanciaMinima =
            (spec.largoMetros + otro.spec.largoMetros) * 0.5 + 2.4;
          const zonaAdaptacion = distanciaMinima + 4.5;

          if (distanciaCentros < zonaAdaptacion && distanciaCentros > 0.001) {
            const productoEscalar = (dx * dirX + dy * dirY) / distanciaCentros;
            if (productoEscalar > 0.15) {
              if (distanciaCentros <= distanciaMinima) {
                factorSeguimiento = Math.min(factorSeguimiento, 0.12);
              } else {
                const ratio =
                  (distanciaCentros - distanciaMinima) /
                  (zonaAdaptacion - distanciaMinima);
                factorSeguimiento = Math.min(
                  factorSeguimiento,
                  Math.max(0.2, ratio)
                );
              }
            }
          }
        }

        paso *= factorSeguimiento;
      }

      if (
        config.modoTrafico === 'fluido-aleatorio' &&
        actor.idVehiculo === 'bus-urbano' &&
        !detenidoPorSemaforo &&
        paso > 0 &&
        Math.random() < 0.004
      ) {
        this.servicioAudio.reproducirClaxonLeve();
      }

      const siguienteProgreso = actor.progreso + paso;

      if (siguienteProgreso >= 1) {
        if (!flujoContinuo) {
          return { ...actor, progreso: 1, detenidoPorSemaforo: false };
        }

        return {
          ...actor,
          progreso: 0,
          detenidoPorSemaforo: false,
          activo: false,
          esperaSegundos: 0.4 + Math.random() * 0.8
        };
      }

      return {
        ...actor,
        progreso: siguienteProgreso,
        detenidoPorSemaforo
      };
    });
  }

  private detenerBucleAnimacion(): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }
    if (this.idFrameAnimacion !== null) {
      cancelAnimationFrame(this.idFrameAnimacion);
      this.idFrameAnimacion = null;
    }
    this.marcaTiempoAnterior = null;
  }

  private obtenerRutaSalidaCorrespondiente(rutaEntrada: RutaOvalo): RutaOvalo | null {
    switch (rutaEntrada) {
      case 'norte-a-ovalo':
        return 'ovalo-a-este';
      case 'este-a-ovalo':
        return 'ovalo-a-norte';
      case 'sur-a-ovalo':
        return 'ovalo-a-oeste';
      case 'oeste-a-ovalo':
        return 'ovalo-a-sur';
      default:
        return null;
    }
  }
}