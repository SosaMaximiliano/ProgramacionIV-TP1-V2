import { Component, OnInit, signal } from '@angular/core';
import { VentaService } from '../../services/venta.service';
import { CurrencyPipe } from '@angular/common';
import { PuntosService } from '../../services/puntos.service';
import { ResumenPuntos } from '../../models/puntos.model';
import { FormaPago } from '../../models/venta.model';

//Crea un modelo auxiliar a partir de lo que recibe desde el método de VentaService
type ComprasUsuario = Awaited<ReturnType<VentaService['obtenerMisCompras']>>;

@Component({
  imports: [CurrencyPipe],
  selector: 'app-mis-compras-component',
  styleUrl: './mis-compras.component.css',
  templateUrl: './mis-compras.component.html',
})
export class MisComprasComponent implements OnInit {
  misCompras = signal<ComprasUsuario>([]);
  saldoCredito = signal(0);
  cargando = signal(true);
  error = signal('');
  mensajeCancelacion = signal('');
  cancelandoId = signal<number | null>(null);
  compraPendienteCancelar = signal<ComprasUsuario[number] | null>(null);
  errorCancelacionModal = signal('');
  resumenPuntos = signal<ResumenPuntos>({ saldo: 0, movimientos: [] });
  cargandoPuntos = signal(true);
  errorPuntos = signal('');

  constructor(
    private ventaService: VentaService,
    private puntosService: PuntosService,
  ) {}

  ngOnInit(): void {
    void this.cargarCompras();
    void this.cargarPuntos();
  }

  private async cargarPuntos(): Promise<void> {
    this.cargandoPuntos.set(true);
    this.errorPuntos.set('');

    try {
      this.resumenPuntos.set(await this.puntosService.obtenerResumen());
    } catch (error) {
      console.error(error);
      this.errorPuntos.set('No se pudieron cargar tus puntos.');
    } finally {
      this.cargandoPuntos.set(false);
    }
  }

  puntosGanadosPorCompra(ventaId: number): number | null {
    return (
      this.resumenPuntos().movimientos.find(
        (movimiento) => movimiento.ventaId === ventaId && movimiento.tipo === 'compra',
      )?.puntos ?? null
    );
  }

  puntosRevertidosPorCompra(ventaId: number): number {
    const movimiento = this.resumenPuntos().movimientos.find(
      (item) => item.ventaId === ventaId && item.tipo === 'cancelacion',
    );
    return Math.abs(movimiento?.puntos ?? 0);
  }

  nombreFormaPago(formaPago: FormaPago): string {
    switch (formaPago) {
      case FormaPago.Efectivo:
        return 'Efectivo';
      case FormaPago.Debito:
        return 'Tarjeta de débito';
      case FormaPago.Credito:
        return 'Tarjeta de crédito';
      case FormaPago.Transferencia:
        return 'Transferencia';
      case FormaPago.Saldo:
        return 'Crédito disponible';
      default:
        return 'Otro medio de pago';
    }
  }

  private async cargarCompras(): Promise<void> {
    this.cargando.set(true);
    this.error.set('');

    try {
      this.misCompras.set(await this.ventaService.obtenerMisCompras());
      this.saldoCredito.set(await this.ventaService.obtenerSaldoCredito());
    } catch (error) {
      console.error(error);
      this.error.set('No se pudieron cargar tus compras.');
    } finally {
      this.cargando.set(false);
    }
  }

  puedeCancelar(venta: ComprasUsuario[number]): boolean {
    if (!venta.estaPagado || venta.estaCancelada || venta.entradas.length === 0) return false;
    const funcion = venta.entradas[0].funcion;
    if (
      !funcion ||
      venta.entradas.some(
        (entrada) =>
          entrada.funcion?.fecha !== funcion.fecha || entrada.funcion?.hora !== funcion.hora,
      )
    )
      return false;

    // Las funciones del sistema se interpretan en horario de Argentina (UTC-3).
    const inicio = new Date(`${funcion.fecha}T${funcion.hora}-03:00`).getTime();
    return Number.isFinite(inicio) && inicio - Date.now() >= 2 * 60 * 60 * 1000;
  }

  solicitarCancelacion(venta: ComprasUsuario[number]): void {
    if (!this.puedeCancelar(venta) || this.cancelandoId() !== null) return;

    this.mensajeCancelacion.set('');
    this.errorCancelacionModal.set('');
    this.compraPendienteCancelar.set(venta);
  }

  cerrarModalCancelacion(): void {
    if (this.cancelandoId() !== null) return;
    this.compraPendienteCancelar.set(null);
    this.errorCancelacionModal.set('');
  }

  async confirmarCancelacion(): Promise<void> {
    const venta = this.compraPendienteCancelar();
    if (!venta || !this.puedeCancelar(venta) || this.cancelandoId() !== null) return;

    this.cancelandoId.set(venta.id);
    this.errorCancelacionModal.set('');
    try {
      const resultado = await this.ventaService.cancelarCompra(venta.id);
      this.saldoCredito.set(resultado.saldoCredito);
      this.mensajeCancelacion.set(
        `Compra cancelada. Se acreditaron ${resultado.creditoAcreditado.toLocaleString('es-AR', { style: 'currency', currency: 'ARS' })}.`,
      );
      this.compraPendienteCancelar.set(null);
      this.misCompras.set(await this.ventaService.obtenerMisCompras());
      await this.cargarPuntos();
    } catch (error) {
      console.error(error);
      this.errorCancelacionModal.set(
        typeof error === 'object' && error !== null && 'message' in error
          ? String(error.message)
          : 'No se pudo cancelar la compra. Intentá nuevamente.',
      );
    } finally {
      this.cancelandoId.set(null);
    }
  }
}
