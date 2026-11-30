export interface Pelicula {
  id: number;
  nombre: string;
  imagen: string;
  sinopsis: string;
  duracion: number;
  genero: string;
  clasificacionEdad: number;
  fechaEstreno: string;
  estaDisponible: boolean;
  preventaDesde: string | null;
  preventaHasta: string | null;
}
