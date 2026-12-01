export interface PropuestaPendiente {
  id: number;
  titulo: string;
  creadoEn: string;
}

export interface DatosPropuestaPelicula {
  titulo: string;
  descripcion: string;
  motivo: string;
}

export type EstadoPropuestaPelicula = 'pendiente' | 'aceptada' | 'rechazada';

export interface PropuestaPelicula extends DatosPropuestaPelicula {
  id: number;
  usuarioId: string;
  nombreUsuario: string;
  estado: EstadoPropuestaPelicula;
  creadoEn: string;
}
