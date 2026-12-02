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

    // Paleta inspirada en el plano técnico enviado
    const colorFondo = '#070a0f';
    const colorAsfalto = '#0e141e';
    const colorSardinel = '#cbd5e1';
    const colorLineaBorde = 'rgba(241, 245, 249, 0.78)';
    const colorLineaCarril = 'rgba(255, 255, 255, 0.72)';
    const colorVerdePlano = '#22c55e';
    const colorVerdeOscuro = '#14532d';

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

    // 1. Vías horizontales de paso inferior y sus 2 carriles
    for (const viaX of viasHorizontales) {
      this.dibujarPoligonoRelleno(ctx, viaX, aPantalla, colorAsfalto, colorSardinel, 1.3);
      this.dibujarBordesFranjaHorizontal(ctx, viaX, aPantalla, colorLineaBorde);
    }

    ctx.save();
    ctx.setLineDash([8, 7]);
    for (const viaX of viasHorizontales) {
      this.dibujarCarrilesEnFranjaHorizontal(ctx, viaX, aPantalla, colorLineaCarril);
    }
    ctx.restore();

    // 2. Limpiar interior del óvalo y dibujar isleta central estilo plano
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
        colorLineaBorde,
        colorVerdePlano,
        colorVerdeOscuro
      );
    }

    // 3. Vías verticales centrales y ramales laterales
    for (const viaY of viasVerticales) {
      this.dibujarPoligonoRelleno(ctx, viaY, aPantalla, colorAsfalto, colorSardinel, 1.3);
      this.dibujarBordesFranjaVertical(ctx, viaY, aPantalla, colorLineaBorde);
    }
    for (const ramal of ramalesLaterales) {
      this.dibujarPoligonoRelleno(ctx, ramal, aPantalla, colorAsfalto, colorSardinel, 1.3);
      this.dibujarBordesFranjaVertical(ctx, ramal, aPantalla, colorLineaBorde);
    }

    ctx.save();
    ctx.setLineDash([8, 7]);
    for (const viaY of [...viasVerticales, ...ramalesLaterales]) {
      this.dibujarCarrilesEnFranjaVertical(ctx, viaY, aPantalla, colorLineaCarril);
    }
    ctx.restore();

    // Marcas verdes de eje/separador en las vías verticales tal como en el plano
    this.dibujarMarcasVerdesVias(
      ctx,
      viasVerticales,
      aPantalla,
      transformacion.escalaPxPorMetro,
      colorVerdePlano
    );

    const medidasOvalo = this.obtenerMedidasAnilloOvalo(franjaAnillo, geom);

    const actores = this.vehiculosEnEscena();
    const catalogo = this.catalogoVehiculos();
    const rutasPasoInferior = new Set([
      'sur-a-norte',
      'norte-a-sur',
      'oeste-a-este',
      'este-a-oeste'
    ]);

    // 4. Vehículos en paso inferior: se ocultan al cruzar por debajo del tablero del óvalo
    for (const actor of actores) {
      if (!rutasPasoInferior.has(actor.ruta)) continue;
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

    // 5. Anillo del óvalo, bordes continuos y líneas punteadas de carril en TODO el perímetro (360°)
    if (franjaAnillo) {
      this.dibujarPoligonoRelleno(
        ctx,
        franjaAnillo,
        aPantalla,
        colorAsfalto,
        colorSardinel,
        1.6
      );
      this.dibujarLineasCarrilOvaloCompleto(
        ctx,
        franjaAnillo,
        geom,
        aPantalla,
        colorLineaCarril
      );
      this.dibujarBordesContinuosOvalo(
        ctx,
        franjaAnillo,
        geom,
        aPantalla,
        colorLineaBorde
      );
    }

    

    // 6. Vehículos que circulan por el óvalo o entran/salen por los ramales (encima del óvalo)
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
    colorBorde: string,
    colorVerde: string,
    colorVerdeOscuro: string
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

    // Pequeños acentos verdes en el perímetro de la isleta como en el plano
    const marcas = 12;
    for (let i = 0; i < marcas; i++) {
      const ang = (i / marcas) * Math.PI * 2;
      const px = centroPx.x + (rxIntPx - 4) * Math.cos(ang);
      const py = centroPx.y + (ryIntPx - 4) * Math.sin(ang);
      ctx.beginPath();
      ctx.arc(px, py, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = colorVerde;
      ctx.fill();
      ctx.strokeStyle = colorVerdeOscuro;
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
    ctx.restore();
  }

  private dibujarMarcasVerdesVias(
    ctx: CanvasRenderingContext2D,
    viasVerticales: Punto2D[][],
    aPantalla: (pt: Punto2D) => Punto2D,
    escalaPxPorMetro: number,
    colorVerde: string
  ): void {
    ctx.save();
    ctx.fillStyle = colorVerde;
    const radioPx = Math.max(1.8, 0.22 * escalaPxPorMetro);

    for (const via of viasVerticales) {
      if (via.length < 4) continue;
      const xs = via.map((p) => p.x);
      const ys = via.map((p) => p.y);
      const centroX = (Math.min(...xs) + Math.max(...xs)) * 0.5;
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);

      for (let y = minY + 3; y <= maxY - 3; y += 6.5) {
        const pt = aPantalla({ x: centroX, y });
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, radioPx, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  private dibujarBordesFranjaVertical(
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

    this.dibujarPolilinea(
      ctx,
      [
        { x: minX, y: minY },
        { x: minX, y: maxY }
      ],
      aPantalla,
      colorBorde,
      1.1
    );
    this.dibujarPolilinea(
      ctx,
      [
        { x: maxX, y: minY },
        { x: maxX, y: maxY }
      ],
      aPantalla,
      colorBorde,
      1.1
    );
  }

  private dibujarBordesFranjaHorizontal(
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

    this.dibujarPolilinea(
      ctx,
      [
        { x: minX, y: minY },
        { x: maxX, y: minY }
      ],
      aPantalla,
      colorBorde,
      1.1
    );
    this.dibujarPolilinea(
      ctx,
      [
        { x: minX, y: maxY },
        { x: maxX, y: maxY }
      ],
      aPantalla,
      colorBorde,
      1.1
    );
  }

  private dibujarBordesContinuosOvalo(
    ctx: CanvasRenderingContext2D,
    franjaAnillo: Punto2D[],
    geom: ResultadoGeometriaCurva,
    aPantalla: (pt: Punto2D) => Punto2D,
    colorBorde: string
  ): void {
    const medidas = this.obtenerMedidasAnilloOvalo(franjaAnillo, geom);
    if (!medidas) return;

    const pasos = 140;
    const ext: Punto2D[] = [];
    const intr: Punto2D[] = [];
    for (let i = 0; i <= pasos; i++) {
      const ang = (i / pasos) * Math.PI * 2;
      ext.push({ x: medidas.rxExt * Math.cos(ang), y: medidas.ryExt * Math.sin(ang) });
      intr.push({ x: medidas.rxInt * Math.cos(ang), y: medidas.ryInt * Math.sin(ang) });
    }
    this.dibujarPolilinea(ctx, ext, aPantalla, colorBorde, 1.3);
    this.dibujarPolilinea(ctx, intr, aPantalla, colorBorde, 1.3);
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
      p1 && p2 ? Math.hypot(p2.x - p1.x, p2.y - p1.y) : 3.6;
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

    ctx.font = '700 9px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(sem.etiqueta, 0, -18);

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
        : 3.6;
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

    ctx.save();
    ctx.translate(ejeTraseroPx.x, ejeTraseroPx.y);
    ctx.rotate(anguloCanvas);

    const xInicioCarroceria = -vueloTraseroPx;
    const yInicioCarroceria = -anchoPx / 2;

    let colorCarroceria = this.obtenerColorPorCategoria(veh);
    if (post.estadoHolgura === 'ajuste') {
      colorCarroceria = '#EE8600';
    } else if (post.estadoHolgura === 'invasion') {
      colorCarroceria = '#F04C4D';
    }

    ctx.fillStyle = colorCarroceria;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(xInicioCarroceria, yInicioCarroceria, largoPx, anchoPx, 4);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.fillRect(xInicioCarroceria + largoPx - 5, yInicioCarroceria + 2, 3.5, anchoPx - 4);

    const largoRuedaPx = Math.max(5, 0.65 * escalaPxPorMetro);
    const anchoRuedaPx = Math.max(2.5, 0.25 * escalaPxPorMetro);
    const desplazamientoLateralRueda = anchoPx * 0.42;

    const dibujarRueda = (rx: number, ry: number, anguloRuedaRad: number): void => {
      ctx.save();
      ctx.translate(rx, ry);
      ctx.rotate(-anguloRuedaRad);
      ctx.fillStyle = '#090d16';
      ctx.fillRect(-largoRuedaPx / 2, -anchoRuedaPx / 2, largoRuedaPx, anchoRuedaPx);
      ctx.restore();
    };

    dibujarRueda(
      distanciaEjesPx,
      -desplazamientoLateralRueda,
      post.anguloDireccionRuedasRad
    );
    dibujarRueda(
      distanciaEjesPx,
      desplazamientoLateralRueda,
      post.anguloDireccionRuedasRad
    );

    ctx.restore();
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

  private dibujarPasosCebra(
    ctx: CanvasRenderingContext2D,
    franjasVerticales: Punto2D[][],
    franjasHorizontales: Punto2D[][],
    aPantalla: (pt: Punto2D) => Punto2D,
    escalaPxPorMetro: number
  ): void {
    ctx.save();
    ctx.fillStyle = 'rgba(248, 250, 252, 0.85)';

    const grosorBandaPx = Math.max(2, 0.35 * escalaPxPorMetro);
    const pasoBanda = Math.max(0.85, 0.9);

    // 1. Pasos cebras en franjas verticales y ramales (borde superior e inferior del óvalo)
    for (const franja of franjasVerticales) {
      if (franja.length < 4) continue;
      const xs = franja.map((p) => p.x);
      const ys = franja.map((p) => p.y);
      const minX = Math.min(...xs) + 0.35;
      const maxX = Math.max(...xs) - 0.35;
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);

      const yCruceSup = Math.min(maxY - 1.2, maxY * 0.62);
      const yCruceInf = Math.max(minY + 1.2, minY * 0.62);

      for (const yLinea of [yCruceSup, yCruceInf]) {
        for (let x = minX; x <= maxX; x += pasoBanda) {
          const pTop = aPantalla({ x, y: yLinea + 0.55 });
          const pBot = aPantalla({ x, y: yLinea - 0.55 });
          const altoPx = Math.max(4, Math.abs(pBot.y - pTop.y));
          ctx.fillRect(pTop.x - grosorBandaPx / 2, pTop.y, grosorBandaPx, altoPx);
        }
      }
    }

    // 2. Pasos cebras en franjas horizontales (borde izquierdo y derecho del óvalo)
    for (const franja of franjasHorizontales) {
      if (franja.length < 4) continue;
      const xs = franja.map((p) => p.x);
      const ys = franja.map((p) => p.y);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys) + 0.35;
      const maxY = Math.max(...ys) - 0.35;

      const xCruceDer = Math.min(maxX - 1.2, maxX * 0.62);
      const xCruceIzq = Math.max(minX + 1.2, minX * 0.62);

      for (const xLinea of [xCruceIzq, xCruceDer]) {
        for (let y = minY; y <= maxY; y += pasoBanda) {
          const pLeft = aPantalla({ x: xLinea - 0.55, y });
          const pRight = aPantalla({ x: xLinea + 0.55, y });
          const anchoPx = Math.max(4, Math.abs(pRight.x - pLeft.x));
          ctx.fillRect(pLeft.x, pLeft.y - grosorBandaPx / 2, anchoPx, grosorBandaPx);
        }
      }
    }

    ctx.restore();
  }
}