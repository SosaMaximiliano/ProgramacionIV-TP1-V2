import { Entrada } from './../../models/entrada.model';
import { Component, signal } from '@angular/core';
import { EntradaService } from '../../services/entrada.service';
import { CurrencyPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { VentaService } from '../../services/venta.service';
import { RetiroCandy } from '../../models/venta.model';

@Component({
  imports: [CurrencyPipe, FormsModule],
  selector: 'app-validar-entrada.component',
  styleUrl: './validar-entrada.component.css',
  templateUrl: './validar-entrada.component.html',
})
export class ValidarEntradaComponent {
  codigo = '';
  entrada = signal<Entrada | null>(null);
  retiroCandy = signal<RetiroCandy | null>(null);
  cargando = signal(false);
  mensaje = signal('');

  constructor(
    private entradaService: EntradaService,
    private ventaService: VentaService,
  ) {}

  horarioHabilitado(fecha: string, hora: string): boolean {
    const inicioFuncion = Date.parse(`${fecha}T${hora.slice(0, 8)}-03:00`);
    return Number.isFinite(inicioFuncion) && Date.now() >= inicioFuncion;
  }

  async buscarEntrada() {
    this.cargando.set(true);
    this.mensaje.set('');
    this.entrada.set(null);
    this.retiroCandy.set(null);
    const codigo = this.codigo;

    try {
      const entrada = await this.entradaService.obtenerPorCodigo(codigo);
      if (entrada) {
        this.entrada.set(entrada);
      } else {
        const retiro = await this.ventaService.obtenerRetiroCandy(codigo);
        this.retiroCandy.set(retiro);

        if (!retiro) {
          this.mensaje.set('No encontramos una entrada ni un retiro de Candy Bar con ese código.');
        } else if (!retiro.estaPagado || retiro.estaCancelada) {
          this.mensaje.set('La compra no está pagada o fue cancelada; no se pueden entregar los productos.');
        } else if (retiro.retirado) {
          this.mensaje.set('Los productos de esta compra ya fueron retirados.');
        } else {
          this.mensaje.set('Compra encontrada. El Candy Bar está pendiente de entrega.');
        }
      }
    } catch (error) {
      console.error(error);
      this.mensaje.set('No se pudo consultar el código. Revisá la conexión y la configuración del retiro.');
    } finally {
      this.cargando.set(false);
    }
  }

  async retirarCandy(): Promise<void> {
    const retiro = this.retiroCandy();
    if (!retiro || retiro.retirado || retiro.estaCancelada || !retiro.estaPagado) return;

    this.cargando.set(true);
    this.mensaje.set('Registrando el retiro…');
    try {
      await this.ventaService.validarRetiroCandy(retiro.codigo);
      this.retiroCandy.update((actual) =>
        actual ? { ...actual, retirado: true, retiradoEn: new Date().toISOString() } : null,
      );
      this.mensaje.set('Retiro de Candy Bar registrado. El código ya no se puede reutilizar.');
    } catch (error) {
      console.error(error);
      this.mensaje.set(
        typeof error === 'object' && error !== null && 'message' in error
          ? String(error.message)
          : 'No se pudo registrar el retiro.',
      );
    } finally {
      this.cargando.set(false);
    }
  }

  async validarEntrada() {
    const entrada = this.entrada();
    this.cargando.set(false);

    if (!entrada) {
      this.mensaje.set('La entrada no existe.');
      return;
    }

    if (entrada.estadoEntrada !== 'emitida') {
      this.mensaje.set(`La entrada ya fué ${entrada.estadoEntrada}.`);
      return;
    }

    this.cargando.set(true);
    this.mensaje.set('Validando entrada...');

    try {
      const venta = await this.ventaService.obtenerUna(entrada.ventaId);

      if (!venta) {
        this.mensaje.set('No se encontró una venta asociada.');
        return;
      }
      if (venta.estaCancelada || !venta.estaPagado) {
        this.mensaje.set('La venta fué cancelada o no está paga.');
        this.cargando.set(false);
        return;
      }

      //Actualizo el estado de la entrada en la base
      await this.entradaService.validar(entrada.id);

      //Actualizo el estado de la entrada que se muestra en pantalla.
      this.entrada.update((e) => (e ? { ...e, estadoEntrada: 'utilizada' } : null));
    } catch (error) {
      console.error(error);
      this.mensaje.set(
        typeof error === 'object' && error !== null && 'message' in error
          ? String(error.message)
          : 'No se pudo validar la entrada.',
      );
    } finally {
      this.cargando.set(false);
    }
  }
}
