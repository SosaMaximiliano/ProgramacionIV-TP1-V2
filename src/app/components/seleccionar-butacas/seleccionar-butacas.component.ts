import { PeliculaService } from './../../services/pelicula.service';
import { SupabaseService } from './../../services/supabase.service';
import { Component, computed, signal, OnDestroy } from '@angular/core';
import { Butaca, FilaButacas } from '../../models/butaca.model';
import { ButacaService } from '../../services/butaca.service';
import { ButacaFuncionService } from '../../services/butaca-funcion.service';
import { Sala } from '../../models/sala.model';
import { SalaService } from '../../services/sala.service';
import { Funcion } from '../../models/funcion.model';
import { FuncionService } from '../../services/funcion.service';
import { ActivatedRoute, Router } from '@angular/router';
import { CurrencyPipe } from '@angular/common';
import { ValidacionesService } from '../../services/validaciones.service';
import { ReactiveFormsModule, FormGroup, FormControl, Validators } from '@angular/forms';
import { getSupabaseClient } from '../../services/supabase-client';
@Component({
  imports: [CurrencyPipe, ReactiveFormsModule],
  selector: 'app-seleccionar-butacas-component',
  styleUrl: './seleccionar-butacas.component.css',
  templateUrl: './seleccionar-butacas.component.html',
})
export class SeleccionarButacasComponent implements OnDestroy {
  funcionId!: number;
  funcion?: Funcion;
  filasButacas = signal<FilaButacas[]>([]);
  sala?: Sala;
  butacasOcupadas = signal<number[]>([]);
  butacasSeleccionadas = signal<Butaca[]>([]);
  peliculaId!: number;
  nombrePelicula: string | undefined = '';
  preventaDesde: string | null = null;
  preventaHasta: string | null = null;
  errorCarga = '';
  mostrarResumen = signal(false);
  mostrarModalEdad = signal(false);
  totalSeleccionado = computed(() =>
    this.butacasSeleccionadas().reduce((total, butaca) => total + this.precioButaca(butaca), 0),
  );
  mensajeAcceso = signal('');
  edadMinima = signal(0);
  noCumpleEdadMinima = signal<boolean | null>(null);
  formularioEdad = new FormGroup({
    fechaNacimiento: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });
  private canalEntradas: ReturnType<
    Awaited<ReturnType<typeof getSupabaseClient>>['channel']
  > | null = null;

  private supabaseRealtime?: Awaited<ReturnType<typeof getSupabaseClient>>;
  private intervaloOcupacion: ReturnType<typeof setInterval> | null = null;
  private butacasAvisadas = new Set<number>();

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private funcionService: FuncionService,
    private salaService: SalaService,
    private butacaService: ButacaService,
    private butacaFuncionService: ButacaFuncionService,
    private peliculaService: PeliculaService,
    private supabaseService: SupabaseService,
    private validacionesService: ValidacionesService,
  ) {}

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

  async ngOnInit(): Promise<void> {
    await this.cargarDatos();
  }
  private async cargarDatos(): Promise<void> {
    //Obtengo el id de la función desde URL
    this.funcionId = Number(this.route.snapshot.paramMap.get('id'));

    try {
      this.funcion = await this.funcionService.obtenerPorId(this.funcionId);
      await this.suscribirCambiosDeOcupacion();
      if (!this.funcion) {
        this.errorCarga = 'No encontramos esa función.';
        return;
      }

      //Obtengo el id de la película.
      this.peliculaId = this.funcion.peliculaId;

      //Obtengo la sala a partir de la función.
      this.sala = await this.salaService.obtenerPorId(this.funcion.salaId);
      if (!this.sala) {
        this.errorCarga = 'No encontramos la sala de esta función.';
        return;
      }

      //Las butacas se generan con la distribución configurada para la sala.
      this.filasButacas.set(this.butacaService.obtenerButacasDeSala(this.sala));

      //La ocupación se vuelve a consultar en Supabase durante la selección.
      this.butacasOcupadas.set(
        await this.butacaFuncionService.obtenerButacasOcupadas(this.funcionId, this.filasButacas()),
      );
      this.intervaloOcupacion = setInterval(() => {
        void this.actualizarOcupacion().catch((error) =>
          console.error('No se pudo actualizar la ocupación de butacas:', error),
        );
      }, 1000);

      const pelicula = await this.peliculaService.obtenerPorId(this.peliculaId);
      this.preventaDesde = pelicula?.preventaDesde ?? null;
      this.preventaHasta = pelicula?.preventaHasta ?? null;
      this.nombrePelicula = pelicula?.nombre;
      this.edadMinima.set(pelicula?.clasificacionEdad ?? 0);
    } catch {
      this.errorCarga = 'No pudimos cargar la función. Revisá la conexión con Supabase.';
    }
  }

  estaOcupada(butacaId: number): boolean {
    return this.butacasOcupadas().includes(butacaId);
  }

  seleccionarButaca(butaca: Butaca) {
    if (this.estaOcupada(butaca.id)) return;

    this.butacasSeleccionadas.update((s) => {
      const yaSeleccionada = s.some((b) => b.id === butaca.id);
      return yaSeleccionada ? s.filter((b) => b.id !== butaca.id) : [...s, butaca];
    });
  }

  estaSeleccionada(butacaId: number): boolean {
    return this.butacasSeleccionadas().some((b) => b.id === butacaId);
  }

  mostrarOcultarResumen() {
    if (!this.mostrarResumen() && this.butacasSeleccionadas().length === 0) return;
    this.mostrarResumen.set(!this.mostrarResumen());
  }
  haySesionActiva(): boolean {
    const usuario = this.supabaseService.usuarioActual();
    return usuario !== null && !usuario.is_anonymous;
  }

  //Método que guarda los datos que se mandan a compra
  private datosCompra() {
    return {
      funcion: this.funcion,
      nombrePelicula: this.nombrePelicula,
      butacas: this.butacasSeleccionadas(),
      total: this.totalSeleccionado(),
      preventaDesde: this.preventaDesde,
      preventaHasta: this.preventaHasta,
    };
  }

  //Si no ingresó al principio
  async irAIngresar(): Promise<void> {
    this.mensajeAcceso.set('');
    if (!this.funcion || this.butacasSeleccionadas().length === 0) return;
    if (!(await this.verificarDisponibilidadSeleccion())) return;

    this.router.navigate(['/login'], {
      state: { datosCompra: this.datosCompra() },
    });
  }

  //Envia los datos a compra
  async continuarCompra(): Promise<void> {
    this.mensajeAcceso.set('');

    if (!this.funcion || this.butacasSeleccionadas().length === 0) return;
    if (!(await this.verificarDisponibilidadSeleccion())) return;

    if (this.edadMinima() > 0) {
      const usuario = this.supabaseService.usuarioActual();
      const fechaNacimiento = usuario?.user_metadata?.['fecha_nacimiento'];

      if (typeof fechaNacimiento !== 'string') {
        this.mensajeAcceso.set('No encontramos tu fecha de nacimiento para validar la edad.');
        return;
      }

      const requiereAcompanante = await this.validarEdad(fechaNacimiento);

      if (requiereAcompanante === null) {
        this.mensajeAcceso.set('No pudimos validar tu edad. No podemos continuar.');
        return;
      }

      this.noCumpleEdadMinima.set(requiereAcompanante);

      if (requiereAcompanante) {
        this.mostrarModalEdad.set(true);
        return;
      }
    }

    this.navegarACompra();
  }

  private navegarACompra(): void {
    this.router.navigate(['/compra'], {
      state: { datosCompra: this.datosCompra() },
    });
  }
  //Si sigue como invitado
  async seguirComoInvitado(): Promise<void> {
    this.mensajeAcceso.set('');
    if (!this.funcion || this.butacasSeleccionadas().length === 0) return;
    if (!(await this.verificarDisponibilidadSeleccion())) return;

    if (this.edadMinima() > 0) {
      const control = this.formularioEdad.controls.fechaNacimiento;
      control.markAsTouched();

      if (control.invalid) return;

      const requiereAcompanante = await this.validarEdad(control.value);

      if (requiereAcompanante === null) {
        this.mensajeAcceso.set('No pudimos validar la fecha de nacimiento.');
        return;
      }

      this.noCumpleEdadMinima.set(requiereAcompanante);

      if (requiereAcompanante) {
        this.mostrarModalEdad.set(true);
        return;
      }
    }

    try {
      if (!this.supabaseService.usuarioActual()) {
        await this.supabaseService.iniciarSesionInvitado();
      }

      this.navegarACompra();
    } catch (error) {
      console.error(error);
      this.mensajeAcceso.set('No se pudo iniciar la compra como invitado. Intentá de nuevo.');
    }
  }

  cancelarContinuacionEdad(): void {
    this.mostrarModalEdad.set(false);
    this.noCumpleEdadMinima.set(null);
    this.router.navigateByUrl('/cartelera');
  }

  async confirmarAcompanamiento(): Promise<void> {
    this.mostrarModalEdad.set(false);
    this.noCumpleEdadMinima.set(false);

    try {
      if (!(await this.verificarDisponibilidadSeleccion())) return;
      if (!this.supabaseService.usuarioActual()) {
        await this.supabaseService.iniciarSesionInvitado();
      }

      this.navegarACompra();
    } catch (error) {
      console.error(error);
      this.mensajeAcceso.set('No se pudo continuar con la compra.');
    }
  }

  private async validarEdad(fechaNacimiento: string): Promise<boolean | null> {
    const edadMinima = this.edadMinima();

    if (edadMinima === 0) return false;
    if (!fechaNacimiento) return null;

    return this.validacionesService.requiereAcompanante(fechaNacimiento, edadMinima);
  }

  private async verificarDisponibilidadSeleccion(): Promise<boolean> {
    try {
      return await this.actualizarOcupacion();
    } catch (error) {
      console.error('No se pudo verificar la ocupación antes de continuar:', error);
      this.mensajeAcceso.set('No pudimos verificar las butacas. Intentá de nuevo.');
      return false;
    }
  }

  private async actualizarOcupacion(): Promise<boolean> {
    if (!this.filasButacas().length) return false;

    const ocupadas = await this.butacaFuncionService.obtenerButacasOcupadas(
      this.funcionId,
      this.filasButacas(),
    );
    this.butacasOcupadas.set(ocupadas);

    // Conserva el aviso mientras alguna butaca que lo originó siga ocupada.
    // Cuando vuelve a estar libre, elimina el aviso del mapa.
    for (const butacaId of this.butacasAvisadas) {
      if (!ocupadas.includes(butacaId)) this.butacasAvisadas.delete(butacaId);
    }

    const butacasTomadas = this.butacasSeleccionadas().filter((butaca) =>
      ocupadas.includes(butaca.id),
    );

    if (butacasTomadas.length > 0) {
      butacasTomadas.forEach((butaca) => this.butacasAvisadas.add(butaca.id));
      this.butacasSeleccionadas.update((seleccionadas) =>
        seleccionadas.filter((butaca) => !ocupadas.includes(butaca.id)),
      );
    }

    const mensajeEsDeOcupacion = this.mensajeAcceso().startsWith('La butaca ');
    if (this.butacasAvisadas.size > 0) {
      const idsAvisados = [...this.butacasAvisadas];
      const nombres = this.filasButacas()
        .flatMap((fila) => fila.bloques.flat())
        .filter((butaca) => idsAvisados.includes(butaca.id))
        .map((butaca) => `${butaca.fila}${butaca.numero}`)
        .join(', ');
      this.mensajeAcceso.set(
        `La butaca ${nombres} ya fue seleccionada por otra persona y se quitó de tu selección.`,
      );
    } else if (mensajeEsDeOcupacion) {
      this.mensajeAcceso.set('');
    }

    if (butacasTomadas.length > 0) return false;

    return this.butacasSeleccionadas().length > 0;
  }

  private async suscribirCambiosDeOcupacion(): Promise<void> {
    const supabase = await getSupabaseClient();
    this.supabaseRealtime = supabase;

    this.canalEntradas = supabase
      .channel(`ocupacion-funcion-${this.funcionId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'entradas',
          filter: `funcion_id=eq.${this.funcionId}`,
        },
        async () => {
          try {
            await this.actualizarOcupacion();
          } catch (error) {
            console.error('No se pudo actualizar la ocupación de butacas:', error);
          }
        },
      )
      .subscribe();
  }
  async ngOnDestroy(): Promise<void> {
    if (this.intervaloOcupacion) {
      clearInterval(this.intervaloOcupacion);
      this.intervaloOcupacion = null;
    }

    if (this.canalEntradas && this.supabaseRealtime) {
      await this.supabaseRealtime.removeChannel(this.canalEntradas);
    }
  }
}
