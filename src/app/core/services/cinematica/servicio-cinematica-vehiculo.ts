import { Injectable } from '@angular/core';
import { Punto2D, ResultadoGeometriaCurva } from '../../modelos/modelo-curva';
import { EspecificacionVehiculo } from '../../modelos/modelo-vehiculos';
import { EstadoHolgura, PosturaVehiculo } from '../../modelos/modelo-simulacion';

interface DireccionUnitaria {
  x: number;
  y: number;
}

interface TrayectoriaPreparada {
  puntos: Punto2D[];
  acumuladas: number[];
  total: number;
  dirInicial: DireccionUnitaria;
  dirFinal: DireccionUnitaria;
  /** Rumbo (desenrollado, sin saltos de 2π) en cada vértice, según la distancia entre ejes. */
  perfilesRumbo: Map<number, number[]>;
}

/** Puntos más cercanos que esto se consideran duplicados. */
const DISTANCIA_MINIMA_ENTRE_PUNTOS = 0.02;
/** Un autocruce que encierre menos recorrido que esto se trata como bucle y se elimina. */
const LONGITUD_MAXIMA_BUCLE_METROS = 60;
/** Máximo giro del rumbo por metro recorrido (evita giros de 360° por geometrías defectuosas). */
const TASA_MAXIMA_GIRO_RAD_POR_METRO = 1.0;
/** Ángulo máximo de las ruedas directrices. */
const ANGULO_MAXIMO_DIRECCION_RAD = 0.7;
/** Distancia bajo la cual el vehículo se considera invadiendo el borde. */
const UMBRAL_INVASION_METROS = 0.15;

@Injectable({
  providedIn: 'root'
})
export class ServicioCinematicaVehiculo {
  private readonly cacheTrayectorias = new WeakMap<object, TrayectoriaPreparada | null>();

  public calcularPosturaEnProgreso(
    geometria: ResultadoGeometriaCurva,
    vehiculo: EspecificacionVehiculo,
    progreso: number
  ): PosturaVehiculo {
    const progresoAcotado = Number.isFinite(progreso)
      ? Math.min(1, Math.max(0, progreso))
      : 0;

    const trayectoria = this.obtenerTrayectoria(geometria.puntosEje);
    if (!trayectoria) {
      return this.crearPosturaVacia(progresoAcotado);
    }

    const longitudInformada = geometria.longitudTotalRecorridoMetros;
    const distanciaRecorrida =
      progresoAcotado *
      (Number.isFinite(longitudInformada) && longitudInformada > 0
        ? longitudInformada
        : trayectoria.total);

    const distanciaObjetivo = progresoAcotado * trayectoria.total;
    const distanciaEjes = Math.max(1.0, vehiculo.distanciaEjesMetros);

    // El punto guía es el eje trasero, que siempre está exactamente sobre la trayectoria.
    const puntoGuia = this.puntoEnDistancia(trayectoria, distanciaObjetivo);

    // El rumbo de la carrocería se precalcula por vértice (continuo y sin saltos).
    const perfil = this.obtenerPerfilRumbo(trayectoria, distanciaEjes);
    const rumboDesenrollado = this.rumboEnDistancia(trayectoria, perfil, distanciaObjetivo);
    const anguloCarroceriaRad = this.normalizarAngulo(rumboDesenrollado);

    // Ángulo de dirección: curvatura local del rumbo en una ventana de una distancia entre ejes.
    const distanciaAdelante = Math.min(trayectoria.total, distanciaObjetivo + distanciaEjes);
    const distanciaAtras = Math.max(0, distanciaObjetivo - distanciaEjes);
    const ventana = distanciaAdelante - distanciaAtras;
    let curvatura = 0;
    if (ventana > 1e-6) {
      const rumboAdelante = this.rumboEnDistancia(trayectoria, perfil, distanciaAdelante);
      const rumboAtras = this.rumboEnDistancia(trayectoria, perfil, distanciaAtras);
      curvatura = (rumboAdelante - rumboAtras) / ventana;
    }
    const anguloDireccionRuedasRad = Math.max(
      -ANGULO_MAXIMO_DIRECCION_RAD,
      Math.min(ANGULO_MAXIMO_DIRECCION_RAD, Math.atan(distanciaEjes * curvatura))
    );

    const desplazamientoCentro = -vehiculo.vueloTraseroMetros + vehiculo.largoMetros / 2;
    const centroGeometricoX =
      puntoGuia.x + desplazamientoCentro * Math.cos(anguloCarroceriaRad);
    const centroGeometricoY =
      puntoGuia.y + desplazamientoCentro * Math.sin(anguloCarroceriaRad);

    const esquinasCarroceria = this.calcularCuatroEsquinas(
      { x: centroGeometricoX, y: centroGeometricoY },
      vehiculo.largoMetros,
      vehiculo.anchoMetros,
      anguloCarroceriaRad
    );

    const { estadoHolgura, distanciaMinimaBorde } = this.evaluarHolguraConBordes(
      esquinasCarroceria,
      geometria,
      vehiculo.holguraSeguridadMetros
    );

    return {
      distanciaRecorridaMetros: distanciaRecorrida,
      progreso: progresoAcotado,
      carril: 1,
      posicionEjeTrasero: puntoGuia,
      anguloCarroceriaRad,
      anguloDireccionRuedasRad,
      esquinasCarroceria,
      estadoHolgura,
      distanciaMinimaBordeMetros: distanciaMinimaBorde
    };
  }

  // ---------------------------------------------------------------------------
  // Utilidades públicas para construir recorridos continuos (entrada → óvalo → salida)
  // ---------------------------------------------------------------------------

  /**
   * Limpia una polilínea: quita puntos duplicados o no finitos y elimina los bucles
   * (autocruces pequeños) que provocan los giros de 360° de los vehículos.
   */
  public limpiarTrayectoria(puntos: readonly Punto2D[]): Punto2D[] {
    let limpia = this.quitarDuplicados(puntos);
    limpia = this.eliminarBucles(limpia);
    return this.quitarDuplicados(limpia);
  }

  public longitudPolilinea(puntos: readonly Punto2D[]): number {
    let total = 0;
    for (let i = 1; i < puntos.length; i++) {
      total += Math.hypot(puntos[i].x - puntos[i - 1].x, puntos[i].y - puntos[i - 1].y);
    }
    return total;
  }

  /**
   * Une la trayectoria de entrada con la de salida en un único recorrido continuo.
   * Si el final de la entrada no coincide con el inicio de la salida, genera un conector
   * siguiendo el anillo del óvalo (o una curva suave si no hay anillo disponible), de modo que
   * el vehículo nunca "salte" de un punto a otro.
   */
  public unirTrayectorias(
    entrada: readonly Punto2D[],
    salida: readonly Punto2D[],
    anillos: ReadonlyArray<readonly Punto2D[]>
  ): Punto2D[] {
    const tramoEntrada = this.limpiarTrayectoria(entrada);
    const tramoSalida = this.limpiarTrayectoria(salida);

    if (tramoEntrada.length < 2) {
      return tramoSalida;
    }
    if (tramoSalida.length < 2) {
      return tramoEntrada;
    }

    const toleranciaUnion = 0.35;
    const toleranciaSolape = 0.6;
    const fin = tramoEntrada[tramoEntrada.length - 1];
    const inicio = tramoSalida[0];

    if (Math.hypot(fin.x - inicio.x, fin.y - inicio.y) <= toleranciaUnion) {
      return this.limpiarTrayectoria([...tramoEntrada, ...tramoSalida]);
    }

    // La entrada ya llega a un punto de la salida: se empalma ahí.
    const indiceEnSalida = this.indiceMasCercano(tramoSalida, fin);
    if (
      indiceEnSalida > 0 &&
      Math.hypot(tramoSalida[indiceEnSalida].x - fin.x, tramoSalida[indiceEnSalida].y - fin.y) <=
        toleranciaSolape
    ) {
      return this.limpiarTrayectoria([...tramoEntrada, ...tramoSalida.slice(indiceEnSalida)]);
    }

    // La salida arranca en un punto por donde la entrada ya pasó: se empalma ahí.
    const indiceEnEntrada = this.indiceMasCercano(tramoEntrada, inicio);
    if (
      indiceEnEntrada < tramoEntrada.length - 1 &&
      Math.hypot(
        tramoEntrada[indiceEnEntrada].x - inicio.x,
        tramoEntrada[indiceEnEntrada].y - inicio.y
      ) <= toleranciaSolape
    ) {
      return this.limpiarTrayectoria([
        ...tramoEntrada.slice(0, indiceEnEntrada + 1),
        ...tramoSalida
      ]);
    }

    const conector = this.construirConector(tramoEntrada, tramoSalida, anillos);
    return this.limpiarTrayectoria([...tramoEntrada, ...conector, ...tramoSalida]);
  }

  // ---------------------------------------------------------------------------
  // Preparación de trayectorias (con caché por arreglo de puntos)
  // ---------------------------------------------------------------------------

  private obtenerTrayectoria(puntosEje: readonly Punto2D[]): TrayectoriaPreparada | null {
    if (this.cacheTrayectorias.has(puntosEje)) {
      return this.cacheTrayectorias.get(puntosEje) ?? null;
    }
    const preparada = this.prepararTrayectoria(puntosEje);
    this.cacheTrayectorias.set(puntosEje, preparada);
    return preparada;
  }

  private prepararTrayectoria(puntosEje: readonly Punto2D[]): TrayectoriaPreparada | null {
    const puntos = this.limpiarTrayectoria(puntosEje);
    if (puntos.length < 2) {
      return null;
    }

    const acumuladas: number[] = [0];
    let acumulado = 0;
    for (let i = 1; i < puntos.length; i++) {
      acumulado += Math.hypot(puntos[i].x - puntos[i - 1].x, puntos[i].y - puntos[i - 1].y);
      acumuladas.push(acumulado);
    }

    const ultimo = puntos.length - 1;
    const dirInicial = this.direccionEntre(puntos[0], puntos[1]);
    const dirFinal = this.direccionEntre(puntos[ultimo - 1], puntos[ultimo]);

    return {
      puntos,
      acumuladas,
      total: acumulado || 1,
      dirInicial,
      dirFinal,
      perfilesRumbo: new Map<number, number[]>()
    };
  }

  private direccionEntre(a: Punto2D, b: Punto2D): DireccionUnitaria {
    const largo = Math.hypot(b.x - a.x, b.y - a.y);
    if (largo < 1e-9) {
      return { x: 1, y: 0 };
    }
    return { x: (b.x - a.x) / largo, y: (b.y - a.y) / largo };
  }

  /**
   * Punto sobre la trayectoria a cierta distancia. Fuera de los extremos se extrapola en
   * línea recta con la tangente del extremo, así la mirada hacia adelante nunca se colapsa.
   */
  private puntoEnDistancia(trayectoria: TrayectoriaPreparada, distancia: number): Punto2D {
    const { puntos, acumuladas, total } = trayectoria;

    if (distancia <= 0) {
      return {
        x: puntos[0].x + trayectoria.dirInicial.x * distancia,
        y: puntos[0].y + trayectoria.dirInicial.y * distancia
      };
    }

    const ultimo = puntos.length - 1;
    if (distancia >= total) {
      const exceso = distancia - total;
      return {
        x: puntos[ultimo].x + trayectoria.dirFinal.x * exceso,
        y: puntos[ultimo].y + trayectoria.dirFinal.y * exceso
      };
    }

    const i = this.buscarSegmento(acumuladas, distancia);
    const tramo = acumuladas[i + 1] - acumuladas[i] || 1;
    const t = (distancia - acumuladas[i]) / tramo;
    return {
      x: puntos[i].x + (puntos[i + 1].x - puntos[i].x) * t,
      y: puntos[i].y + (puntos[i + 1].y - puntos[i].y) * t
    };
  }

  /** Índice i tal que acumuladas[i] <= distancia <= acumuladas[i + 1]. */
  private buscarSegmento(acumuladas: number[], distancia: number): number {
    let bajo = 0;
    let alto = acumuladas.length - 2;
    while (bajo < alto) {
      const medio = (bajo + alto) >> 1;
      if (acumuladas[medio + 1] >= distancia) {
        alto = medio;
      } else {
        bajo = medio + 1;
      }
    }
    return bajo;
  }

  private obtenerPerfilRumbo(trayectoria: TrayectoriaPreparada, distanciaEjes: number): number[] {
    const clave = Math.round(distanciaEjes * 100);
    const existente = trayectoria.perfilesRumbo.get(clave);
    if (existente) {
      return existente;
    }

    const { puntos, acumuladas } = trayectoria;
    const perfil: number[] = new Array<number>(puntos.length);
    let previo = Math.atan2(trayectoria.dirInicial.y, trayectoria.dirInicial.x);

    for (let i = 0; i < puntos.length; i++) {
      const adelante = this.puntoEnDistancia(trayectoria, acumuladas[i] + distanciaEjes);
      const dx = adelante.x - puntos[i].x;
      const dy = adelante.y - puntos[i].y;
      let angulo = Math.hypot(dx, dy) > 1e-6 ? Math.atan2(dy, dx) : previo;

      if (i === 0) {
        perfil[0] = angulo;
        previo = angulo;
        continue;
      }

      // Se desenrolla respecto al vértice anterior y se limita la tasa de giro.
      angulo = previo + this.normalizarAngulo(angulo - previo);
      const ds = Math.max(1e-6, acumuladas[i] - acumuladas[i - 1]);
      const maxDelta = TASA_MAXIMA_GIRO_RAD_POR_METRO * ds;
      const delta = Math.max(-maxDelta, Math.min(maxDelta, angulo - previo));
      angulo = previo + delta;

      perfil[i] = angulo;
      previo = angulo;
    }

    trayectoria.perfilesRumbo.set(clave, perfil);
    return perfil;
  }

  private rumboEnDistancia(
    trayectoria: TrayectoriaPreparada,
    perfil: number[],
    distancia: number
  ): number {
    if (distancia <= 0) {
      return perfil[0];
    }
    if (distancia >= trayectoria.total) {
      return perfil[perfil.length - 1];
    }
    const i = this.buscarSegmento(trayectoria.acumuladas, distancia);
    const tramo = trayectoria.acumuladas[i + 1] - trayectoria.acumuladas[i] || 1;
    const t = (distancia - trayectoria.acumuladas[i]) / tramo;
    return perfil[i] + (perfil[i + 1] - perfil[i]) * t;
  }

  // ---------------------------------------------------------------------------
  // Limpieza de polilíneas
  // ---------------------------------------------------------------------------

  private quitarDuplicados(puntos: readonly Punto2D[]): Punto2D[] {
    const resultado: Punto2D[] = [];
    for (const p of puntos) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) {
        continue;
      }
      const anterior = resultado[resultado.length - 1];
      if (
        anterior &&
        Math.hypot(p.x - anterior.x, p.y - anterior.y) < DISTANCIA_MINIMA_ENTRE_PUNTOS
      ) {
        continue;
      }
      resultado.push({ x: p.x, y: p.y });
    }
    return resultado;
  }

  /**
   * Elimina los bucles de la polilínea: cuando un segmento cruza a otro posterior y el tramo
   * entre ambos es corto, se corta el bucle y se deja solo el punto de cruce.
   */
  private eliminarBucles(puntos: Punto2D[]): Punto2D[] {
    let actual = puntos;

    for (let pasada = 0; pasada < 16; pasada++) {
      if (actual.length < 4) {
        break;
      }

      const acumuladas: number[] = [0];
      for (let i = 1; i < actual.length; i++) {
        acumuladas.push(
          acumuladas[i - 1] +
            Math.hypot(actual[i].x - actual[i - 1].x, actual[i].y - actual[i - 1].y)
        );
      }

      let corte: { i: number; j: number; punto: Punto2D } | null = null;

      buscar: for (let i = 0; i < actual.length - 1; i++) {
        for (let j = i + 2; j < actual.length - 1; j++) {
          if (acumuladas[j] - acumuladas[i + 1] > LONGITUD_MAXIMA_BUCLE_METROS) {
            break;
          }
          const cruce = this.interseccionSegmentos(
            actual[i],
            actual[i + 1],
            actual[j],
            actual[j + 1]
          );
          if (cruce) {
            corte = { i, j, punto: cruce };
            break buscar;
          }
        }
      }

      if (!corte) {
        break;
      }

      actual = [
        ...actual.slice(0, corte.i + 1),
        corte.punto,
        ...actual.slice(corte.j + 1)
      ];
    }

    return actual;
  }

  private interseccionSegmentos(a: Punto2D, b: Punto2D, c: Punto2D, d: Punto2D): Punto2D | null {
    const rx = b.x - a.x;
    const ry = b.y - a.y;
    const sx = d.x - c.x;
    const sy = d.y - c.y;
    const denominador = rx * sy - ry * sx;
    if (Math.abs(denominador) < 1e-12) {
      return null;
    }
    const qpx = c.x - a.x;
    const qpy = c.y - a.y;
    const t = (qpx * sy - qpy * sx) / denominador;
    const u = (qpx * ry - qpy * rx) / denominador;
    const margen = 1e-6;
    if (t > margen && t < 1 - margen && u > margen && u < 1 - margen) {
      return { x: a.x + t * rx, y: a.y + t * ry };
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // Conectores entre entrada y salida
  // ---------------------------------------------------------------------------

  private construirConector(
    entrada: Punto2D[],
    salida: Punto2D[],
    anillos: ReadonlyArray<readonly Punto2D[]>
  ): Punto2D[] {
    const fin = entrada[entrada.length - 1];
    const inicio = salida[0];
    const brecha = Math.hypot(fin.x - inicio.x, fin.y - inicio.y);

    // Brecha pequeña: basta con unir con una recta.
    if (brecha <= 2.5) {
      return [];
    }

    const rumboFin = this.rumboTerminal(entrada, true);
    const rumboInicio = this.rumboTerminal(salida, false);

    const porAnillo = this.conectorPorAnillo(fin, inicio, anillos);
    if (porAnillo) {
      return porAnillo;
    }

    return this.conectorHermite(fin, rumboFin, inicio, rumboInicio);
  }

  /** Rumbo de los últimos (o primeros) ~2 m de una polilínea. */
  private rumboTerminal(puntos: Punto2D[], alFinal: boolean): number {
    const n = puntos.length;
    if (alFinal) {
      const ancla = puntos[n - 1];
      for (let i = n - 2; i >= 0; i--) {
        if (Math.hypot(ancla.x - puntos[i].x, ancla.y - puntos[i].y) >= 2) {
          return Math.atan2(ancla.y - puntos[i].y, ancla.x - puntos[i].x);
        }
      }
      return Math.atan2(ancla.y - puntos[0].y, ancla.x - puntos[0].x);
    }
    const ancla = puntos[0];
    for (let i = 1; i < n; i++) {
      if (Math.hypot(puntos[i].x - ancla.x, puntos[i].y - ancla.y) >= 2) {
        return Math.atan2(puntos[i].y - ancla.y, puntos[i].x - ancla.x);
      }
    }
    return Math.atan2(puntos[n - 1].y - ancla.y, puntos[n - 1].x - ancla.x);
  }

  private conectorPorAnillo(
    fin: Punto2D,
    inicio: Punto2D,
    anillos: ReadonlyArray<readonly Punto2D[]>
  ): Punto2D[] | null {
    const distanciaMaximaAlAnillo = 5;
    let mejor: { anillo: Punto2D[]; iA: number; iB: number; costo: number } | null = null;

    for (const crudo of anillos) {
      const anillo = this.quitarDuplicados(crudo);
      if (anillo.length > 2) {
        const primero = anillo[0];
        const ultimo = anillo[anillo.length - 1];
        if (Math.hypot(primero.x - ultimo.x, primero.y - ultimo.y) < 0.5) {
          anillo.pop();
        }
      }
      if (anillo.length < 8) {
        continue;
      }

      const iA = this.indiceMasCercano(anillo, fin);
      const iB = this.indiceMasCercano(anillo, inicio);
      const dA = Math.hypot(anillo[iA].x - fin.x, anillo[iA].y - fin.y);
      const dB = Math.hypot(anillo[iB].x - inicio.x, anillo[iB].y - inicio.y);
      if (dA > distanciaMaximaAlAnillo || dB > distanciaMaximaAlAnillo) {
        continue;
      }
      const costo = dA + dB;
      if (!mejor || costo < mejor.costo) {
        mejor = { anillo, iA, iB, costo };
      }
    }

    if (!mejor) {
      return null;
    }

    const { anillo, iA, iB } = mejor;
    const n = anillo.length;

    // Sentido de marcha: siempre antihorario (tránsito por la derecha, como en Perú).
    // El signo del área del anillo indica si el orden de sus puntos es antihorario o no.
    let areaFirmada = 0;
    for (let i = 0; i < n; i++) {
      const p = anillo[i];
      const q = anillo[(i + 1) % n];
      areaFirmada += p.x * q.y - q.x * p.y;
    }
    const paso = areaFirmada >= 0 ? 1 : -1;

    const tramo: Punto2D[] = [anillo[iA]];
    let indice = iA;
    let guarda = 0;
    while (indice !== iB && guarda <= n) {
      indice = (indice + paso + n) % n;
      tramo.push(anillo[indice]);
      guarda++;
    }

    const longitudTramo = this.longitudPolilinea(tramo);
    const perimetro = this.longitudPolilinea([...anillo, anillo[0]]);
    if (longitudTramo < 1e-3 || longitudTramo > perimetro * 0.8) {
      return null;
    }

    // Se mezcla el desfase inicial y final para que el conector empalme exactamente.
    const desfaseA = { x: fin.x - anillo[iA].x, y: fin.y - anillo[iA].y };
    const desfaseB = { x: inicio.x - anillo[iB].x, y: inicio.y - anillo[iB].y };

    let recorrido = 0;
    return tramo.map((p, k) => {
      if (k > 0) {
        recorrido += Math.hypot(p.x - tramo[k - 1].x, p.y - tramo[k - 1].y);
      }
      const u = Math.min(1, Math.max(0, recorrido / longitudTramo));
      const t = u * u * (3 - 2 * u);
      return {
        x: p.x + desfaseA.x * (1 - t) + desfaseB.x * t,
        y: p.y + desfaseA.y * (1 - t) + desfaseB.y * t
      };
    });
  }

  private conectorHermite(
    fin: Punto2D,
    rumboFin: number,
    inicio: Punto2D,
    rumboInicio: number
  ): Punto2D[] {
    const distancia = Math.hypot(inicio.x - fin.x, inicio.y - fin.y);
    const m0x = Math.cos(rumboFin) * distancia;
    const m0y = Math.sin(rumboFin) * distancia;
    const m1x = Math.cos(rumboInicio) * distancia;
    const m1y = Math.sin(rumboInicio) * distancia;

    const muestras = 18;
    const resultado: Punto2D[] = [];
    for (let k = 1; k < muestras; k++) {
      const t = k / muestras;
      const t2 = t * t;
      const t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1;
      const h10 = t3 - 2 * t2 + t;
      const h01 = -2 * t3 + 3 * t2;
      const h11 = t3 - t2;
      resultado.push({
        x: h00 * fin.x + h10 * m0x + h01 * inicio.x + h11 * m1x,
        y: h00 * fin.y + h10 * m0y + h01 * inicio.y + h11 * m1y
      });
    }
    return resultado;
  }

  private indiceMasCercano(puntos: readonly Punto2D[], objetivo: Punto2D): number {
    let mejorIndice = 0;
    let mejorDistancia = Number.POSITIVE_INFINITY;
    for (let i = 0; i < puntos.length; i++) {
      const d = Math.hypot(puntos[i].x - objetivo.x, puntos[i].y - objetivo.y);
      if (d < mejorDistancia) {
        mejorDistancia = d;
        mejorIndice = i;
      }
    }
    return mejorIndice;
  }

  // ---------------------------------------------------------------------------
  // Carrocería y holguras
  // ---------------------------------------------------------------------------

  private calcularCuatroEsquinas(
    centro: Punto2D,
    largo: number,
    ancho: number,
    anguloRad: number
  ): Punto2D[] {
    const mitadLargo = largo / 2;
    const mitadAncho = ancho / 2;
    const cosA = Math.cos(anguloRad);
    const sinA = Math.sin(anguloRad);

    const locales: Punto2D[] = [
      { x: mitadLargo, y: mitadAncho },
      { x: mitadLargo, y: -mitadAncho },
      { x: -mitadLargo, y: -mitadAncho },
      { x: -mitadLargo, y: mitadAncho }
    ];

    return locales.map((pt) => ({
      x: centro.x + pt.x * cosA - pt.y * sinA,
      y: centro.y + pt.x * sinA + pt.y * cosA
    }));
  }

  private evaluarHolguraConBordes(
    esquinas: Punto2D[],
    geometria: ResultadoGeometriaCurva,
    holguraRequerida: number
  ): { estadoHolgura: EstadoHolgura; distanciaMinimaBorde: number } {
    let distanciaMinima = Number.POSITIVE_INFINITY;

    const revisarPolilinea = (borde: readonly Punto2D[]): void => {
      if (borde.length < 2) {
        return;
      }
      for (let i = 1; i < borde.length; i++) {
        const a = borde[i - 1];
        const b = borde[i];
        // Un punto con NaN actúa como separador entre tramos de borde independientes.
        if (
          !Number.isFinite(a.x) ||
          !Number.isFinite(a.y) ||
          !Number.isFinite(b.x) ||
          !Number.isFinite(b.y)
        ) {
          continue;
        }
        for (const esquina of esquinas) {
          const dist = this.distanciaPuntoASegmento(esquina, a, b);
          if (dist < distanciaMinima) {
            distanciaMinima = dist;
          }
        }
      }
    };

    revisarPolilinea(geometria.puntosBordeInterno);
    revisarPolilinea(geometria.puntosBordeExterno);

    if (!Number.isFinite(distanciaMinima)) {
      return { estadoHolgura: 'seguro', distanciaMinimaBorde: 0 };
    }

    if (distanciaMinima < UMBRAL_INVASION_METROS) {
      return { estadoHolgura: 'invasion', distanciaMinimaBorde: distanciaMinima };
    }
    if (distanciaMinima < holguraRequerida) {
      return { estadoHolgura: 'ajuste', distanciaMinimaBorde: distanciaMinima };
    }
    return { estadoHolgura: 'seguro', distanciaMinimaBorde: distanciaMinima };
  }

  private distanciaPuntoASegmento(p: Punto2D, a: Punto2D, b: Punto2D): number {
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const longitudCuadrada = abx * abx + aby * aby;
    if (longitudCuadrada === 0) {
      return Math.hypot(p.x - a.x, p.y - a.y);
    }
    const t = Math.max(
      0,
      Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / longitudCuadrada)
    );
    const proyX = a.x + t * abx;
    const proyY = a.y + t * aby;
    return Math.hypot(p.x - proyX, p.y - proyY);
  }

  private normalizarAngulo(anguloRad: number): number {
    let a = anguloRad;
    while (a > Math.PI) {
      a -= 2 * Math.PI;
    }
    while (a < -Math.PI) {
      a += 2 * Math.PI;
    }
    return a;
  }

  private crearPosturaVacia(progreso: number): PosturaVehiculo {
    return {
      distanciaRecorridaMetros: 0,
      progreso,
      carril: 1,
      posicionEjeTrasero: { x: 0, y: 0 },
      anguloCarroceriaRad: 0,
      anguloDireccionRuedasRad: 0,
      esquinasCarroceria: [],
      estadoHolgura: 'seguro',
      distanciaMinimaBordeMetros: 0
    };
  }
}