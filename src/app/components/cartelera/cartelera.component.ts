import { PeliculaService } from './../../services/pelicula.service';
import { PeliculaComponent } from '../pelicula/pelicula.component';
import { Component, signal, computed, inject } from '@angular/core';
import { Pelicula } from './../../models/pelicula.model';
import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { SupabaseService } from '../../services/supabase.service';
import { PropuestaPeliculaService } from '../../services/propuesta-pelicula.service';
import { PropuestaPendiente } from '../../models/propuesta-pelicula.model';

@Component({
  imports: [PeliculaComponent, FormsModule, RouterLink],
  selector: 'app-cartelera-component',
  styleUrl: './cartelera.component.css',
  templateUrl: './cartelera.component.html',
})
export class CarteleraComponent {
  peliculasObtenidas = signal<Pelicula[]>([]);
  busqueda = signal('');
  cargando = signal(true);
  errorCarga = signal('');
  generoSeleccionado = signal('');
  propuesta = { titulo: '', descripcion: '', motivo: '' };
  propuestaPendiente = signal<PropuestaPendiente | null>(null);
  cargandoPropuesta = signal(false);
  enviandoPropuesta = signal(false);
  errorPropuesta = signal('');
  mensajePropuesta = signal('');
  private readonly supabaseService = inject(SupabaseService);
  esUsuarioRegistrado = computed(() => {
    const usuario = this.supabaseService.usuarioActual();
    return Boolean(usuario && !usuario.is_anonymous);
  });

  peliculasFiltradas = computed(() => {
    const texto = this.busqueda().trim().toLocaleLowerCase();
    const genero = this.generoSeleccionado().toLocaleLowerCase();

    return this.peliculasObtenidas().filter((pelicula) => {
      const coincideBusqueda =
        pelicula.nombre.toLocaleLowerCase().includes(texto) ||
        pelicula.genero.toLocaleLowerCase().includes(texto);

      const coincideGenero = !genero || pelicula.genero.toLocaleLowerCase() === genero;

      return coincideBusqueda && coincideGenero;
    });
  });

  constructor(
    private readonly peliculaService: PeliculaService,
    private readonly propuestaPeliculaService: PropuestaPeliculaService,
    private router: Router,
  ) {}

  async ngOnInit(): Promise<void> {
    try {
      const peliculas = await this.peliculaService.obtenerTodas();
      const peliculasDisponibles = peliculas.filter((p) => p.estaDisponible);
      this.peliculasObtenidas.set(peliculasDisponibles);
    } catch {
      this.errorCarga.set('No pudimos cargar la cartelera.');
    } finally {
      this.cargando.set(false);
    }

    if (this.esUsuarioRegistrado()) {
      void this.cargarPropuestaPendiente();
    }
  }

  private async cargarPropuestaPendiente(): Promise<void> {
    this.cargandoPropuesta.set(true);
    try {
      this.propuestaPendiente.set(await this.propuestaPeliculaService.obtenerPendienteActual());
    } catch (error) {
      console.error('No se pudo consultar la propuesta pendiente', error);
      this.errorPropuesta.set('No se pudo comprobar si ya tenés una propuesta pendiente.');
    } finally {
      this.cargandoPropuesta.set(false);
    }
  }

  async enviarPropuesta(): Promise<void> {
    this.errorPropuesta.set('');
    this.mensajePropuesta.set('');
    if (!this.propuesta.titulo.trim() || !this.propuesta.descripcion.trim() || !this.propuesta.motivo.trim()) {
      this.errorPropuesta.set('Completá el título, la descripción y el motivo de la propuesta.');
      return;
    }

    this.enviandoPropuesta.set(true);
    try {
      await this.propuestaPeliculaService.enviar(this.propuesta);
      this.propuestaPendiente.set({
        id: 0,
        titulo: this.propuesta.titulo.trim(),
        creadoEn: new Date().toISOString(),
      });
      this.propuesta = { titulo: '', descripcion: '', motivo: '' };
      this.mensajePropuesta.set('Tu propuesta fue enviada y quedó pendiente de revisión.');
    } catch (error) {
      console.error('No se pudo enviar la propuesta', error);
      this.errorPropuesta.set(
        error instanceof Error ? error.message : 'No se pudo enviar la propuesta. Intentá nuevamente.',
      );
    } finally {
      this.enviandoPropuesta.set(false);
    }
  }

  peliculaRecibida(pelicula: Pelicula) {
    this.router.navigate(['/detalle', pelicula.id]);
  }

  generos = computed(() =>
    [...new Set(this.peliculasObtenidas().map((pelicula) => pelicula.genero))]
      .filter(Boolean)
      .sort(),
  );
}
