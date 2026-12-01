import { Entrada } from './../../models/entrada.model';
import { Component, OnDestroy, signal } from '@angular/core';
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
export class ValidarEntradaComponent implements OnDestroy {
  codigo = '';
  entrada = signal<Entrada | null>(null);
  retiroCandy = signal<RetiroCandy | null>(null);
  cargando = signal(false);
  mensaje = signal('');
  validacionExitosa = signal(false);
  private ahora = signal(Date.now());
  private relojIntervalo: ReturnType<typeof setInterval> | null = null;

  constructor(
    private entradaService: EntradaService,
    private ventaService: VentaService,
  ) {}

  estadoHorarioEntrada(
    fecha: string,
    hora: string,
    duracionMinutos: number,
  ): 'temprano' | 'vigente' | 'finalizada' | 'sin_datos' {
    const inicioFuncion = Date.parse(`${fecha}T${hora.slice(0, 8)}-03:00`);
    if (!Number.isFinite(inicioFuncion) || duracionMinutos <= 0) return 'sin_datos';

    const ahora = this.ahora();
    const habilitacion = inicioFuncion - 30 * 60 * 1000;
    const finalizacion = inicioFuncion + duracionMinutos * 60 * 1000;

    if (ahora < habilitacion) return 'temprano';
    if (ahora >= finalizacion) return 'finalizada';
    return 'vigente';
  }

  estadoHorarioDeLaEntrada(entrada: Entrada): 'temprano' | 'vigente' | 'finalizada' | 'sin_datos' {
    const funcion = entrada.funcion;
    const duracion = funcion?.pelicula?.duracion;
    if (!funcion || !duracion) return 'sin_datos';

    return this.estadoHorarioEntrada(funcion.fecha, funcion.hora, duracion);
  }

  async buscarEntrada() {
    this.cargando.set(true);
    this.mensaje.set('');
    this.validacionExitosa.set(false);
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

  ngOnInit(): void {
    // Actualiza la habilitación del botón al entrar en la ventana de 30 minutos
    // y el mensaje al llegar al fin de la función.
    this.relojIntervalo = setInterval(() => this.ahora.set(Date.now()), 10_000);
  }

  ngOnDestroy(): void {
    if (this.relojIntervalo) clearInterval(this.relojIntervalo);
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
      this.mensaje.set(
        entrada.estadoEntrada === 'utilizada'
          ? 'Esta entrada ya fue utilizada en una validación anterior y no puede volver a usarse.'
          : `La entrada no está disponible: estado ${entrada.estadoEntrada}.`,
      );
      return;
    }

    const estadoHorario = this.estadoHorarioDeLaEntrada(entrada);
    if (estadoHorario === 'temprano') {
      this.mensaje.set('El ingreso se habilita 30 minutos antes del comienzo de la función.');
      return;
    }
    if (estadoHorario === 'finalizada') {
      this.mensaje.set('La función ya finalizó. Esta entrada no es válida para ingresar.');
      return;
    }
    if (estadoHorario === 'sin_datos') {
      this.mensaje.set('No se pudo comprobar el horario de la función.');
      return;
    }

    this.cargando.set(true);
    this.mensaje.set('Validando entrada...');

    try {
      // La RPC comprueba venta pagada/cancelada y cambia el estado atómicamente.
      await this.entradaService.validar(entrada.id);

      //Actualizo el estado de la entrada que se muestra en pantalla.
      this.entrada.update((e) => (e ? { ...e, estadoEntrada: 'utilizada' } : null));
      this.validacionExitosa.set(true);
      this.mensaje.set('Entrada validada correctamente. Ingreso autorizado.');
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
