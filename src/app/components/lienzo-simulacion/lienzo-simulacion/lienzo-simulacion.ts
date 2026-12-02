import {
  AfterViewInit,
  Component,
  ElementRef,
  OnChanges,
  SimpleChanges,
  ViewChild,
  input
} from '@angular/core';
import { Punto2D, ResultadoGeometriaCurva } from '../../../core/modelos/modelo-curva';
import { EspecificacionVehiculo } from '../../../core/modelos/modelo-vehiculos';
import {
  PosturaVehiculo,
  SemaforoInterseccion,
  VehiculoEnEscena
} from '../../../core/modelos/modelo-simulacion';

@Component({
  selector: 'app-lienzo-simulacion',
  imports: [],
  templateUrl: './lienzo-simulacion.html',
  styleUrl: './lienzo-simulacion.css'
})
export class LienzoSimulacion implements AfterViewInit, OnChanges {
  @ViewChild('canvasSimulacion')
  private canvasRef?: ElementRef<HTMLCanvasElement>;

  public readonly geometria = input.required<ResultadoGeometriaCurva>();
  public readonly vehiculo = input.required<EspecificacionVehiculo>();
  public readonly postura = input.required<PosturaVehiculo>();
  public readonly catalogoVehiculos = input<readonly EspecificacionVehiculo[]>([]);
  public readonly vehiculosEnEscena = input<readonly VehiculoEnEscena[]>([]);
  public readonly semaforos = input<readonly SemaforoInterseccion[]>([]);

  private vistaLista = false;

  public ngAfterViewInit(): void {
    this.vistaLista = true;
    this.dibujarEscena();
  }

  public ngOnChanges(_changes: SimpleChanges): void {
    if (this.vistaLista) {
      this.dibujarEscena();
    }
  }

  public obtenerTextoEstado(): string {
    const estado = this.postura().estadoHolgura;
    if (estado === 'invasion') {
      return 'Alerta: Proximidad crítica / posible invasión de borde';
    }
    if (estado === 'ajuste') {
      return 'Holgura ajustada: menor a la recomendada';
    }
    return 'Trayectoria dentro de holgura segura';
  }

  public obtenerClasesEstado(): string {
    const estado = this.postura().estadoHolgura;
    if (estado === 'invasion') {
      return 'bg-red-100 text-red-700 border-red-200';
    }
    if (estado === 'ajuste') {
      return 'bg-amber-100 text-amber-800 border-amber-200';
    }
    return 'bg-emerald-100 text-emerald-800 border-emerald-200';
  }

  private dibujarEscena(): void {
    const canvas = this.canvasRef?.nativeElement;
    if (!canvas) {
      return;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }

    const anchoCanvas = canvas.width;
    const altoCanvas = canvas.height;

    const colorFondo = '#070a0f';
    const colorAsfalto = '#0e141e';
    const colorSardinel = '#cbd5e1';
    const colorLineaBorde = 'rgba(241, 245, 249, 0.85)';
    const colorLineaCarril = 'rgba(255, 255, 255, 0.72)';
    const colorVerdePlano = '#22c55e';
    const colorVerdeOscuro = '#14532d';
    const colorRojoCanalizacion = 'rgba(239, 68, 68, 0.58)';
    const colorBordeRojo = 'rgba(248, 113, 113, 0.95)';

    ctx.clearRect(0, 0, anchoCanvas, altoCanvas);
    ctx.fillStyle = colorFondo;
    ctx.fillRect(0, 0, anchoCanvas, altoCanvas);

    this.dibujarCuadriculaPlano(ctx, anchoCanvas, altoCanvas);

    const geom = this.geometria();
    if (!geom.esValida || geom.puntosEje.length < 2) {
      ctx.fillStyle = '#f8fafc';
      ctx.font = '600 15px Inter, sans-serif';
      ctx.fillText(geom.mensajeValidacion || 'Sin geometría válida.', 24, 40);
      return;
    }

    const puntosReferenciaEscala =
      geom.franjasViales.length > 0 ? geom.franjasViales.flat() : geom.puntosEje;

    const transformacion = this.calcularEscalaYOffset(
      puntosReferenciaEscala,
      anchoCanvas,
      altoCanvas
    );

    const aPantalla = (pt: Punto2D): Punto2D => ({
      x: transformacion.offsetX + pt.x * transformacion.escalaPxPorMetro,
      y: transformacion.offsetY - pt.y * transformacion.escalaPxPorMetro
    });

    const viasVerticales = geom.franjasViales.slice(0, 2);
    const viasHorizontales = geom.franjasViales.slice(2, 4);
    const ramalesLaterales = geom.franjasViales.slice(4, -1);
    const franjaAnillo =
      geom.franjasViales.length > 4
        ? geom.franjasViales[geom.franjasViales.length - 1]
        : null;

    const medidasOvalo = this.obtenerMedidasAnilloOvalo(franjaAnillo, geom);

    // 1. Vías horizontales y sus 2 carriles
    for (const viaX of viasHorizontales) {
      this.dibujarPoligonoRelleno(ctx, viaX, aPantalla, colorAsfalto, null, 0);
      this.dibujarBordesFranjaHorizontalSinCorteOvalo(
        ctx,
        viaX,
        medidasOvalo,
        aPantalla,
        colorLineaBorde
      );
    }

    ctx.save();
    ctx.setLineDash([8, 7]);
    for (const viaX of viasHorizontales) {
      this.dibujarCarrilesEnFranjaHorizontal(ctx, viaX, aPantalla, colorLineaCarril);
    }
    ctx.restore();

    // 2. Limpiar interior del óvalo y dibujar isleta central
    if (franjaAnillo && viasHorizontales.length >= 2) {
      this.limpiarInteriorOvalo(
        ctx,
        franjaAnillo,
        viasHorizontales,
        aPantalla,
        transformacion.escalaPxPorMetro,
        colorFondo
      );
      this.dibujarIsletaCentralPlano(
        ctx,
        franjaAnillo,
        geom,
        aPantalla,
        transformacion.escalaPxPorMetro,
        colorFondo,
        colorLineaBorde
      );
    }

    // 3. Vías verticales centrales (arriba <-> abajo) y ramales laterales
    for (const viaY of viasVerticales) {
      this.dibujarPoligonoRelleno(ctx, viaY, aPantalla, colorAsfalto, null, 0);
      this.dibujarBordesLateralesCompletosVertical(ctx, viaY, aPantalla, colorLineaBorde);
    }
    for (const ramal of ramalesLaterales) {
      this.dibujarPoligonoRelleno(ctx, ramal, aPantalla, colorAsfalto, null, 0);
      this.dibujarBordesFranjaVerticalSinCorteOvalo(
        ctx,
        ramal,
        medidasOvalo,
        aPantalla,
        colorLineaBorde
      );
    }

    ctx.save();
    ctx.setLineDash([8, 7]);
    for (const viaY of [...viasVerticales, ...ramalesLaterales]) {
      this.dibujarCarrilesEnFranjaVertical(ctx, viaY, aPantalla, colorLineaCarril);
    }
    ctx.restore();

    this.dibujarArbolesViasCentrales(
      ctx,
      viasVerticales,
      aPantalla,
      transformacion.escalaPxPorMetro,
      colorVerdePlano,
      colorVerdeOscuro
    );

    this.dibujarCebrasYZonasRojas(
      ctx,
      ramalesLaterales,
      viasHorizontales,
      medidasOvalo,
      aPantalla,
      transformacion.escalaPxPorMetro,
      colorRojoCanalizacion,
      colorBordeRojo
    );

    this.dibujarFlechasIngresoOvalo(
      ctx,
      ramalesLaterales,
      viasHorizontales,
      medidasOvalo,
      aPantalla,
      transformacion.escalaPxPorMetro
    );

    const actores = this.vehiculosEnEscena();
    const catalogo = this.catalogoVehiculos();
    const rutasVerticalesArribaAbajo = new Set(['sur-a-norte', 'norte-a-sur']);
    const rutasPasoInferior = new Set([
      'sur-a-norte',
      'norte-a-sur',
      'oeste-a-este',
      'este-a-oeste'
    ]);

    // 4. Vehículos en vías verticales (arriba <-> abajo): pasan por debajo del puente peatonal
    for (const actor of actores) {
      if (!rutasVerticalesArribaAbajo.has(actor.ruta)) continue;
      if (
        medidasOvalo &&
        this.estaPuntoEnTableroOvalo(actor.postura.posicionEjeTrasero, medidasOvalo)
      ) {
        continue;
      }
      const spec =
        catalogo.find((v) => v.id === actor.idVehiculo) ?? this.vehiculo();
      this.dibujarVehiculoIndividual(
        ctx,
        spec,
        actor.postura,
        aPantalla,
        transformacion.escalaPxPorMetro
      );
    }

    // Puente peatonal sólido de plano técnico para vías verticales (arriba <-> abajo)
    this.dibujarPuentePeatonalViasVerticales(
      ctx,
      viasVerticales,
      aPantalla,
      transformacion.escalaPxPorMetro
    );

    // 4b. Vehículos en vías horizontales de paso inferior
    for (const actor of actores) {
      if (!rutasPasoInferior.has(actor.ruta) || rutasVerticalesArribaAbajo.has(actor.ruta)) {
        continue;
      }
      if (
        medidasOvalo &&
        this.estaPuntoEnTableroOvalo(actor.postura.posicionEjeTrasero, medidasOvalo)
      ) {
        continue;
      }
      const spec =
        catalogo.find((v) => v.id === actor.idVehiculo) ?? this.vehiculo();
      this.dibujarVehiculoIndividual(
        ctx,
        spec,
        actor.postura,
        aPantalla,
        transformacion.escalaPxPorMetro
      );
    }

    // 5. Anillo del óvalo, carriles 360° y bordes continuos abiertos en las uniones
    if (franjaAnillo) {
      this.dibujarPoligonoRelleno(
        ctx,
        franjaAnillo,
        aPantalla,
        colorAsfalto,
        colorSardinel,
        1.0
      );
      this.dibujarLineasCarrilOvaloCompleto(
        ctx,
        franjaAnillo,
        geom,
        aPantalla,
        colorLineaCarril
      );
      this.dibujarBordesContinuosOvaloConUniones(
        ctx,
        franjaAnillo,
        geom,
        [...viasVerticales, ...ramalesLaterales],
        viasHorizontales,
        aPantalla,
        colorLineaBorde
      );
    }

    this.dibujarViaPeatonalPerimetralYCostados(
      ctx,
      viasVerticales,
      ramalesLaterales,
      viasHorizontales,
      medidasOvalo,
      aPantalla,
      transformacion.escalaPxPorMetro
    );

    // 6. Vehículos sobre el óvalo o ramales
    if (actores.length > 0) {
      for (const actor of actores) {
        if (rutasPasoInferior.has(actor.ruta)) continue;
        const spec =
          catalogo.find((v) => v.id === actor.idVehiculo) ?? this.vehiculo();
        this.dibujarVehiculoIndividual(
          ctx,
          spec,
          actor.postura,
          aPantalla,
          transformacion.escalaPxPorMetro
        );
      }
    } else {
      this.dibujarVehiculoIndividual(
        ctx,
        this.vehiculo(),
        this.postura(),
        aPantalla,
        transformacion.escalaPxPorMetro
      );
    }

    // 7. Semáforos
    for (const sem of this.semaforos()) {
      this.dibujarSemaforo(ctx, sem, aPantalla);
    }
  }

  /**
   * Puente peatonal sólido estilo plano técnico para las vías verticales (arriba <-> abajo),
   * abarcando de canto a canto y evitando efecto vidrio.
   */
  private dibujarPuentePeatonalViasVerticales(
    ctx: CanvasRenderingContext2D,
    viasVerticales: Punto2D[][],
    aPantalla: (pt: Punto2D) => Punto2D,
    escalaPxPorMetro: number
  ): void {
    if (viasVerticales.length === 0) return;

    const xs = viasVerticales.flatMap((via) => via.map((p) => p.x));
    if (xs.length === 0) return;

    const xIzqCanto = Math.min(...xs);
    const xDerCanto = Math.max(...xs);
    const medioAnchoPuenteM = 3.2;

    const pTopLeft = aPantalla({ x: xIzqCanto, y: medioAnchoPuenteM });
    const pBotRight = aPantalla({ x: xDerCanto, y: -medioAnchoPuenteM });

    const xPx = pTopLeft.x;
    const yPx = pTopLeft.y;
    const anchoPx = Math.max(16, pBotRight.x - pTopLeft.x);
    const altoPx = Math.max(10, pBotRight.y - pTopLeft.y);

    ctx.save();

    // Sombra inferior proyectada sobre la calzada
    ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
    ctx.fillRect(xPx, yPx + altoPx * 0.72, anchoPx, altoPx * 0.42);

    // Estructura sólida opaca de tablero (sin transparencia tipo vidrio)
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = Math.max(1.4, 0.14 * escalaPxPorMetro);
    ctx.beginPath();
    ctx.roundRect(xPx, yPx, anchoPx, altoPx, 2);
    ctx.fill();
    ctx.stroke();

    // Barandas laterales sólidas superior e inferior
    const grosorBaranda = Math.max(2.6, altoPx * 0.2);
    ctx.fillStyle = '#475569';
    ctx.fillRect(xPx + 1, yPx + 1, anchoPx - 2, grosorBaranda);
    ctx.fillRect(xPx + 1, yPx + altoPx - grosorBaranda - 1, anchoPx - 2, grosorBaranda);

    // Caminería peatonal central mate con juntas limpias
    const yCamineria = yPx + grosorBaranda + 1.5;
    const altoCamineria = Math.max(2, altoPx - grosorBaranda * 2 - 3);
    ctx.fillStyle = '#334155';
    ctx.fillRect(xPx + 1, yCamineria, anchoPx - 2, altoCamineria);

    ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
    ctx.lineWidth = Math.max(1, 0.08 * escalaPxPorMetro);
    const pasoJunta = Math.max(7, 0.9 * escalaPxPorMetro);
    for (let jx = xPx + pasoJunta; jx < xPx + anchoPx - 3; jx += pasoJunta) {
      ctx.beginPath();
      ctx.moveTo(jx, yCamineria);
      ctx.lineTo(jx, yCamineria + altoCamineria);
      ctx.stroke();
    }

    // Estribos / apoyos sólidos en ambos cantos externos
    const anchoEstribo = Math.max(6, 1.05 * escalaPxPorMetro);
    ctx.fillStyle = '#64748b';
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.3;

    ctx.fillRect(xPx - anchoEstribo * 0.5, yPx - 2, anchoEstribo, altoPx + 4);
    ctx.strokeRect(xPx - anchoEstribo * 0.5, yPx - 2, anchoEstribo, altoPx + 4);

    ctx.fillRect(xPx + anchoPx - anchoEstribo * 0.5, yPx - 2, anchoEstribo, altoPx + 4);
    ctx.strokeRect(xPx + anchoPx - anchoEstribo * 0.5, yPx - 2, anchoEstribo, altoPx + 4);

    ctx.restore();
  }

  private dibujarFlechasIngresoOvalo(
    ctx: CanvasRenderingContext2D,
    ramalesVerticales: Punto2D[][],
    franjasHorizontales: Punto2D[][],
    medidas: { rxInt: number; ryInt: number; rxExt: number; ryExt: number } | null,
    aPantalla: (pt: Punto2D) => Punto2D,
    escalaPxPorMetro: number
  ): void {
    if (!medidas) return;

    const tamanoFlechaPx = Math.max(9, Math.min(20, 1.55 * escalaPxPorMetro));

    for (const ramal of ramalesVerticales) {
      if (ramal.length < 4) continue;
      const xs = ramal.map((p) => p.x);
      const ys = ramal.map((p) => p.y);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      const centroX = (minX + maxX) * 0.5;

      const ancho = maxX - minX;
      const xCarril1 = minX + ancho * 0.25;
      const xCarril2 = minX + ancho * 0.75;

      if (centroX < 0 && maxY > medidas.ryExt + 3.5) {
        const yFlecha = Math.min(maxY - 2.8, medidas.ryExt + 4.4);
        this.dibujarFlechaCarril(
          ctx,
          aPantalla({ x: xCarril1, y: yFlecha }),
          -Math.PI / 2,
          'recto',
          tamanoFlechaPx
        );
        this.dibujarFlechaCarril(
          ctx,
          aPantalla({ x: xCarril2, y: yFlecha }),
          -Math.PI / 2,
          'recto-derecha',
          tamanoFlechaPx
        );
      }

      if (centroX > 0 && minY < -medidas.ryExt - 3.5) {
        const yFlecha = Math.max(minY + 2.8, -medidas.ryExt - 4.4);
        this.dibujarFlechaCarril(
          ctx,
          aPantalla({ x: xCarril2, y: yFlecha }),
          Math.PI / 2,
          'recto',
          tamanoFlechaPx
        );
        this.dibujarFlechaCarril(
          ctx,
          aPantalla({ x: xCarril1, y: yFlecha }),
          Math.PI / 2,
          'recto-derecha',
          tamanoFlechaPx
        );
      }
    }

    for (const viaX of franjasHorizontales) {
      if (viaX.length < 4) continue;
      const xs = viaX.map((p) => p.x);
      const ys = viaX.map((p) => p.y);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      const centroY = (minY + maxY) * 0.5;

      const alto = maxY - minY;
      const yCarril1 = minY + alto * 0.25;
      const yCarril2 = minY + alto * 0.75;

      if (centroY < 0 && minX < -medidas.rxExt - 3.5) {
        const xFlecha = Math.max(minX + 2.8, -medidas.rxExt - 4.4);
        this.dibujarFlechaCarril(
          ctx,
          aPantalla({ x: xFlecha, y: yCarril2 }),
          0,
          'recto',
          tamanoFlechaPx
        );
        this.dibujarFlechaCarril(
          ctx,
          aPantalla({ x: xFlecha, y: yCarril1 }),
          0,
          'recto-derecha',
          tamanoFlechaPx
        );
      }

      if (centroY > 0 && maxX > medidas.rxExt + 3.5) {
        const xFlecha = Math.min(maxX - 2.8, medidas.rxExt + 4.4);
        this.dibujarFlechaCarril(
          ctx,
          aPantalla({ x: xFlecha, y: yCarril1 }),
          Math.PI,
          'recto',
          tamanoFlechaPx
        );
        this.dibujarFlechaCarril(
          ctx,
          aPantalla({ x: xFlecha, y: yCarril2 }),
          Math.PI,
          'recto-derecha',
          tamanoFlechaPx
        );
      }
    }
  }

  private dibujarFlechaCarril(
    ctx: CanvasRenderingContext2D,
    centroPx: Punto2D,
    anguloMundoRad: number,
    tipo: 'recto' | 'recto-derecha',
    tamanoPx: number
  ): void {
    ctx.save();
    ctx.translate(centroPx.x, centroPx.y);
    const anguloCanvas = Math.atan2(-Math.sin(anguloMundoRad), Math.cos(anguloMundoRad));
    ctx.rotate(anguloCanvas);

    const largo = tamanoPx;
    const cabezaLargo = tamanoPx * 0.34;
    const cabezaAncho = tamanoPx * 0.28;
    const grosorAstil = Math.max(1.6, tamanoPx * 0.14);
    const colorBlanco = 'rgba(248, 250, 252, 0.94)';

    ctx.strokeStyle = colorBlanco;
    ctx.fillStyle = colorBlanco;
    ctx.lineWidth = grosorAstil;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.beginPath();
    ctx.moveTo(-largo * 0.5, 0);
    ctx.lineTo(largo * 0.52 - cabezaLargo * 0.65, 0);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(largo * 0.52, 0);
    ctx.lineTo(largo * 0.52 - cabezaLargo, -cabezaAncho);
    ctx.lineTo(largo * 0.52 - cabezaLargo, cabezaAncho);
    ctx.closePath();
    ctx.fill();

    if (tipo === 'recto-derecha') {
      const xBase = -largo * 0.05;
      const yCurvaCanvas = largo * 0.42;
      const xPunta = xBase + largo * 0.38;

      ctx.beginPath();
      ctx.moveTo(xBase, 0);
      ctx.quadraticCurveTo(xBase + largo * 0.06, yCurvaCanvas, xPunta - cabezaLargo * 0.5, yCurvaCanvas);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(xPunta + cabezaLargo * 0.2, yCurvaCanvas);
      ctx.lineTo(xPunta - cabezaLargo * 0.65, yCurvaCanvas - cabezaAncho * 0.85);
      ctx.lineTo(xPunta - cabezaLargo * 0.65, yCurvaCanvas + cabezaAncho * 0.85);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }

  private dibujarCuadriculaPlano(
    ctx: CanvasRenderingContext2D,
    anchoCanvas: number,
    altoCanvas: number
  ): void {
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
    ctx.lineWidth = 1;
    const paso = 32;
    for (let x = paso; x < anchoCanvas; x += paso) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, altoCanvas);
      ctx.stroke();
    }
    for (let y = paso; y < altoCanvas; y += paso) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(anchoCanvas, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  private dibujarIsletaCentralPlano(
    ctx: CanvasRenderingContext2D,
    franjaAnillo: Punto2D[],
    geom: ResultadoGeometriaCurva,
    aPantalla: (pt: Punto2D) => Punto2D,
    escalaPxPorMetro: number,
    colorRelleno: string,
    colorBorde: string
  ): void {
    const medidas = this.obtenerMedidasAnilloOvalo(franjaAnillo, geom);
    if (!medidas) return;

    const centroPx = aPantalla({ x: 0, y: 0 });
    const rxIntPx = Math.max(8, medidas.rxInt * escalaPxPorMetro);
    const ryIntPx = Math.max(6, medidas.ryInt * escalaPxPorMetro);

    ctx.save();
    ctx.beginPath();
    ctx.ellipse(centroPx.x, centroPx.y, rxIntPx, ryIntPx, 0, 0, Math.PI * 2);
    ctx.fillStyle = colorRelleno;
    ctx.fill();
    ctx.strokeStyle = colorBorde;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  }

  private dibujarArbolesViasCentrales(
    ctx: CanvasRenderingContext2D,
    viasVerticales: Punto2D[][],
    aPantalla: (pt: Punto2D) => Punto2D,
    escalaPxPorMetro: number,
    colorFollajeClaro: string,
    colorFollajeOscuro: string
  ): void {
    if (viasVerticales.length === 0) return;

    ctx.save();

    const todasLasX = viasVerticales.flatMap((via) => via.map((p) => p.x));
    const todasLasY = viasVerticales.flatMap((via) => via.map((p) => p.y));
    if (todasLasX.length === 0 || todasLasY.length === 0) {
      ctx.restore();
      return;
    }

    const xIzqBerma =
      viasVerticales.length >= 2
        ? Math.max(...viasVerticales[0].map((p) => p.x))
        : Math.min(...todasLasX);
    const xDerBerma =
      viasVerticales.length >= 2
        ? Math.min(...viasVerticales[1].map((p) => p.x))
        : Math.max(...todasLasX);

    const centroEntreViasX = (xIzqBerma + xDerBerma) * 0.5;
    const minY = Math.min(...todasLasY);
    const maxY = Math.max(...todasLasY);
    const limitePuenteY = 3.6;

    // 1. Área verde bien diferenciada con matices entrelazados y puntos verdes
    this.dibujarTexturaVerdeBermaCentral(
      ctx,
      xIzqBerma,
      xDerBerma,
      minY,
      maxY,
      limitePuenteY,
      aPantalla,
      escalaPxPorMetro
    );

    // 2. Árboles detallados a lo largo de la berma
    const radioCopa = Math.max(4.6, 0.56 * escalaPxPorMetro);

    let idx = 0;
    for (let y = minY + 3.5; y <= maxY - 3.5; y += 7.0) {
      if (Math.abs(y) <= limitePuenteY) {
        idx++;
        continue;
      }
      const pt = aPantalla({ x: centroEntreViasX, y });
      this.dibujarArbolCenital(
        ctx,
        pt.x,
        pt.y,
        radioCopa,
        idx,
        colorFollajeClaro,
        colorFollajeOscuro
      );
      idx++;
    }

    ctx.restore();
  }

  /**
   * Área verde de la berma central con tono de césped distinguible del asfalto,
   * matices entrelazados y puntos/motas verdes para mayor realismo.
   */
  private dibujarTexturaVerdeBermaCentral(
    ctx: CanvasRenderingContext2D,
    xIzqBerma: number,
    xDerBerma: number,
    minY: number,
    maxY: number,
    limitePuenteY: number,
    aPantalla: (pt: Punto2D) => Punto2D,
    escalaPxPorMetro: number
  ): void {
    const anchoBerma = xDerBerma - xIzqBerma;
    if (anchoBerma <= 0.4) return;

    const tramosY: [number, number][] = [
      [minY + 0.2, -limitePuenteY],
      [limitePuenteY, maxY - 0.2]
    ];

    const grosorBordeBerma = Math.max(1.0, 0.09 * escalaPxPorMetro);

    for (const [yDesde, yHasta] of tramosY) {
      if (yHasta - yDesde <= 0.4) continue;

      const pTopLeft = aPantalla({ x: xIzqBerma, y: yHasta });
      const pBotRight = aPantalla({ x: xDerBerma, y: yDesde });
      const xPx = pTopLeft.x;
      const yPx = pTopLeft.y;
      const anchoPx = Math.max(4, pBotRight.x - pTopLeft.x);
      const altoPx = Math.max(4, pBotRight.y - pTopLeft.y);

      ctx.save();
      ctx.beginPath();
      ctx.rect(xPx, yPx, anchoPx, altoPx);
      ctx.clip();

      // Base sólida de área verde (más clara que el asfalto #0e141e)
      ctx.fillStyle = '#1b4332';
      ctx.fillRect(xPx, yPx, anchoPx, altoPx);

      // Franja central de pasto más suave/realista
      const padInterior = Math.max(1.5, anchoPx * 0.12);
      ctx.fillStyle = '#24553d';
      ctx.fillRect(
        xPx + padInterior,
        yPx,
        Math.max(2, anchoPx - padInterior * 2),
        altoPx
      );

      // Capas entrelazadas suaves (pasto entrecruzado y variación de tono)
      const pasoEntrelazado = Math.max(10, 1.3 * escalaPxPorMetro);
      ctx.lineWidth = Math.max(3, 0.45 * escalaPxPorMetro);
      ctx.lineCap = 'round';

      for (let sy = yPx - anchoPx; sy < yPx + altoPx + anchoPx; sy += pasoEntrelazado) {
        ctx.strokeStyle = 'rgba(64, 145, 108, 0.22)';
        ctx.beginPath();
        ctx.moveTo(xPx, sy);
        ctx.lineTo(xPx + anchoPx, sy + anchoPx * 0.65);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(15, 42, 29, 0.34)';
        ctx.beginPath();
        ctx.moveTo(xPx + anchoPx, sy);
        ctx.lineTo(xPx, sy + anchoPx * 0.65);
        ctx.stroke();
      }

      // Borde sutil de contención de la franja verde
      ctx.strokeStyle = 'rgba(116, 198, 157, 0.45)';
      ctx.lineWidth = grosorBordeBerma;
      ctx.beginPath();
      ctx.moveTo(xPx + padInterior, yPx);
      ctx.lineTo(xPx + padInterior, yPx + altoPx);
      ctx.moveTo(xPx + anchoPx - padInterior, yPx);
      ctx.lineTo(xPx + anchoPx - padInterior, yPx + altoPx);
      ctx.stroke();

      ctx.restore();
    }

    // Puntos y motas verdes entrelazadas sobre el área verde
    const margenX = anchoBerma * 0.14;
    const xMin = xIzqBerma + margenX;
    const xMax = xDerBerma - margenX;
    const pasoY = 0.78;
    const pasoX = Math.max(0.42, (xMax - xMin) / 4);

    const tonosPuntos = [
      'rgba(82, 183, 136, 0.58)',
      'rgba(116, 198, 157, 0.48)',
      'rgba(45, 106, 79, 0.68)',
      'rgba(132, 169, 140, 0.45)'
    ];

    const radioPuntoBase = Math.max(1.2, 0.12 * escalaPxPorMetro);

    let fila = 0;
    for (let y = minY + 0.6; y <= maxY - 0.6; y += pasoY) {
      fila++;
      if (Math.abs(y) <= limitePuenteY) continue;

      let col = 0;
      for (let x = xMin; x <= xMax + 0.01; x += pasoX) {
        col++;
        const hash = Math.sin(fila * 12.9898 + col * 78.233) * 43758.5453;
        const frac = hash - Math.floor(hash);
        const offsetX = (frac - 0.5) * pasoX * 0.65;
        const hashY = Math.sin(fila * 39.3467 + col * 11.135) * 24634.6345;
        const fracY = hashY - Math.floor(hashY);
        const offsetY = (fracY - 0.5) * pasoY * 0.65;

        const pt = aPantalla({ x: x + offsetX, y: y + offsetY });
        const colorPunto = tonosPuntos[(fila + col * 2) % tonosPuntos.length];
        const radioPunto = radioPuntoBase * (0.72 + frac * 0.75);

        ctx.beginPath();
        ctx.arc(pt.x, pt.y, radioPunto, 0, Math.PI * 2);
        ctx.fillStyle = colorPunto;
        ctx.fill();
      }
    }
  }

  /**
   * Árbol cenital más orgánico y frondoso: sombra desplazada, grupos de hojas
   * asimétricos en varios tonos, ramas interiores visibles y brotes superiores.
   */
  private dibujarArbolCenital(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radio: number,
    variante: number,
    colorClaro: string,
    colorOscuro: string
  ): void {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((variante * 1.15) % (Math.PI * 2));

    // Sombra suave asimétrica sobre la berma
    ctx.beginPath();
    ctx.ellipse(radio * 0.22, radio * 0.26, radio * 1.04, radio * 0.92, 0.3, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.58)';
    ctx.fill();

    // Ramas interiores visibles antes de las capas densas de hojas
    ctx.strokeStyle = '#3f2e21';
    ctx.lineWidth = Math.max(1.0, radio * 0.14);
    ctx.lineCap = 'round';
    const angulosRamas = [-2.2, -0.8, 0.6, 1.9, 2.9];
    for (const angR of angulosRamas) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(angR) * radio * 0.68, Math.sin(angR) * radio * 0.68);
      ctx.stroke();
    }

    // Grupos de hojas / racimos alrededor de la copa
    const racimos = [
      { dx: -0.45, dy: -0.35, rx: 0.44, ry: 0.34, rot: -0.4, fill: '#15803d' },
      { dx: 0.46, dy: -0.3, rx: 0.42, ry: 0.32, rot: 0.5, fill: '#166534' },
      { dx: 0.42, dy: 0.38, rx: 0.45, ry: 0.33, rot: -0.3, fill: '#15803d' },
      { dx: -0.44, dy: 0.35, rx: 0.4, ry: 0.31, rot: 0.4, fill: '#16a34a' },
      { dx: 0.02, dy: -0.52, rx: 0.38, ry: 0.28, rot: 0.1, fill: '#16a34a' },
      { dx: -0.05, dy: 0.48, rx: 0.36, ry: 0.27, rot: -0.2, fill: '#15803d' }
    ];

    for (const r of racimos) {
      ctx.beginPath();
      ctx.ellipse(
        r.dx * radio,
        r.dy * radio,
        r.rx * radio,
        r.ry * radio,
        r.rot,
        0,
        Math.PI * 2
      );
      ctx.fillStyle = r.fill;
      ctx.fill();
      ctx.strokeStyle = colorOscuro;
      ctx.lineWidth = 0.85;
      ctx.stroke();
    }

    // Follaje central frondoso con gradiente tonal
    ctx.beginPath();
    ctx.ellipse(-radio * 0.08, -radio * 0.06, radio * 0.66, radio * 0.56, 0.25, 0, Math.PI * 2);
    ctx.fillStyle = colorClaro;
    ctx.fill();
    ctx.strokeStyle = colorOscuro;
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // Hojas / brotes destacados en la parte superior
    const brotes = [
      { x: -0.22, y: -0.18, r: 0.22, color: '#86efac' },
      { x: 0.18, y: -0.12, r: 0.19, color: '#4ade80' },
      { x: 0.04, y: 0.16, r: 0.17, color: '#86efac' }
    ];
    for (const b of brotes) {
      ctx.beginPath();
      ctx.arc(b.x * radio, b.y * radio, b.r * radio, 0, Math.PI * 2);
      ctx.fillStyle = b.color;
      ctx.fill();
    }

    ctx.restore();
  }

  private dibujarCebrasYZonasRojas(
    ctx: CanvasRenderingContext2D,
    franjasEntradaSalidaVerticales: Punto2D[][],
    franjasHorizontales: Punto2D[][],
    medidas: { rxInt: number; ryInt: number; rxExt: number; ryExt: number } | null,
    aPantalla: (pt: Punto2D) => Punto2D,
    escalaPxPorMetro: number,
    colorRojoRelleno: string,
    colorRojoBorde: string
  ): void {
    if (!medidas) return;

    ctx.save();

    const grosorBandaPx = Math.max(2, 0.34 * escalaPxPorMetro);
    const pasoBanda = 0.92;

    for (const franja of franjasEntradaSalidaVerticales) {
      if (franja.length < 4) continue;
      const xs = franja.map((p) => p.x);
      const minX = Math.min(...xs) + 0.35;
      const maxX = Math.max(...xs) - 0.35;

      for (const signoY of [1, -1]) {
        for (let x = minX; x <= maxX; x += pasoBanda) {
          const normX = Math.max(-0.98, Math.min(0.98, x / medidas.rxExt));
          const yElipse =
            signoY * medidas.ryExt * Math.sqrt(Math.max(0, 1 - normX * normX));
          const yCentroBanda = yElipse + signoY * 0.85;

          const pTop = aPantalla({ x, y: yCentroBanda + 0.52 });
          const pBot = aPantalla({ x, y: yCentroBanda - 0.52 });
          const altoPx = Math.max(4, Math.abs(pBot.y - pTop.y));

          ctx.fillStyle = 'rgba(248, 250, 252, 0.88)';
          ctx.fillRect(pTop.x - grosorBandaPx / 2, pTop.y, grosorBandaPx, altoPx);
        }
      }
    }

    for (const franja of franjasHorizontales) {
      if (franja.length < 4) continue;
      const xs = franja.map((p) => p.x);
      const ys = franja.map((p) => p.y);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys) + 0.35;
      const maxY = Math.max(...ys) - 0.35;
      const yBordeSup = Math.max(...ys);
      const yBordeInf = Math.min(...ys);

      for (const signoX of [1, -1]) {
        for (let y = minY; y <= maxY; y += pasoBanda) {
          const normY = Math.max(-0.98, Math.min(0.98, y / medidas.ryExt));
          const xElipse =
            signoX * medidas.rxExt * Math.sqrt(Math.max(0, 1 - normY * normY));
          const xCentroBanda = xElipse + signoX * 0.85;

          const pLeft = aPantalla({ x: xCentroBanda - 0.52, y });
          const pRight = aPantalla({ x: xCentroBanda + 0.52, y });
          const anchoPx = Math.max(4, Math.abs(pRight.x - pLeft.x));

          ctx.fillStyle = 'rgba(248, 250, 252, 0.88)';
          ctx.fillRect(pLeft.x, pLeft.y - grosorBandaPx / 2, anchoPx, grosorBandaPx);
        }

        const xRef =
          signoX > 0
            ? Math.min(maxX - 1.5, medidas.rxExt + 2.4)
            : Math.max(minX + 1.5, -medidas.rxExt - 2.4);

        for (const yBorde of [yBordeSup, yBordeInf]) {
          const p1 = aPantalla({ x: xRef - 1.1, y: yBorde });
          const p2 = aPantalla({ x: xRef + 1.1, y: yBorde });
          const anchoRojoPx = Math.max(6, Math.abs(p2.x - p1.x));
          const altoRojoPx = Math.max(3, 0.45 * escalaPxPorMetro);

          ctx.fillStyle = colorRojoRelleno;
          ctx.strokeStyle = colorRojoBorde;
          ctx.lineWidth = 1;
          ctx.fillRect(p1.x, p1.y - altoRojoPx * 0.5, anchoRojoPx, altoRojoPx);
          ctx.strokeRect(p1.x, p1.y - altoRojoPx * 0.5, anchoRojoPx, altoRojoPx);
        }
      }
    }

    ctx.restore();
  }

  private dibujarBordesLateralesCompletosVertical(
    ctx: CanvasRenderingContext2D,
    franja: Punto2D[],
    aPantalla: (pt: Punto2D) => Punto2D,
    colorBorde: string
  ): void {
    if (franja.length < 4) return;
    const xs = franja.map((p) => p.x);
    const ys = franja.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);

    for (const xBorde of [minX, maxX]) {
      this.dibujarPolilinea(
        ctx,
        [
          { x: xBorde, y: minY },
          { x: xBorde, y: maxY }
        ],
        aPantalla,
        colorBorde,
        1.2
      );
    }
  }

  private dibujarBordesFranjaVerticalSinCorteOvalo(
    ctx: CanvasRenderingContext2D,
    franja: Punto2D[],
    medidas: { rxInt: number; ryInt: number; rxExt: number; ryExt: number } | null,
    aPantalla: (pt: Punto2D) => Punto2D,
    colorBorde: string
  ): void {
    if (franja.length < 4) return;
    const xs = franja.map((p) => p.x);
    const ys = franja.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);

    for (const xBorde of [minX, maxX]) {
      if (!medidas) {
        this.dibujarPolilinea(
          ctx,
          [
            { x: xBorde, y: minY },
            { x: xBorde, y: maxY }
          ],
          aPantalla,
          colorBorde,
          1.2
        );
        continue;
      }

      const normX = Math.min(0.98, xBorde / medidas.rxExt);
      const yInterseccion = medidas.ryExt * Math.sqrt(Math.max(0, 1 - normX * normX));

      if (minY < -yInterseccion) {
        this.dibujarPolilinea(
          ctx,
          [
            { x: xBorde, y: minY },
            { x: xBorde, y: -yInterseccion }
          ],
          aPantalla,
          colorBorde,
          1.2
        );
      }
      if (maxY > yInterseccion) {
        this.dibujarPolilinea(
          ctx,
          [
            { x: xBorde, y: yInterseccion },
            { x: xBorde, y: maxY }
          ],
          aPantalla,
          colorBorde,
          1.2
        );
      }
    }
  }

  private dibujarBordesFranjaHorizontalSinCorteOvalo(
    ctx: CanvasRenderingContext2D,
    franja: Punto2D[],
    medidas: { rxInt: number; ryInt: number; rxExt: number; ryExt: number } | null,
    aPantalla: (pt: Punto2D) => Punto2D,
    colorBorde: string
  ): void {
    if (franja.length < 4) return;
    const xs = franja.map((p) => p.x);
    const ys = franja.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);

    for (const yBorde of [minY, maxY]) {
      if (!medidas) {
        this.dibujarPolilinea(
          ctx,
          [
            { x: minX, y: yBorde },
            { x: maxX, y: yBorde }
          ],
          aPantalla,
          colorBorde,
          1.2
        );
        continue;
      }

      const normY = Math.min(0.98, yBorde / medidas.ryExt);
      const xInterseccion = medidas.rxExt * Math.sqrt(Math.max(0, 1 - normY * normY));

      if (minX < -xInterseccion) {
        this.dibujarPolilinea(
          ctx,
          [
            { x: minX, y: yBorde },
            { x: -xInterseccion, y: yBorde }
          ],
          aPantalla,
          colorBorde,
          1.2
        );
      }
      if (maxX > xInterseccion) {
        this.dibujarPolilinea(
          ctx,
          [
            { x: xInterseccion, y: yBorde },
            { x: maxX, y: yBorde }
          ],
          aPantalla,
          colorBorde,
          1.2
        );
      }
    }
  }

  private dibujarBordesContinuosOvaloConUniones(
    ctx: CanvasRenderingContext2D,
    franjaAnillo: Punto2D[],
    geom: ResultadoGeometriaCurva,
    franjasVerticales: Punto2D[][],
    franjasHorizontales: Punto2D[][],
    aPantalla: (pt: Punto2D) => Punto2D,
    colorBorde: string
  ): void {
    const medidas = this.obtenerMedidasAnilloOvalo(franjaAnillo, geom);
    if (!medidas) return;

    const huecos: { inicio: number; fin: number }[] = [];

    for (const fV of franjasVerticales) {
      if (fV.length < 4) continue;
      const xs = fV.map((p) => p.x);
      const x1 = Math.max(-medidas.rxExt * 0.95, Math.min(medidas.rxExt * 0.95, Math.min(...xs)));
      const x2 = Math.max(-medidas.rxExt * 0.95, Math.min(medidas.rxExt * 0.95, Math.max(...xs)));

      const ySup1 = medidas.ryExt * Math.sqrt(Math.max(0, 1 - (x1 / medidas.rxExt) ** 2));
      const ySup2 = medidas.ryExt * Math.sqrt(Math.max(0, 1 - (x2 / medidas.rxExt) ** 2));
      const aSup1 = Math.atan2(ySup1, x1);
      const aSup2 = Math.atan2(ySup2, x2);
      huecos.push({ inicio: Math.min(aSup1, aSup2), fin: Math.max(aSup1, aSup2) });

      const yInf1 = -ySup1;
      const yInf2 = -ySup2;
      const aInf1 = Math.atan2(yInf1, x1);
      const aInf2 = Math.atan2(yInf2, x2);
      huecos.push({ inicio: Math.min(aInf1, aInf2), fin: Math.max(aInf1, aInf2) });
    }

    for (const fH of franjasHorizontales) {
      if (fH.length < 4) continue;
      const ys = fH.map((p) => p.y);
      const y1 = Math.max(-medidas.ryExt * 0.95, Math.min(medidas.ryExt * 0.95, Math.min(...ys)));
      const y2 = Math.max(-medidas.ryExt * 0.95, Math.min(medidas.ryExt * 0.95, Math.max(...ys)));

      const xDer1 = medidas.rxExt * Math.sqrt(Math.max(0, 1 - (y1 / medidas.ryExt) ** 2));
      const xDer2 = medidas.rxExt * Math.sqrt(Math.max(0, 1 - (y2 / medidas.ryExt) ** 2));
      const aDer1 = Math.atan2(y1, xDer1);
      const aDer2 = Math.atan2(y2, xDer2);
      huecos.push({ inicio: Math.min(aDer1, aDer2), fin: Math.max(aDer1, aDer2) });

      const xIzq1 = -xDer1;
      const xIzq2 = -xDer2;
      const aIzq1 = Math.atan2(y1, xIzq1);
      const aIzq2 = Math.atan2(y2, xIzq2);
      huecos.push({ inicio: Math.min(aIzq1, aIzq2), fin: Math.max(aIzq1, aIzq2) });
    }

    const estaEnHueco = (ang: number): boolean => {
      return huecos.some((h) => ang >= h.inicio && ang <= h.fin);
    };

    const pasos = 240;
    let segmentoExt: Punto2D[] = [];
    const intr: Punto2D[] = [];

    for (let i = 0; i <= pasos; i++) {
      const rawAng = (i / pasos) * Math.PI * 2;
      const angSigned = rawAng > Math.PI ? rawAng - Math.PI * 2 : rawAng;
      const ptExt = {
        x: medidas.rxExt * Math.cos(rawAng),
        y: medidas.ryExt * Math.sin(rawAng)
      };
      intr.push({
        x: medidas.rxInt * Math.cos(rawAng),
        y: medidas.ryInt * Math.sin(rawAng)
      });

      if (!estaEnHueco(angSigned)) {
        segmentoExt.push(ptExt);
      } else if (segmentoExt.length >= 2) {
        this.dibujarPolilinea(ctx, segmentoExt, aPantalla, colorBorde, 1.35);
        segmentoExt = [];
      } else {
        segmentoExt = [];
      }
    }

    if (segmentoExt.length >= 2) {
      this.dibujarPolilinea(ctx, segmentoExt, aPantalla, colorBorde, 1.35);
    }
    this.dibujarPolilinea(ctx, intr, aPantalla, colorBorde, 1.35);
  }

  private obtenerMedidasAnilloOvalo(
    franjaAnillo: Punto2D[] | null,
    geom: ResultadoGeometriaCurva
  ): { rxInt: number; ryInt: number; rxExt: number; ryExt: number } | null {
    if (!franjaAnillo || franjaAnillo.length < 4) return null;
    const xs = franjaAnillo.map((p) => p.x);
    const ys = franjaAnillo.map((p) => p.y);
    const rxExt = (Math.max(...xs) - Math.min(...xs)) / 2;
    const ryExt = (Math.max(...ys) - Math.min(...ys)) / 2;

    const p1 = geom.puntosCarril1[0];
    const p2 = geom.puntosCarril2[0];
    const anchoCarril =
      p1 && p2 ? Math.hypot(p2.x - p1.x, p2.y - p1.y) : 4.5;
    const anchoCalzada = Math.max(4.4, anchoCarril * 2);

    return {
      rxInt: Math.max(4, rxExt - anchoCalzada),
      ryInt: Math.max(3, ryExt - anchoCalzada),
      rxExt,
      ryExt
    };
  }

  private estaPuntoEnTableroOvalo(
    pt: Punto2D,
    medidas: { rxInt: number; ryInt: number; rxExt: number; ryExt: number }
  ): boolean {
    const normExt = (pt.x / medidas.rxExt) ** 2 + (pt.y / medidas.ryExt) ** 2;
    const normInt = (pt.x / medidas.rxInt) ** 2 + (pt.y / medidas.ryInt) ** 2;
    return normExt <= 1.02 && normInt >= 0.96;
  }

  private dibujarSemaforo(
    ctx: CanvasRenderingContext2D,
    sem: SemaforoInterseccion,
    aPantalla: (pt: Punto2D) => Punto2D
  ): void {
    const pt = aPantalla(sem.posicion);
    const colorActivo =
      sem.estado === 'verde'
        ? '#76c043'
        : sem.estado === 'amarillo'
          ? '#fdd839'
          : '#f04c4d';

    ctx.save();
    ctx.translate(pt.x, pt.y);

    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fillStyle = `${colorActivo}33`;
    ctx.fill();

    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(-7, -14, 14, 28, 4);
    ctx.fill();
    ctx.stroke();

    const luces: { y: number; color: string; activa: boolean }[] = [
      { y: -8, color: '#f04c4d', activa: sem.estado === 'rojo' },
      { y: 0, color: '#fdd839', activa: sem.estado === 'amarillo' },
      { y: 8, color: '#76c043', activa: sem.estado === 'verde' }
    ];

    for (const luz of luces) {
      ctx.beginPath();
      ctx.arc(0, luz.y, 3.1, 0, Math.PI * 2);
      ctx.fillStyle = luz.activa ? luz.color : 'rgba(148, 163, 184, 0.25)';
      ctx.fill();
    }

    ctx.restore();
  }

  private limpiarInteriorOvalo(
    ctx: CanvasRenderingContext2D,
    franjaAnillo: Punto2D[],
    viasHorizontales: Punto2D[][],
    aPantalla: (pt: Punto2D) => Punto2D,
    escalaPxPorMetro: number,
    colorFondo: string
  ): void {
    const xsAnillo = franjaAnillo.map((p) => p.x);
    const ysAnillo = franjaAnillo.map((p) => p.y);
    const rxExt = (Math.max(...xsAnillo) - Math.min(...xsAnillo)) / 2;
    const ryExt = (Math.max(...ysAnillo) - Math.min(...ysAnillo)) / 2;

    const pCarril1 = this.geometria().puntosCarril1[0];
    const pCarril2 = this.geometria().puntosCarril2[0];
    const anchoCarril =
      pCarril1 && pCarril2
        ? Math.hypot(pCarril2.x - pCarril1.x, pCarril2.y - pCarril1.y)
        : 4.5;
    const anchoCalzada = Math.max(4.4, anchoCarril * 2);

    const rxInt = Math.max(4, rxExt - anchoCalzada - 0.15);
    const ryInt = Math.max(3, ryExt - anchoCalzada - 0.15);

    const centroPx = aPantalla({ x: 0, y: 0 });
    const rxIntPx = rxInt * escalaPxPorMetro;
    const ryIntPx = ryInt * escalaPxPorMetro;

    const ysHoriz = viasHorizontales.flat().map((p) => p.y);
    const minYHoriz = Math.min(...ysHoriz) - 0.25;
    const maxYHoriz = Math.max(...ysHoriz) + 0.25;

    const rectInterior: Punto2D[] = [
      { x: -rxInt, y: minYHoriz },
      { x: rxInt, y: minYHoriz },
      { x: rxInt, y: maxYHoriz },
      { x: -rxInt, y: maxYHoriz }
    ];

    ctx.save();
    ctx.beginPath();
    ctx.ellipse(centroPx.x, centroPx.y, rxIntPx, ryIntPx, 0, 0, Math.PI * 2);
    ctx.clip();

    this.dibujarPoligonoRelleno(ctx, rectInterior, aPantalla, colorFondo, null, 0);

    ctx.restore();
  }

  private dibujarCarrilesEnFranjaVertical(
    ctx: CanvasRenderingContext2D,
    franja: Punto2D[],
    aPantalla: (pt: Punto2D) => Punto2D,
    color: string
  ): void {
    if (franja.length < 4) {
      return;
    }
    const xs = franja.map((p) => p.x);
    const ys = franja.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);

    const anchoFranja = maxX - minX;
    const xCarril1 = minX + anchoFranja * 0.25;
    const xCarril2 = minX + anchoFranja * 0.75;

    this.dibujarPolilinea(
      ctx,
      [
        { x: xCarril1, y: minY },
        { x: xCarril1, y: maxY }
      ],
      aPantalla,
      color,
      1.3
    );
    this.dibujarPolilinea(
      ctx,
      [
        { x: xCarril2, y: minY },
        { x: xCarril2, y: maxY }
      ],
      aPantalla,
      color,
      1.3
    );
  }

  private dibujarCarrilesEnFranjaHorizontal(
    ctx: CanvasRenderingContext2D,
    franja: Punto2D[],
    aPantalla: (pt: Punto2D) => Punto2D,
    color: string
  ): void {
    if (franja.length < 4) {
      return;
    }
    const xs = franja.map((p) => p.x);
    const ys = franja.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);

    const altoFranja = maxY - minY;
    const yCarril1 = minY + altoFranja * 0.25;
    const yCarril2 = minY + altoFranja * 0.75;

    this.dibujarPolilinea(
      ctx,
      [
        { x: minX, y: yCarril1 },
        { x: maxX, y: yCarril1 }
      ],
      aPantalla,
      color,
      1.3
    );
    this.dibujarPolilinea(
      ctx,
      [
        { x: minX, y: yCarril2 },
        { x: maxX, y: yCarril2 }
      ],
      aPantalla,
      color,
      1.3
    );
  }

  private calcularEscalaYOffset(
    puntos: Punto2D[],
    anchoCanvas: number,
    altoCanvas: number
  ): { escalaPxPorMetro: number; offsetX: number; offsetY: number } {
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;

    for (const p of puntos) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }

    const margen = 45;
    const anchoMundo = Math.max(10, maxX - minX + 8);
    const altoMundo = Math.max(10, maxY - minY + 8);

    const escalaX = (anchoCanvas - margen * 2) / anchoMundo;
    const escalaY = (altoCanvas - margen * 2) / altoMundo;
    const escala = Math.max(2.5, Math.min(28, Math.min(escalaX, escalaY)));

    const centroMundoX = (minX + maxX) / 2;
    const centroMundoY = (minY + maxY) / 2;

    return {
      escalaPxPorMetro: escala,
      offsetX: anchoCanvas / 2 - centroMundoX * escala,
      offsetY: altoCanvas / 2 + centroMundoY * escala
    };
  }

  private dibujarPoligonoRelleno(
    ctx: CanvasRenderingContext2D,
    puntos: Punto2D[],
    aPantalla: (pt: Punto2D) => Punto2D,
    colorRelleno: string,
    colorBorde: string | null,
    grosorBorde: number
  ): void {
    if (puntos.length < 3) {
      return;
    }
    ctx.save();
    ctx.beginPath();
    const primero = aPantalla(puntos[0]);
    ctx.moveTo(primero.x, primero.y);
    for (let i = 1; i < puntos.length; i++) {
      const pt = aPantalla(puntos[i]);
      ctx.lineTo(pt.x, pt.y);
    }
    ctx.closePath();
    ctx.fillStyle = colorRelleno;
    ctx.fill();
    if (colorBorde && grosorBorde > 0) {
      ctx.strokeStyle = colorBorde;
      ctx.lineWidth = grosorBorde;
      ctx.stroke();
    }
    ctx.restore();
  }

  private dibujarPolilinea(
    ctx: CanvasRenderingContext2D,
    puntos: Punto2D[],
    aPantalla: (pt: Punto2D) => Punto2D,
    color: string,
    grosor: number
  ): void {
    if (puntos.length < 2) {
      return;
    }
    ctx.save();
    ctx.beginPath();
    const inicio = aPantalla(puntos[0]);
    ctx.moveTo(inicio.x, inicio.y);

    for (let i = 1; i < puntos.length; i++) {
      const pt = aPantalla(puntos[i]);
      ctx.lineTo(pt.x, pt.y);
    }

    ctx.strokeStyle = color;
    ctx.lineWidth = grosor;
    ctx.stroke();
    ctx.restore();
  }

  private esVehiculoTipoMicro(veh: EspecificacionVehiculo): boolean {
    return veh.categoria === 'Bus' || veh.id === 'bus-urbano';
  }

  private debeMostrarNubeMicro(post: PosturaVehiculo): boolean {
    const ciclo = (post.progreso * 1.5) % 1;
    return ciclo < 0.78;
  }

  private readonly frasesMicro: readonly string[] = [
    '¡UPAO UPAO, SUBA SUBA!',
    '¡Apéguese amiga, al fondo hay sitio!',
    '¡Choro, choro, Agarrenlooo!',
    '¡Pasaje universitario, pase adelante!',
    '¡Óvalo, óvalo, vaya avanzando!',
    '¡Con sencillo nomás, jóvenes!',
    '¡Baja en la esquina, señor!',
    '¡Denle asiento al ing. Jhosimar!',
    '¡UNT, Larco y centro, suba rápido!'
  ];

  private obtenerIndiceFraseMicro(veh: EspecificacionVehiculo, post: PosturaVehiculo): number {
    const pasoLento = Math.floor(post.progreso * this.frasesMicro.length * 0.6);
    const offsetVehiculo = veh.id
      .split('')
      .reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    return Math.abs(pasoLento + offsetVehiculo) % this.frasesMicro.length;
  }

  private dibujarNubeMicroSiAplica(
    ctx: CanvasRenderingContext2D,
    veh: EspecificacionVehiculo,
    post: PosturaVehiculo,
    basePx: Punto2D,
    escalaPxPorMetro: number
  ): void {
    if (!this.esVehiculoTipoMicro(veh) || !this.debeMostrarNubeMicro(post)) {
      return;
    }

    const offsetArriba = Math.max(22, veh.anchoMetros * escalaPxPorMetro * 1.45);
    const cx = basePx.x;
    const cy = basePx.y - offsetArriba;

    const texto = this.frasesMicro[this.obtenerIndiceFraseMicro(veh, post)];
    ctx.save();
    ctx.font = '600 10px Inter, system-ui, sans-serif';
    const anchoTexto = ctx.measureText(texto).width;
    const padX = 9;
    const anchoPill = Math.max(122, anchoTexto + padX * 2);
    const altoPill = 20;
    const radio = altoPill * 0.5;
    const x0 = cx - anchoPill * 0.5;
    const y0 = cy - altoPill * 0.5;

    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
    ctx.lineWidth = 1.15;

    ctx.beginPath();
    ctx.roundRect(x0, y0, anchoPill, altoPill, radio);
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx - 4, y0 + altoPill - 0.5);
    ctx.lineTo(cx, y0 + altoPill + 4.5);
    ctx.lineTo(cx + 4, y0 + altoPill - 0.5);
    ctx.closePath();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(texto, cx, cy + 0.5);

    ctx.restore();
  }

  private dibujarVehiculoIndividual(
    ctx: CanvasRenderingContext2D,
    veh: EspecificacionVehiculo,
    post: PosturaVehiculo,
    aPantalla: (pt: Punto2D) => Punto2D,
    escalaPxPorMetro: number
  ): void {
    const ejeTraseroPx = aPantalla(post.posicionEjeTrasero);
    const largoPx = veh.largoMetros * escalaPxPorMetro;
    const anchoPx = veh.anchoMetros * escalaPxPorMetro;
    const distanciaEjesPx = veh.distanciaEjesMetros * escalaPxPorMetro;
    const vueloTraseroPx = veh.vueloTraseroMetros * escalaPxPorMetro;

    const anguloCanvas = -post.anguloCarroceriaRad;

    let colorCarroceria = this.obtenerColorPorCategoria(veh);
    if (post.estadoHolgura === 'ajuste') {
      colorCarroceria = '#EE8600';
    } else if (post.estadoHolgura === 'invasion') {
      colorCarroceria = '#F04C4D';
    }

    ctx.save();
    ctx.translate(ejeTraseroPx.x, ejeTraseroPx.y);
    ctx.rotate(anguloCanvas);

    const x0 = -vueloTraseroPx;
    const y0 = -anchoPx * 0.5;

    // Sombra suave bajo el vehículo
    ctx.fillStyle = 'rgba(2, 6, 23, 0.45)';
    ctx.beginPath();
    ctx.roundRect(x0 + 1.5, y0 + 2, largoPx, anchoPx, Math.min(5, anchoPx * 0.25));
    ctx.fill();

    // Ruedas traseras (fijas) y delanteras (con ángulo de giro)
    const largoRuedaPx = Math.max(5, 0.68 * escalaPxPorMetro);
    const anchoRuedaPx = Math.max(2.6, 0.28 * escalaPxPorMetro);
    const offsetRuedaY = anchoPx * 0.46;

    const dibujarRueda = (rx: number, ry: number, anguloRuedaRad: number): void => {
      ctx.save();
      ctx.translate(rx, ry);
      ctx.rotate(-anguloRuedaRad);
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.roundRect(-largoRuedaPx * 0.5, -anchoRuedaPx * 0.5, largoRuedaPx, anchoRuedaPx, 1.2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };

    // Eje trasero
    dibujarRueda(0, -offsetRuedaY, 0);
    dibujarRueda(0, offsetRuedaY, 0);

    // Eje delantero (direccional)
    dibujarRueda(distanciaEjesPx, -offsetRuedaY, post.anguloDireccionRuedasRad);
    dibujarRueda(distanciaEjesPx, offsetRuedaY, post.anguloDireccionRuedasRad);

    // Ejes extra para vehículos largos (camiones / articulados / buses)
    if (largoPx > escalaPxPorMetro * 7.5) {
      dibujarRueda(x0 + largoPx * 0.22, -offsetRuedaY, 0);
      dibujarRueda(x0 + largoPx * 0.22, offsetRuedaY, 0);
      dibujarRueda(x0 + largoPx * 0.78, -offsetRuedaY, 0);
      dibujarRueda(x0 + largoPx * 0.78, offsetRuedaY, 0);
    }

    // Silueta según tipo de vehículo (frente apunta hacia +X local)
    if (veh.categoria === 'Articulado' || veh.categoria === 'Camión Rígido') {
      this.dibujarCamionCenital(ctx, x0, y0, largoPx, anchoPx, colorCarroceria);
    } else if (this.esVehiculoTipoMicro(veh)) {
      this.dibujarBusCenital(ctx, x0, y0, largoPx, anchoPx, colorCarroceria);
    } else {
      this.dibujarAutoCenital(ctx, x0, y0, largoPx, anchoPx, colorCarroceria);
    }

    ctx.restore();

    this.dibujarNubeMicroSiAplica(ctx, veh, post, ejeTraseroPx, escalaPxPorMetro);
  }

  private dibujarAutoCenital(
    ctx: CanvasRenderingContext2D,
    x0: number,
    y0: number,
    largo: number,
    ancho: number,
    colorBase: string
  ): void {
    const radio = Math.min(7, ancho * 0.34, largo * 0.16);

    // Carrocería principal
    ctx.fillStyle = colorBase;
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(x0, y0, largo, ancho, radio);
    ctx.fill();
    ctx.stroke();

    // Líneas sutiles de capó y maletera
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0 + largo * 0.74, y0 + ancho * 0.24);
    ctx.lineTo(x0 + largo * 0.92, y0 + ancho * 0.24);
    ctx.moveTo(x0 + largo * 0.74, y0 + ancho * 0.76);
    ctx.lineTo(x0 + largo * 0.92, y0 + ancho * 0.76);
    ctx.stroke();

    // Parabrisas delantero, luneta trasera y techo
    const xParabrisas = x0 + largo * 0.56;
    const anchoParabrisas = largo * 0.16;
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.roundRect(xParabrisas, y0 + ancho * 0.16, anchoParabrisas, ancho * 0.68, 2.5);
    ctx.fill();

    const xLuneta = x0 + largo * 0.16;
    const anchoLuneta = largo * 0.13;
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(xLuneta, y0 + ancho * 0.18, anchoLuneta, ancho * 0.64, 2);
    ctx.fill();

    // Techo
    const xTecho = xLuneta + anchoLuneta + 1.5;
    const largoTecho = Math.max(4, xParabrisas - xTecho - 1.5);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.beginPath();
    ctx.roundRect(xTecho, y0 + ancho * 0.2, largoTecho, ancho * 0.6, 2.5);
    ctx.fill();

    // Faros delanteros y luces traseras
    ctx.fillStyle = '#fde047';
    ctx.fillRect(x0 + largo - 2.2, y0 + ancho * 0.14, 2.2, ancho * 0.22);
    ctx.fillRect(x0 + largo - 2.2, y0 + ancho * 0.64, 2.2, ancho * 0.22);

    ctx.fillStyle = '#f87171';
    ctx.fillRect(x0, y0 + ancho * 0.16, 1.8, ancho * 0.2);
    ctx.fillRect(x0, y0 + ancho * 0.64, 1.8, ancho * 0.2);
  }

  private dibujarBusCenital(
    ctx: CanvasRenderingContext2D,
    x0: number,
    y0: number,
    largo: number,
    ancho: number,
    colorBase: string
  ): void {
    const radio = Math.min(5, ancho * 0.22);

    // Casco del bus/micro
    ctx.fillStyle = colorBase;
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x0, y0, largo, ancho, radio);
    ctx.fill();
    ctx.stroke();

    // Techo superior con franja central
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fillRect(x0 + largo * 0.14, y0 + ancho * 0.18, largo * 0.7, ancho * 0.64);

    // Unidades de aire / escotillas en el techo
    ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.fillRect(x0 + largo * 0.26, y0 + ancho * 0.3, largo * 0.16, ancho * 0.4);
    ctx.fillRect(x0 + largo * 0.52, y0 + ancho * 0.3, largo * 0.16, ancho * 0.4);

    // Parabrisas panorámico frontal
    ctx.fillStyle = '#7dd3fc';
    ctx.fillRect(x0 + largo - largo * 0.11, y0 + ancho * 0.14, largo * 0.08, ancho * 0.72);

    // Faros frontales
    ctx.fillStyle = '#fde047';
    ctx.fillRect(x0 + largo - 2.2, y0 + ancho * 0.1, 2.2, ancho * 0.2);
    ctx.fillRect(x0 + largo - 2.2, y0 + ancho * 0.7, 2.2, ancho * 0.2);
  }

  private dibujarCamionCenital(
    ctx: CanvasRenderingContext2D,
    x0: number,
    y0: number,
    largo: number,
    ancho: number,
    colorCabina: string
  ): void {
    const largoCabina = Math.max(10, largo * 0.26);
    const separacion = Math.max(2, largo * 0.025);
    const largoRemolque = Math.max(8, largo - largoCabina - separacion);

    // Remolque / tolva / plataforma (parte trasera)
    ctx.fillStyle = '#475569';
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(x0, y0, largoRemolque, ancho, 3);
    ctx.fill();
    ctx.stroke();

    // Nervaduras / refuerzos longitudinales en el remolque
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0 + 4, y0 + ancho * 0.32);
    ctx.lineTo(x0 + largoRemolque - 4, y0 + ancho * 0.32);
    ctx.moveTo(x0 + 4, y0 + ancho * 0.68);
    ctx.lineTo(x0 + largoRemolque - 4, y0 + ancho * 0.68);
    ctx.stroke();

    // Acople / quinta rueda
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(x0 + largoRemolque, y0 + ancho * 0.24, separacion, ancho * 0.52);

    // Cabina tractora (parte delantera)
    const xCab = x0 + largoRemolque + separacion;
    ctx.fillStyle = colorCabina;
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(xCab, y0 + ancho * 0.04, largoCabina, ancho * 0.92, 4);
    ctx.fill();
    ctx.stroke();

    // Parabrisas de la cabina
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(
      xCab + largoCabina * 0.58,
      y0 + ancho * 0.16,
      largoCabina * 0.2,
      ancho * 0.68
    );

    // Faros delanteros
    ctx.fillStyle = '#fde047';
    ctx.fillRect(xCab + largoCabina - 2, y0 + ancho * 0.12, 2, ancho * 0.2);
    ctx.fillRect(xCab + largoCabina - 2, y0 + ancho * 0.68, 2, ancho * 0.2);
  }

  private obtenerColorPorCategoria(veh: EspecificacionVehiculo): string {
    switch (veh.categoria) {
      case 'Bus':
        return '#0284c7';
      case 'Camión Rígido':
        return '#4f46e5';
      case 'Articulado':
        return '#7c3aed';
      case 'Personalizado':
        return '#0d9488';
      default:
        return '#005FAE';
    }
  }

  private dibujarLineasCarrilOvaloCompleto(
    ctx: CanvasRenderingContext2D,
    franjaAnillo: Punto2D[],
    geom: ResultadoGeometriaCurva,
    aPantalla: (pt: Punto2D) => Punto2D,
    color: string
  ): void {
    const medidas = this.obtenerMedidasAnilloOvalo(franjaAnillo, geom);
    if (!medidas) {
      return;
    }

    const rxCentro = (medidas.rxExt + medidas.rxInt) * 0.5;
    const ryCentro = (medidas.ryExt + medidas.ryInt) * 0.5;
    const anchoCalzada = Math.max(4.4, medidas.rxExt - medidas.rxInt);
    const offsetCarril = anchoCalzada * 0.25;

    const pasos = 140;
    const carrilInterno: Punto2D[] = [];
    const carrilExterno: Punto2D[] = [];

    for (let i = 0; i <= pasos; i++) {
      const ang = (i / pasos) * Math.PI * 2;
      const rxIntC = Math.max(4, rxCentro - offsetCarril);
      const ryIntC = Math.max(3, ryCentro - offsetCarril);
      const rxExtC = rxCentro + offsetCarril;
      const ryExtC = ryCentro + offsetCarril;

      carrilInterno.push({ x: rxIntC * Math.cos(ang), y: ryIntC * Math.sin(ang) });
      carrilExterno.push({ x: rxExtC * Math.cos(ang), y: ryExtC * Math.sin(ang) });
    }

    ctx.save();
    ctx.setLineDash([8, 7]);
    this.dibujarPolilinea(ctx, carrilInterno, aPantalla, color, 1.4);
    this.dibujarPolilinea(ctx, carrilExterno, aPantalla, color, 1.4);
    ctx.restore();
  }

  private dibujarViaPeatonalPerimetralYCostados(
    ctx: CanvasRenderingContext2D,
    viasVerticales: Punto2D[][],
    ramalesLaterales: Punto2D[][],
    viasHorizontales: Punto2D[][],
    medidas: { rxInt: number; ryInt: number; rxExt: number; ryExt: number } | null,
    aPantalla: (pt: Punto2D) => Punto2D,
    escalaPxPorMetro: number
  ): void {
    if (!medidas) return;

    ctx.save();

    const holguraSardinelM = 0.2;
    const anchoFajaVerdeM = 0.95;
    const anchoVeredaM = 1.65;
    const rellenoVereda = 'rgba(148, 163, 184, 0.11)';
    const bordePrincipal = 'rgba(241, 245, 249, 0.85)';
    const bordeSecundario = 'rgba(203, 213, 225, 0.52)';
    const trazoAchurado = 'rgba(226, 232, 240, 0.38)';
    const colorPasePeatonal = 'rgba(248, 250, 252, 0.88)';
    const rellenoVerdeEntradaSalida = 'rgba(34, 197, 94, 0.22)';
    const bordeVerdeEntradaSalida = 'rgba(74, 222, 128, 0.78)';
    const grosorBorde = Math.max(1.0, 0.1 * escalaPxPorMetro);

    const rxVeredaInt = medidas.rxExt + holguraSardinelM;
    const ryVeredaInt = medidas.ryExt + holguraSardinelM;
    const rxVeredaExt = rxVeredaInt + anchoVeredaM;
    const ryVeredaExt = ryVeredaInt + anchoVeredaM;

    const yEnElipse = (x: number, ry: number, rx: number, signoY: 1 | -1): number => {
      const xAcotada = Math.max(-rx * 0.99, Math.min(rx * 0.99, x));
      return signoY * ry * Math.sqrt(Math.max(0, 1 - (xAcotada / rx) ** 2));
    };

    const xEnElipse = (y: number, rx: number, ry: number, signoX: 1 | -1): number => {
      const yAcotada = Math.max(-ry * 0.99, Math.min(ry * 0.99, y));
      return signoX * rx * Math.sqrt(Math.max(0, 1 - (yAcotada / ry) ** 2));
    };

    const huecosAngular: { inicio: number; fin: number }[] = [];

    for (const franja of [...viasVerticales, ...ramalesLaterales]) {
      if (franja.length < 4) continue;
      const xs = franja.map((p) => p.x);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const respiroBoca = Math.min(1.1, (maxX - minX) * 0.22);
      const x1 = Math.max(-rxVeredaInt * 0.95, Math.min(rxVeredaInt * 0.95, minX + respiroBoca));
      const x2 = Math.max(-rxVeredaInt * 0.95, Math.min(rxVeredaInt * 0.95, maxX - respiroBoca));
      if (x2 <= x1) continue;

      for (const signoY of [1, -1] as const) {
        const y1 = yEnElipse(x1, ryVeredaInt, rxVeredaInt, signoY);
        const y2 = yEnElipse(x2, ryVeredaInt, rxVeredaInt, signoY);
        const a1 = Math.atan2(y1, x1);
        const a2 = Math.atan2(y2, x2);
        huecosAngular.push({ inicio: Math.min(a1, a2), fin: Math.max(a1, a2) });
      }
    }

    for (const fH of viasHorizontales) {
      if (fH.length < 4) continue;
      const ys = fH.map((p) => p.y);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      const respiroBoca = Math.min(1.1, (maxY - minY) * 0.22);
      const y1 = Math.max(-ryVeredaInt * 0.95, Math.min(ryVeredaInt * 0.95, minY + respiroBoca));
      const y2 = Math.max(-ryVeredaInt * 0.95, Math.min(ryVeredaInt * 0.95, maxY - respiroBoca));
      if (y2 <= y1) continue;

      for (const signoX of [1, -1] as const) {
        const x1 = xEnElipse(y1, rxVeredaInt, ryVeredaInt, signoX);
        const x2 = xEnElipse(y2, rxVeredaInt, ryVeredaInt, signoX);
        const a1 = Math.atan2(y1, x1);
        const a2 = Math.atan2(y2, x2);
        huecosAngular.push({ inicio: Math.min(a1, a2), fin: Math.max(a1, a2) });
      }
    }

    const esAnguloLibre = (angSigned: number): boolean =>
      !huecosAngular.some((h) => angSigned >= h.inicio && angSigned <= h.fin);

    const pasos = 280;
    let segInt: Punto2D[] = [];
    let segMid: Punto2D[] = [];
    let segExt: Punto2D[] = [];

    const cerrarSegmentoVereda = (): void => {
      if (segInt.length >= 2 && segExt.length >= 2) {
        const poligono: Punto2D[] = [...segExt, ...[...segInt].reverse()];
        this.dibujarPoligonoRelleno(ctx, poligono, aPantalla, rellenoVereda, null, 0);
        this.dibujarPolilinea(ctx, segInt, aPantalla, bordePrincipal, grosorBorde);
        this.dibujarPolilinea(ctx, segMid, aPantalla, bordeSecundario, grosorBorde * 0.75);
        this.dibujarPolilinea(ctx, segExt, aPantalla, bordePrincipal, grosorBorde);

        ctx.strokeStyle = trazoAchurado;
        ctx.lineWidth = Math.max(0.7, 0.06 * escalaPxPorMetro);
        const totalPts = Math.min(segInt.length, segExt.length);
        for (let k = 0; k < totalPts - 1; k += 2) {
          const pA = aPantalla(segInt[k]);
          const pB = aPantalla(segExt[k + 1]);
          ctx.beginPath();
          ctx.moveTo(pA.x, pA.y);
          ctx.lineTo(pB.x, pB.y);
          ctx.stroke();
        }
      }
      segInt = [];
      segMid = [];
      segExt = [];
    };

    for (let i = 0; i <= pasos; i++) {
      const rawAng = (i / pasos) * Math.PI * 2;
      const angSigned = rawAng > Math.PI ? rawAng - Math.PI * 2 : rawAng;

      if (esAnguloLibre(angSigned)) {
        segInt.push({ x: rxVeredaInt * Math.cos(rawAng), y: ryVeredaInt * Math.sin(rawAng) });
        segMid.push({
          x: (rxVeredaInt + anchoVeredaM * 0.5) * Math.cos(rawAng),
          y: (ryVeredaInt + anchoVeredaM * 0.5) * Math.sin(rawAng)
        });
        segExt.push({ x: rxVeredaExt * Math.cos(rawAng), y: ryVeredaExt * Math.sin(rawAng) });
      } else {
        cerrarSegmentoVereda();
      }
    }
    cerrarSegmentoVereda();

    const grosorBarraPx = Math.max(2.0, 0.28 * escalaPxPorMetro);
    const radioArbolPequeno = Math.max(2.5, 0.28 * escalaPxPorMetro);
    let idxArbol = 0;

    for (const ramal of ramalesLaterales) {
      if (ramal.length < 4) continue;
      const xs = ramal.map((p) => p.x);
      const ys = ramal.map((p) => p.y);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);

      const lateralesX = [
        {
          esInteriorHaciaCentro: minX >= 0,
          xVerdeIni: minX - holguraSardinelM - anchoFajaVerdeM,
          xVerdeFin: minX - holguraSardinelM,
          xVeredaIni: minX - holguraSardinelM - anchoFajaVerdeM - holguraSardinelM - anchoVeredaM,
          xVeredaFin: minX - holguraSardinelM - anchoFajaVerdeM - holguraSardinelM
        },
        {
          esInteriorHaciaCentro: maxX <= 0,
          xVerdeIni: maxX + holguraSardinelM,
          xVerdeFin: maxX + holguraSardinelM + anchoFajaVerdeM,
          xVeredaIni: maxX + holguraSardinelM + anchoFajaVerdeM + holguraSardinelM,
          xVeredaFin: maxX + holguraSardinelM + anchoFajaVerdeM + holguraSardinelM + anchoVeredaM
        }
      ];

      for (const lat of lateralesX) {
        if (lat.esInteriorHaciaCentro) {
          continue;
        }

        const xMidVereda = (lat.xVeredaIni + lat.xVeredaFin) * 0.5;
        const xMidVerde = (lat.xVerdeIni + lat.xVerdeFin) * 0.5;

        for (const signoY of [1, -1] as const) {
          const yIntIni = yEnElipse(lat.xVeredaIni, ryVeredaInt, rxVeredaInt, signoY);
          const yIntFin = yEnElipse(lat.xVeredaFin, ryVeredaInt, rxVeredaInt, signoY);
          const yExtIni = yEnElipse(lat.xVeredaIni, ryVeredaExt, rxVeredaExt, signoY);
          const yExtFin = yEnElipse(lat.xVeredaFin, ryVeredaExt, rxVeredaExt, signoY);

          const yAnclaje =
            signoY > 0
              ? Math.min(yIntIni, yIntFin, yExtIni, yExtFin)
              : Math.max(yIntIni, yIntFin, yExtIni, yExtFin);

          const yDesde = signoY > 0 ? Math.max(minY, yAnclaje) : minY;
          const yHasta = signoY > 0 ? maxY : Math.min(maxY, yAnclaje);
          if (yHasta - yDesde < 0.8) continue;

          const yVerdeIni = signoY > 0 ? yDesde + 1.8 : yDesde + 0.8;
          const yVerdeFin = signoY > 0 ? yHasta - 0.8 : yHasta - 1.8;
          if (yVerdeFin - yVerdeIni >= 2.2) {
            this.dibujarPoligonoRelleno(
              ctx,
              [
                { x: lat.xVerdeIni, y: yVerdeIni },
                { x: lat.xVerdeFin, y: yVerdeIni },
                { x: lat.xVerdeFin, y: yVerdeFin },
                { x: lat.xVerdeIni, y: yVerdeFin }
              ],
              aPantalla,
              rellenoVerdeEntradaSalida,
              bordeVerdeEntradaSalida,
              grosorBorde * 0.85
            );

            for (let yArb = yVerdeIni + 1.6; yArb <= yVerdeFin - 1.6; yArb += 5.0) {
              const ptArb = aPantalla({ x: xMidVerde, y: yArb });
              this.dibujarArbolCenital(
                ctx,
                ptArb.x,
                ptArb.y,
                radioArbolPequeno,
                idxArbol++,
                '#22c55e',
                '#14532d'
              );
            }
          }

          this.dibujarPoligonoRelleno(
            ctx,
            [
              { x: lat.xVeredaIni, y: yDesde },
              { x: lat.xVeredaFin, y: yDesde },
              { x: lat.xVeredaFin, y: yHasta },
              { x: lat.xVeredaIni, y: yHasta }
            ],
            aPantalla,
            rellenoVereda,
            null,
            0
          );

          for (const [xLinea, grosor, color] of [
            [lat.xVeredaIni, grosorBorde, bordePrincipal],
            [xMidVereda, grosorBorde * 0.75, bordeSecundario],
            [lat.xVeredaFin, grosorBorde, bordePrincipal]
          ] as const) {
            this.dibujarPolilinea(
              ctx,
              [
                { x: xLinea, y: yDesde },
                { x: xLinea, y: yHasta }
              ],
              aPantalla,
              color,
              grosor
            );
          }

          const yCruce = signoY > 0 ? yDesde + 0.55 : yHasta - 0.55;
          for (let xB = lat.xVeredaIni + 0.2; xB <= lat.xVeredaFin - 0.2; xB += 0.45) {
            const pSup = aPantalla({ x: xB, y: yCruce + 0.35 });
            const pInf = aPantalla({ x: xB, y: yCruce - 0.35 });
            const altoPx = Math.max(3, Math.abs(pInf.y - pSup.y));
            ctx.fillStyle = colorPasePeatonal;
            ctx.fillRect(pSup.x - grosorBarraPx * 0.5, pSup.y, grosorBarraPx, altoPx);
          }

          ctx.strokeStyle = trazoAchurado;
          ctx.lineWidth = Math.max(0.7, 0.06 * escalaPxPorMetro);
          for (let y = yDesde + 1.0; y <= yHasta - 1.0; y += 1.6) {
            const pA = aPantalla({ x: lat.xVeredaIni, y });
            const pB = aPantalla({ x: lat.xVeredaFin, y: y + 0.9 });
            ctx.beginPath();
            ctx.moveTo(pA.x, pA.y);
            ctx.lineTo(pB.x, pB.y);
            ctx.stroke();
          }
        }
      }
    }

    for (const viaX of viasHorizontales) {
      if (viaX.length < 4) continue;
      const xs = viaX.map((p) => p.x);
      const ys = viaX.map((p) => p.y);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);

      const lateralesY = [
        {
          esInteriorHaciaCentro: minY >= 0,
          yVerdeIni: minY - holguraSardinelM - anchoFajaVerdeM,
          yVerdeFin: minY - holguraSardinelM,
          yVeredaIni: minY - holguraSardinelM - anchoFajaVerdeM - holguraSardinelM - anchoVeredaM,
          yVeredaFin: minY - holguraSardinelM - anchoFajaVerdeM - holguraSardinelM
        },
        {
          esInteriorHaciaCentro: maxY <= 0,
          yVerdeIni: maxY + holguraSardinelM,
          yVerdeFin: maxY + holguraSardinelM + anchoFajaVerdeM,
          yVeredaIni: maxY + holguraSardinelM + anchoFajaVerdeM + holguraSardinelM,
          yVeredaFin: maxY + holguraSardinelM + anchoFajaVerdeM + holguraSardinelM + anchoVeredaM
        }
      ];

      for (const lat of lateralesY) {
        if (lat.esInteriorHaciaCentro) {
          continue;
        }

        const yMidVereda = (lat.yVeredaIni + lat.yVeredaFin) * 0.5;
        const yMidVerde = (lat.yVerdeIni + lat.yVerdeFin) * 0.5;

        for (const signoX of [1, -1] as const) {
          const xIntIni = xEnElipse(lat.yVeredaIni, rxVeredaInt, ryVeredaInt, signoX);
          const xIntFin = xEnElipse(lat.yVeredaFin, rxVeredaInt, ryVeredaInt, signoX);
          const xExtIni = xEnElipse(lat.yVeredaIni, rxVeredaExt, ryVeredaExt, signoX);
          const xExtFin = xEnElipse(lat.yVeredaFin, rxVeredaExt, ryVeredaExt, signoX);

          const xAnclaje =
            signoX > 0
              ? Math.min(xIntIni, xIntFin, xExtIni, xExtFin)
              : Math.max(xIntIni, xIntFin, xExtIni, xExtFin);

          const xDesde = signoX > 0 ? Math.max(minX, xAnclaje) : minX;
          const xHasta = signoX > 0 ? maxX : Math.min(maxX, xAnclaje);
          if (xHasta - xDesde < 0.8) continue;

          const xVerdeIni = signoX > 0 ? xDesde + 1.8 : xDesde + 0.8;
          const xVerdeFin = signoX > 0 ? xHasta - 0.8 : xHasta - 1.8;
          if (xVerdeFin - xVerdeIni >= 2.2) {
            this.dibujarPoligonoRelleno(
              ctx,
              [
                { x: xVerdeIni, y: lat.yVerdeIni },
                { x: xVerdeFin, y: lat.yVerdeIni },
                { x: xVerdeFin, y: lat.yVerdeFin },
                { x: xVerdeIni, y: lat.yVerdeFin }
              ],
              aPantalla,
              rellenoVerdeEntradaSalida,
              bordeVerdeEntradaSalida,
              grosorBorde * 0.85
            );

            for (let xArb = xVerdeIni + 1.6; xArb <= xVerdeFin - 1.6; xArb += 5.0) {
              const ptArb = aPantalla({ x: xArb, y: yMidVerde });
              this.dibujarArbolCenital(
                ctx,
                ptArb.x,
                ptArb.y,
                radioArbolPequeno,
                idxArbol++,
                '#22c55e',
                '#14532d'
              );
            }
          }

          this.dibujarPoligonoRelleno(
            ctx,
            [
              { x: xDesde, y: lat.yVeredaIni },
              { x: xHasta, y: lat.yVeredaIni },
              { x: xHasta, y: lat.yVeredaFin },
              { x: xDesde, y: lat.yVeredaFin }
            ],
            aPantalla,
            rellenoVereda,
            null,
            0
          );

          for (const [yLinea, grosor, color] of [
            [lat.yVeredaIni, grosorBorde, bordePrincipal],
            [yMidVereda, grosorBorde * 0.75, bordeSecundario],
            [lat.yVeredaFin, grosorBorde, bordePrincipal]
          ] as const) {
            this.dibujarPolilinea(
              ctx,
              [
                { x: xDesde, y: yLinea },
                { x: xHasta, y: yLinea }
              ],
              aPantalla,
              color,
              grosor
            );
          }

          const xCruce = signoX > 0 ? xDesde + 0.55 : xHasta - 0.55;
          for (let yB = lat.yVeredaIni + 0.2; yB <= lat.yVeredaFin - 0.2; yB += 0.45) {
            const pIzq = aPantalla({ x: xCruce - 0.35, y: yB });
            const pDer = aPantalla({ x: xCruce + 0.35, y: yB });
            const anchoPx = Math.max(3, Math.abs(pDer.x - pIzq.x));
            ctx.fillStyle = colorPasePeatonal;
            ctx.fillRect(pIzq.x, pIzq.y - grosorBarraPx * 0.5, anchoPx, grosorBarraPx);
          }

          ctx.strokeStyle = trazoAchurado;
          ctx.lineWidth = Math.max(0.7, 0.06 * escalaPxPorMetro);
          for (let x = xDesde + 1.0; x <= xHasta - 1.0; x += 1.6) {
            const pA = aPantalla({ x, y: lat.yVeredaIni });
            const pB = aPantalla({ x: x + 0.9, y: lat.yVeredaFin });
            ctx.beginPath();
            ctx.moveTo(pA.x, pA.y);
            ctx.lineTo(pB.x, pB.y);
            ctx.stroke();
          }
        }
      }
    }

    ctx.restore();
  }
  
}