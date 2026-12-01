import { Service } from '@angular/core';
import { getSupabaseClient } from './supabase-client';
import {
  DatosPropuestaPelicula,
  EstadoPropuestaPelicula,
  PropuestaPelicula,
  PropuestaPendiente,
} from '../models/propuesta-pelicula.model';

interface PropuestaAdminDesdeSupabase {
  id: number;
  usuario_id: string;
  nombre_usuario: string;
  titulo: string;
  descripcion: string;
  motivo: string;
  estado: string;
  creado_en: string;
}

@Service()
export class PropuestaPeliculaService {
  async obtenerPendienteActual(): Promise<PropuestaPendiente | null> {
    const supabase = await getSupabaseClient();
    const {
      data: { user },
      error: errorAuth,
    } = await supabase.auth.getUser();
    if (errorAuth) throw errorAuth;
    if (!user || user.is_anonymous) return null;

    const { data, error } = await supabase
      .from('propuestas_peliculas')
      .select('id, titulo, creado_en')
      .eq('usuario_id', user.id)
      .eq('estado', 'pendiente')
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;

    return { id: data.id, titulo: data.titulo, creadoEn: data.creado_en };
  }

  async enviar(datos: DatosPropuestaPelicula): Promise<void> {
    const supabase = await getSupabaseClient();
    const {
      data: { user },
      error: errorAuth,
    } = await supabase.auth.getUser();
    if (errorAuth) throw errorAuth;
    if (!user || user.is_anonymous) {
      throw new Error('Ingresá con una cuenta registrada para enviar una propuesta.');
    }

    const { error } = await supabase.from('propuestas_peliculas').insert({
      usuario_id: user.id,
      titulo: datos.titulo.trim(),
      descripcion: datos.descripcion.trim(),
      motivo: datos.motivo.trim(),
    });

    if (error?.code === '23505') {
      throw new Error('Ya tenés una propuesta pendiente. Podrás enviar otra cuando sea revisada.');
    }
    if (error) throw error;
  }

  async obtenerTodas(): Promise<PropuestaPelicula[]> {
    const supabase = await getSupabaseClient();
    const { data, error } = await supabase.rpc('obtener_propuestas_admin');

    if (error) throw error;
    return ((data ?? []) as PropuestaAdminDesdeSupabase[]).map((propuesta) => ({
      id: propuesta.id,
      usuarioId: propuesta.usuario_id,
      nombreUsuario: propuesta.nombre_usuario,
      titulo: propuesta.titulo,
      descripcion: propuesta.descripcion,
      motivo: propuesta.motivo,
      estado: propuesta.estado as EstadoPropuestaPelicula,
      creadoEn: propuesta.creado_en,
    }));
  }

  async actualizarEstado(id: number, estado: EstadoPropuestaPelicula): Promise<void> {
    const supabase = await getSupabaseClient();
    const { data, error } = await supabase
      .from('propuestas_peliculas')
      .update({ estado })
      .eq('id', id)
      .select('id')
      .maybeSingle();

    if (error) throw error;
    if (!data) throw new Error('No se encontró la propuesta o no tenés permiso para modificarla.');
  }
}
