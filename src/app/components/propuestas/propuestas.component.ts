import { Component, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  EstadoPropuestaPelicula,
  PropuestaPelicula,
} from '../../models/propuesta-pelicula.model';
import { PropuestaPeliculaService } from '../../services/propuesta-pelicula.service';

interface PropuestaEnPantalla extends PropuestaPelicula {
  estadoNuevo: EstadoPropuestaPelicula;
}

@Component({
  imports: [FormsModule],
  selector: 'app-propuestas.component',
  styleUrl: './propuestas.component.css',
  templateUrl: './propuestas.component.html',
})
export class PropuestasComponent implements OnInit {
  propuestas = signal<PropuestaEnPantalla[]>([]);
  cargando = signal(true);
  guardandoId = signal<number | null>(null);
  error = signal('');
  mensaje = signal('');
  readonly estados: EstadoPropuestaPelicula[] = ['pendiente', 'aceptada', 'rechazada'];

  constructor(private propuestaPeliculaService: PropuestaPeliculaService) {}

  ngOnInit(): void {
    void this.cargarPropuestas();
  }

  async cargarPropuestas(): Promise<void> {
    this.cargando.set(true);
    this.error.set('');
    try {
      const propuestas = await this.propuestaPeliculaService.obtenerTodas();
      this.propuestas.set(propuestas.map((propuesta) => ({ ...propuesta, estadoNuevo: propuesta.estado })));
    } catch (error) {
      console.error('No se pudieron cargar las propuestas', error);
      this.error.set('No se pudieron cargar las propuestas. Revisá los permisos de Supabase.');
    } finally {
      this.cargando.set(false);
    }
  }

  async guardarEstado(propuesta: PropuestaEnPantalla): Promise<void> {
    if (propuesta.estado === propuesta.estadoNuevo || this.guardandoId() !== null) return;

    this.guardandoId.set(propuesta.id);
    this.error.set('');
    this.mensaje.set('');
    try {
      await this.propuestaPeliculaService.actualizarEstado(propuesta.id, propuesta.estadoNuevo);
      this.propuestas.update((lista) =>
        lista.map((actual) =>
          actual.id === propuesta.id ? { ...actual, estado: propuesta.estadoNuevo } : actual,
        ),
      );
      this.mensaje.set(`Estado actualizado para “${propuesta.titulo}”.`);
    } catch (error) {
      console.error('No se pudo actualizar el estado de la propuesta', error);
      this.error.set(
        error instanceof Error ? error.message : 'No se pudo actualizar el estado de la propuesta.',
      );
      this.propuestas.update((lista) =>
        lista.map((actual) =>
          actual.id === propuesta.id ? { ...actual, estadoNuevo: actual.estado } : actual,
        ),
      );
    } finally {
      this.guardandoId.set(null);
    }
  }

  fechaLegible(fecha: string): string {
    return new Date(fecha).toLocaleDateString('es-AR');
  }
}
