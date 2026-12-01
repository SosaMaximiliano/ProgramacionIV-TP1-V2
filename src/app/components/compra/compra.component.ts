import { Component, signal, computed } from '@angular/core';
import { Butaca } from '../../models/butaca.model';
import { Funcion } from '../../models/funcion.model';
import { CurrencyPipe } from '@angular/common';
import { VentaService } from '../../services/venta.service';
import { FormaPago, RecompensaCanje } from '../../models/venta.model';
import { Router, RouterLink } from '@angular/router';
import { CarritoService } from '../../services/carrito.service';
import QRCode from 'qrcode';
import { jsPDF } from 'jspdf';
import { getSupabaseClient } from '../../services/supabase-client';
import { EntradaService } from '../../services/entrada.service';
import { PuntosService } from '../../services/puntos.service';

type EntradaConQr = {
  id: number;
  codigo: string;
  fila: string;
  asiento: number;
  precio: number;
  imagen: string;
};

type ResumenPagoComprobante = {
  subtotal: number;
  descuento: number;
  creditoUsado: number;
  totalPagado: number;
};

@Component({
  imports: [CurrencyPipe, RouterLink],
  selector: 'app-compra-component',
  styleUrl: './compra.component.css',
  templateUrl: './compra.component.html',
})
export class CompraComponent {
  readonly formasPago = FormaPago;
  funcion?: Funcion;
  nombrePelicula = '';
  butacas: Butaca[] = [];
  total = 0;
  metodoPago = signal<FormaPago | null>(null);
  usarSaldo = signal(false);
  procesando = signal(false);
  errorCompra = signal('');
  compraConfirmada = signal(false);
  mostrarModalQr = signal(false);
  ventaId = signal<number | null>(null);
  codigoRetiroCandy = signal<string | null>(null);
  errorCodigoRetiroCandy = signal('');
  entradasQr = signal<EntradaConQr[]>([]);
  errorQr = signal('');
  errorPdf = signal('');
  descargandoPdf = signal(false);
  codigoCupon = signal('');
  cuponAplicado = signal<{
    id: number;
    codigo: string;
    descripcion: string | null;
    porcentaje: number;
  } | null>(null);
  validandoCupon = signal(false);
  errorCupon = signal('');
  esUsuarioRegistrado = signal(false);
  recompensaSeleccionada = signal<RecompensaCanje | null>(null);
  saldoPuntos = signal(0);
  errorCanje = signal('');
  recompensas: RecompensaCanje[] = ['entrada_50', 'entrada_100', 'combo_30', 'combo_50'];
  preventaDesde: string | null = null;
  preventaHasta: string | null = null;
  emailContacto = signal('');
  codigoCreditoInvitado = signal('');
  mostrarConfirmacionCancelacionInvitado = signal(false);
  cancelandoCompraInvitado = signal(false);
  compraInvitadoCancelada = signal(false);
  codigoCreditoDevolucion = signal<string | null>(null);
  importeCreditoDevolucion = signal(0);
  errorCancelacionInvitado = signal('');
  resumenPagoComprobante = signal<ResumenPagoComprobante | null>(null);
  cargandoResumenComprobante = signal(false);
  errorResumenComprobante = signal('');

  constructor(
    private ventaService: VentaService,
    private carritoService: CarritoService,
    private router: Router,
    private entradaService: EntradaService,
    private puntosService: PuntosService,
  ) {
    const state = history.state as {
      datosCompra?: {
        funcion?: Funcion;
        nombrePelicula?: string;
        butacas?: Butaca[];
        total?: number;
        preventaDesde?: string | null;
        preventaHasta?: string | null;
      };
    };

    const datosCompra = state.datosCompra;

    this.funcion = datosCompra?.funcion;
    this.nombrePelicula = datosCompra?.nombrePelicula ?? '';
    this.preventaDesde = datosCompra?.preventaDesde ?? null;
    this.preventaHasta = datosCompra?.preventaHasta ?? null;
    this.butacas = datosCompra?.butacas ?? [];
    this.total = datosCompra?.total ?? 0;
  }

  private fechaActualArgentina(): string {
    return new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'America/Argentina/Buenos_Aires',
    }).format(new Date());
  }

  esPreventaVigente(): boolean {
    if (!this.preventaDesde || !this.preventaHasta) return false;

    const hoy = this.fechaActualArgentina();
    return hoy >= this.preventaDesde && hoy <= this.preventaHasta;
  }

  precioButaca(butaca: Butaca): number {
    const RECARGO_VIP = 2000;
    const precioBase = this.funcion?.precioEntrada ?? 0;
    const precioNormal = butaca.tipo === 'vip' ? precioBase + RECARGO_VIP : precioBase;
    const precio = this.esPreventaVigente() ? precioNormal * 0.9 : precioNormal;

    return Math.round(precio * 100) / 100;
  }

  alternarUsoSaldo(): void {
    const usar = !this.usarSaldo();
    this.usarSaldo.set(usar);

    if (usar && this.totalFinalPago() === 0) {
      this.metodoPago.set(null);
    }
  }

  seleccionarMetodoPago(metodo: FormaPago): void {
    if (this.totalFinalPago() === 0) return;

    this.metodoPago.update((actual) => (actual === metodo ? null : metodo));
  }

  async confirmarCompra(): Promise<void> {
    if (!this.funcion || this.butacas.length === 0) return;

    const email = this.emailContacto().trim();
    const codigoCanje = this.esUsuarioRegistrado()
      ? ''
      : this.codigoCreditoInvitado().trim();

    if (!this.esUsuarioRegistrado() && (!email || !email.includes('@'))) {
      this.errorCompra.set('Ingresá un correo válido.');
      return;
    }

    if (this.totalFinalPago() > 0 && this.metodoPago() === null && !codigoCanje) {
      this.errorCompra.set(
        this.esUsuarioRegistrado()
          ? 'Seleccioná un medio de pago.'
          : 'Seleccioná un medio de pago o ingresá un código de canje.',
      );
      return;
    }

    this.procesando.set(true);
    this.errorCompra.set('');
    try {
      const ventaId = await this.ventaService.registrarVentaYEntradas({
        funcionId: this.funcion.id,
        butacas: this.butacas.map((butaca) => ({
          fila: butaca.fila,
          asiento: butaca.numero,
          precio: this.precioButaca(butaca),
        })),
        metodoPago: this.metodoPago(),
        usarSaldo: this.usarSaldo(),
        total: this.totalCompra(),
        productos: this.carritoService.carrito().map((item) => ({
          productoId: item.producto.id,
          cantidad: item.cantidad,
          precioUnitario: item.producto.precio,
        })),
        codigoCupon: this.cuponAplicado()?.codigo ?? null,
        recompensa: this.recompensaSeleccionada(),
        emailContacto: this.esUsuarioRegistrado() ? null : email,
        codigoCreditoInvitado: codigoCanje || null,
      });

      this.ventaId.set(ventaId);
      this.compraConfirmada.set(true);
      this.mostrarModalQr.set(true);

      this.cargandoResumenComprobante.set(true);
      this.errorResumenComprobante.set('');
      try {
        const ventaRegistrada = await this.ventaService.obtenerUna(ventaId);
        if (!ventaRegistrada) throw new Error('Supabase no devolvió el resumen de la venta.');
        const subtotal = ventaRegistrada.subtotal;
        const descuento = ventaRegistrada.descuentoImporte;
        const creditoUsado = ventaRegistrada.creditoUsado;
        this.resumenPagoComprobante.set({
          subtotal,
          descuento,
          creditoUsado,
          totalPagado: Math.max(0, subtotal - descuento - creditoUsado),
        });
      } catch (error) {
        // La compra ya quedó confirmada; si no se puede consultar su resumen,
        // evitamos emitir un PDF con importes estimados.
        console.error('No se pudo cargar el resumen final de la venta', error);
        this.errorResumenComprobante.set(
          'La compra se confirmó, pero no pudimos cargar sus importes finales desde Supabase.',
        );
      } finally {
        this.cargandoResumenComprobante.set(false);
      }

      if (this.carritoService.carrito().length > 0) {
        try {
          const codigo = await this.ventaService.obtenerCodigoRetiroCandy(ventaId);
          if (!codigo) throw new Error('La base de datos no generó el código de retiro.');
          this.codigoRetiroCandy.set(codigo);
        } catch (error) {
          console.error('No se pudo obtener el código de retiro del Candy Bar', error);
          this.errorCodigoRetiroCandy.set(
            'La compra quedó confirmada, pero no pudimos cargar el código de retiro del Candy Bar.',
          );
        }
      }

      try {
        const entradas = await this.entradaService.obtenerCodigosPorVenta(ventaId);

        if (entradas.length !== this.butacas.length) {
          throw new Error('La cantidad de códigos no coincide con las entradas compradas.');
        }

        const entradasConQr = await Promise.all(
          entradas.map(async (entrada) => {
            const butaca = this.butacas.find(
              (item) => item.fila === entrada.fila && item.numero === entrada.asiento,
            );

            if (!butaca) {
              throw new Error(`No se encontró la butaca ${entrada.fila}${entrada.asiento}.`);
            }

            return {
              ...entrada,
              precio: this.precioButaca(butaca),
              // El contenido del QR es únicamente el código de validación de esta entrada.
              imagen: await QRCode.toDataURL(entrada.codigo, {
                width: 220,
                margin: 2,
                errorCorrectionLevel: 'M',
              }),
            };
          }),
        );

        this.entradasQr.set(entradasConQr);
      } catch (errorQr) {
        console.error('No se pudo generar el QR', errorQr);
        this.errorQr.set('La compra quedó registrada, pero no se pudo generar el código QR.');
      }
    } catch (error) {
      if (this.esConflictoDeButaca(error)) {
        this.errorCompra.set('La butaca ya fue seleccionada.');
        return;
      }

      console.error(error);
      const detalle =
        typeof error === 'object' && error !== null && 'message' in error
          ? String(error.message)
          : '';

      this.errorCompra.set(
        detalle ||
          'No se pudo registrar la compra. Revisá tu sesión y las restricciones de Supabase.',
      );
    } finally {
      this.procesando.set(false);
    }
  }

  private esConflictoDeButaca(error: unknown): boolean {
    if (typeof error !== 'object' || error === null || !('code' in error)) return false;

    const errorSupabase = error as { code?: unknown; message?: unknown; details?: unknown };
    const descripcion = `${errorSupabase.message ?? ''} ${errorSupabase.details ?? ''}`;

    return (
      errorSupabase.code === '23505' &&
      (descripcion.includes('entradas_butaca_emitida_unica') ||
        descripcion.includes('entradas_butaca_emitida_utilizada_unica'))
    );
  }

  subtotalProducto(precio: number, cantidad: number): number {
    return precio * cantidad;
  }

  async descargarComprobantePdf(): Promise<void> {
    if (!this.ventaId() || !this.funcion) return;
    if (!this.resumenPagoComprobante()) {
      this.errorPdf.set('No podemos generar el PDF sin recuperar el resumen final de la compra.');
      return;
    }
    if (this.entradasQr().length === 0) {
      this.errorPdf.set('El comprobante requiere los códigos QR de las entradas.');
      return;
    }

    this.descargandoPdf.set(true);
    this.errorPdf.set('');

    try {
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const margenIzquierdo = 18;
      const margenDerecho = 192;
      let y = 20;

      const agregarLinea = (texto: string, opciones?: { negrita?: boolean; margen?: number }) => {
        if (y > 276) {
          pdf.addPage();
          y = 20;
        }
        pdf.setFont('helvetica', opciones?.negrita ? 'bold' : 'normal');
        pdf.setTextColor(38, 42, 50);
        pdf.text(texto, margenIzquierdo + (opciones?.margen ?? 0), y);
        y += 7;
      };

      const agregarImporte = (etiqueta: string, importe: number, destacado = false) => {
        if (y > 276) {
          pdf.addPage();
          y = 20;
        }
        pdf.setFont('helvetica', destacado ? 'bold' : 'normal');
        pdf.setTextColor(38, 42, 50);
        pdf.text(etiqueta, margenIzquierdo, y);
        pdf.text(this.formatearMoneda(importe), margenDerecho, y, { align: 'right' });
        y += 7;
      };

      pdf.setFillColor(20, 24, 32);
      pdf.rect(0, 0, 210, 49, 'F');
      pdf.setTextColor(245, 194, 89);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(18);
      pdf.text('CINÉFILA', margenIzquierdo, 19);
      pdf.setFontSize(11);
      pdf.setTextColor(255, 255, 255);
      pdf.text('Comprobante de compra', margenIzquierdo, 29);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9);
      pdf.text(`Compra #${this.ventaId()}`, margenIzquierdo, 38);
      pdf.text(`Emitido: ${new Date().toLocaleString('es-AR')}`, margenIzquierdo, 44);

      y = 60;
      pdf.setFontSize(12);
      agregarLinea('FUNCIÓN', { negrita: true });
      agregarLinea(`Película: ${this.nombrePelicula || 'Película'}`);
      agregarLinea(`Fecha y hora: ${this.funcion.fecha} · ${this.funcion.hora}`);
      agregarLinea(
        `Sala: ${this.funcion.salaId} · ${this.funcion.proyeccion} · ${this.funcion.idioma}`,
      );

      y += 3;
      agregarLinea('BUTACAS', { negrita: true });
      for (const butaca of this.butacas) {
        const tipo = butaca.tipo;
        agregarImporte(
          `Fila ${butaca.fila}, asiento ${butaca.numero} (${tipo})`,
          this.precioButaca(butaca),
        );
      }

      const productos = this.carritoService.carrito();
      if (productos.length > 0) {
        y += 3;
        agregarLinea('CANDY BAR', { negrita: true });
        for (const item of productos) {
          agregarImporte(
            `${item.producto.nombre} × ${item.cantidad}`,
            this.subtotalProducto(item.producto.precio, item.cantidad),
          );
        }
        if (this.codigoRetiroCandy()) {
          agregarLinea(`Código de retiro: ${this.codigoRetiroCandy()}`, { negrita: true });
        }
      }

      y += 3;
      agregarLinea('CÓDIGOS QR DE ENTRADA', { negrita: true });
      for (const entrada of this.entradasQr()) {
        if (y > 245) {
          pdf.addPage();
          y = 20;
        }

        pdf.setDrawColor(218, 220, 224);
        pdf.roundedRect(margenIzquierdo, y - 5, 174, 39, 3, 3);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(11);
        pdf.setTextColor(38, 42, 50);
        pdf.text(`Entrada · Fila ${entrada.fila}, asiento ${entrada.asiento}`, 23, y + 3);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(10);
        pdf.text(`Código: ${entrada.codigo}`, 23, y + 12);
        pdf.text(`Precio: ${this.formatearMoneda(entrada.precio)}`, 23, y + 21);
        pdf.addImage(entrada.imagen, 'PNG', 153, y - 3, 34, 34);
        y += 42;
      }

      y += 3;
      agregarLinea('RESUMEN', { negrita: true });
      const resumenPago = this.resumenPagoComprobante()!;

      agregarImporte('Subtotal', resumenPago.subtotal);
      if (resumenPago.descuento > 0) {
        agregarImporte('Descuentos aplicados', -resumenPago.descuento);
      }
      if (resumenPago.creditoUsado > 0) {
        agregarImporte('Crédito aplicado', -resumenPago.creditoUsado);
      }
      if (this.codigoCreditoInvitado().trim()) {
        agregarLinea(`Código de canje usado: ${this.codigoCreditoInvitado().trim()}`);
      }
      agregarImporte('Total pagado', resumenPago.totalPagado, true);

      y += 7;
      pdf.setFontSize(9);
      pdf.setTextColor(110, 114, 122);
      pdf.text(
        'Presentá el código QR junto con este comprobante. El pago registrado es simulado.',
        margenIzquierdo,
        y,
      );
      pdf.save(`cinefila-compra-${this.ventaId()}.pdf`);
    } catch (error) {
      console.error('No se pudo generar el comprobante PDF', error);
      this.errorPdf.set('La compra quedó registrada, pero no se pudo generar el PDF.');
    } finally {
      this.descargandoPdf.set(false);
    }
  }

  private formatearMoneda(importe: number): string {
    return new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' }).format(importe);
  }

  subtotalCarrito(): number {
    return this.carritoService
      .carrito()
      .reduce(
        (acumulado, item) => acumulado + this.subtotalProducto(item.producto.precio, item.cantidad),
        0,
      );
  }

  totalCompra(): number {
    return this.total + this.subtotalCarrito();
  }

  cerrarModalQr() {
    if (this.cancelandoCompraInvitado()) return;
    this.mostrarModalQr.set(false);
    this.carritoService.limpiar();
    this.router.navigateByUrl('/inicio');
  }

  async cancelarCompraInvitado(): Promise<void> {
    const id = this.ventaId();
    if (!id || this.esUsuarioRegistrado() || this.cancelandoCompraInvitado()) return;

    this.cancelandoCompraInvitado.set(true);
    this.errorCancelacionInvitado.set('');
    try {
      const resultado = await this.ventaService.cancelarCompra(id);
      if (!resultado.esInvitado || !resultado.codigoCanje) {
        throw new Error('No se recibió el código de devolución para esta compra.');
      }

      this.importeCreditoDevolucion.set(resultado.creditoAcreditado);
      this.codigoCreditoDevolucion.set(resultado.codigoCanje);
      this.compraInvitadoCancelada.set(true);
      this.mostrarConfirmacionCancelacionInvitado.set(false);
      this.entradasQr.set([]);
      this.codigoRetiroCandy.set(null);
    } catch (error) {
      console.error(error);
      this.errorCancelacionInvitado.set(
        typeof error === 'object' && error !== null && 'message' in error
          ? String(error.message)
          : 'No se pudo cancelar la compra. Revisá que falten al menos dos horas para la función y que no se hayan usado las entradas o retirado los productos.',
      );
    } finally {
      this.cancelandoCompraInvitado.set(false);
    }
  }

  descuentoPrimeraCompra = signal(0);
  descuentoMayoresDe50 = signal(0);
  saldoCredito = signal(0);
  descuentoPorcentaje = computed(() =>
    Math.min(
      100,
      this.descuentoPrimeraCompra() +
        this.descuentoMayoresDe50() +
        (this.cuponAplicado()?.porcentaje ?? 0),
    ),
  );

  async ngOnInit(): Promise<void> {
    const supabase = await getSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    this.esUsuarioRegistrado.set(!!user && !user.is_anonymous);

    try {
      const [descuento, credito] = await Promise.all([
        this.ventaService.obtenerDescuentoAplicable(),
        this.ventaService.obtenerSaldoCredito(),
      ]);
      this.descuentoPrimeraCompra.set(descuento.descuentoPrimeraCompra);
      this.descuentoMayoresDe50.set(descuento.descuentoMayores);
      this.saldoCredito.set(credito);
      if (this.totalFinalPago() === 0) this.metodoPago.set(null);
    } catch (error) {
      console.error(error);
      this.errorCompra.set('No pudimos comprobar si corresponde el descuento.');
    }

    if (this.esUsuarioRegistrado()) {
      try {
        const resumen = await this.puntosService.obtenerResumen();
        this.saldoPuntos.set(resumen.saldo);
      } catch (error) {
        console.error(error);
        this.errorCanje.set('No pudimos cargar tu saldo de puntos.');
      }
    }
  }

  importeDescuento(): number {
    return Math.round(((this.totalCompra() * this.descuentoPorcentaje()) / 100) * 100) / 100;
  }

  importeDescuentoPrimeraCompra(): number {
    return Math.round(((this.totalCompra() * this.descuentoPrimeraCompra()) / 100) * 100) / 100;
  }

  importeDescuentoCupon(): number {
    const porcentaje = this.cuponAplicado()?.porcentaje ?? 0;
    const porcentajePrevio = Math.min(
      100,
      this.descuentoPrimeraCompra() + this.descuentoMayoresDe50(),
    );
    const porcentajeEfectivo = Math.min(porcentaje, Math.max(0, 100 - porcentajePrevio));
    return Math.round(((this.totalCompra() * porcentajeEfectivo) / 100) * 100) / 100;
  }

  importeDescuentoMayoresDe50(): number {
    return (
      this.importeDescuento() - this.importeDescuentoPrimeraCompra() - this.importeDescuentoCupon()
    );
  }
  totalConDescuento(): number {
    return Math.max(
      0,
      this.totalCompra() - this.importeDescuento() - this.importeDescuentoRecompensa(),
    );
  }

  creditoAplicado(): number {
    if (!this.usarSaldo()) return 0;
    return Math.min(this.saldoCredito(), this.totalConDescuento());
  }

  totalFinalPago(): number {
    return this.totalConDescuento() - this.creditoAplicado();
  }

  actualizarCodigoCupon(event: Event): void {
    //Recibo el evento como un objeto HTML para poder usar la propiedad value.
    this.codigoCupon.set((event.target as HTMLInputElement).value);
  }

  async aplicarCupon(): Promise<void> {
    this.errorCupon.set('');

    if (!this.codigoCupon().trim()) {
      this.errorCupon.set('Ingresá un código de cupón.');
      return;
    }

    this.validandoCupon.set(true);

    try {
      const cupon = await this.ventaService.validarCupon(this.codigoCupon());
      this.cuponAplicado.set(cupon);
      this.codigoCupon.set(cupon.codigo);
      if (this.totalFinalPago() === 0) this.metodoPago.set(null);
    } catch (error) {
      console.error(error);
      this.cuponAplicado.set(null);
      const mensaje =
        typeof error === 'object' && error !== null && 'message' in error
          ? String(error.message)
          : '';
      this.errorCupon.set(mensaje || 'No se pudo validar el cupón.');
    } finally {
      this.validandoCupon.set(false);
    }
  }

  quitarCupon(): void {
    this.cuponAplicado.set(null);
    this.codigoCupon.set('');
    this.errorCupon.set('');
  }

  private porcentajeDeRecompensa(recompensa: RecompensaCanje): number {
    return recompensa.endsWith('_50') ? 50 : recompensa === 'entrada_100' ? 100 : 30;
  }

  private importeBrutoElegible(recompensa: RecompensaCanje): number {
    if (recompensa.startsWith('entrada_')) {
      const butaca = this.butacas[0];
      return butaca ? this.precioButaca(butaca) : 0;
    }

    const combo = this.carritoService
      .carrito()
      .find((item) => item.producto.categoria === 'Combo' && item.cantidad > 0);

    return combo?.producto.precio ?? 0;
  }

  private importeNetoElegible(recompensa: RecompensaCanje): number {
    const total = this.totalCompra();
    if (total <= 0) return 0;

    const totalConDescuentosPrevios = Math.max(0, total - this.importeDescuento());
    const proporción = totalConDescuentosPrevios / total;

    return Math.round(this.importeBrutoElegible(recompensa) * proporción * 100) / 100;
  }

  importeDescuentoRecompensa(): number {
    const recompensa = this.recompensaSeleccionada();
    if (!recompensa) return 0;

    const importe = this.importeNetoElegible(recompensa);
    return Math.round(importe * this.porcentajeDeRecompensa(recompensa)) / 100;
  }

  puntosNecesarios(recompensa: RecompensaCanje): number {
    return Math.ceil(this.importeDescuentoPreview(recompensa) * 100);
  }

  private importeDescuentoPreview(recompensa: RecompensaCanje): number {
    const importe = this.importeNetoElegible(recompensa);
    return Math.round(importe * this.porcentajeDeRecompensa(recompensa)) / 100;
  }

  puedeCanjear(recompensa: RecompensaCanje): boolean {
    const tieneArticuloElegible = recompensa.startsWith('entrada_')
      ? this.butacas.length > 0
      : this.carritoService
          .carrito()
          .some((item) => item.producto.categoria === 'Combo' && item.cantidad > 0);

    const puntos = this.puntosNecesarios(recompensa);
    return (
      this.esUsuarioRegistrado() &&
      tieneArticuloElegible &&
      puntos > 0 &&
      this.saldoPuntos() >= puntos
    );
  }

  seleccionarRecompensa(recompensa: RecompensaCanje): void {
    if (this.recompensaSeleccionada() === recompensa) {
      this.recompensaSeleccionada.set(null);
      return;
    }

    if (!this.puedeCanjear(recompensa)) return;

    this.recompensaSeleccionada.set(recompensa);
    if (this.totalFinalPago() === 0) this.metodoPago.set(null);
    this.errorCanje.set('');
  }
}
