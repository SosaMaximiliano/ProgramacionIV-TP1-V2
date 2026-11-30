import { Service } from '@angular/core';
import { Funcion } from '../models/funcion.model';
import { getSupabaseClient } from './supabase-client';

export type DatosFuncion = Omit<Funcion, 'id' | 'estaCancelada'>;

export interface ResultadoCancelacionFuncion {
  funcion_id: number;
  ventas_canceladas: number;
  entradas_canceladas: number;
  creditos_invitados: {
    venta_id: number;
    destinatario: string;
    codigo: string;
    importe: number;
  }[];
}

@Service()
export class FuncionService {
  //
  async obtenerTodas(): Promise<Funcion[]> {
    const supabase = await getSupabaseClient();
    const { data, error } = await supabase.from('funciones').select('*').order('id');
    if (error) throw error;
    return (data ?? []).map((funcion) => this.mapearFuncion(funcion));
  }

  async obtenerPorId(id: number): Promise<Funcion | undefined> {
    const supabase = await getSupabaseClient();
    const { fecha, hora } = this.ahoraEnArgentina();
    const { data, error } = await supabase
      .from('funciones')
      .select('*')
      .eq('id', id)
      .eq('esta_cancelada', false)
      .or(`fecha.gt.${fecha},and(fecha.eq.${fecha},hora.gt.${hora})`)
      .maybeSingle();

    if (error) throw error;
    if (!data) return undefined;

    return this.mapearFuncion(data);
  }

  async obtenerPorIdPelicula(peliculaId: number): Promise<Funcion[]> {
    const supabase = await getSupabaseClient();
    const { fecha, hora } = this.ahoraEnArgentina();
    const { data, error } = await supabase
      .from('funciones')
      .select('*')
      .eq('pelicula_id', peliculaId)
      .eq('esta_cancelada', false)
      .or(`fecha.gt.${fecha},and(fecha.eq.${fecha},hora.gt.${hora})`)
      .order('fecha')
      .order('hora');
    if (error) throw error;
    return (data ?? []).map((funcion) => this.mapearFuncion(funcion));
  }

  async crear(funcion: DatosFuncion): Promise<void> {
    const supabase = await getSupabaseClient();
    const { error } = await supabase.from('funciones').insert(this.aRegistro(funcion));
    if (error) throw error;
  }

  async actualizar(id: number, funcion: DatosFuncion): Promise<void> {
    const supabase = await getSupabaseClient();
    const { error } = await supabase.from('funciones').update(this.aRegistro(funcion)).eq('id', id);
    if (error) throw error;
  }

  async cancelarPorCine(id: number): Promise<ResultadoCancelacionFuncion> {
    const supabase = await getSupabaseClient();
    const { data, error } = await supabase.rpc('cancelar_funcion_cine', {
      p_funcion_id: id,
    });
    if (error) throw error;
    if (!data) throw new Error('Supabase no devolvió el resultado de la cancelación.');
    return data as ResultadoCancelacionFuncion;
  }

  private aRegistro(funcion: DatosFuncion) {
    return {
      pelicula_id: funcion.peliculaId,
      sala_id: funcion.salaId,
      fecha: funcion.fecha,
      hora: funcion.hora,
      precio_entrada: funcion.precioEntrada,
      idioma: funcion.idioma,
      proyeccion: funcion.proyeccion,
    };
  }

  private ahoraEnArgentina(): { fecha: string; hora: string } {
    const ahora = new Date();
    return {
      fecha: new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'America/Argentina/Buenos_Aires',
      }).format(ahora),
      hora: new Intl.DateTimeFormat('en-GB', {
        timeZone: 'America/Argentina/Buenos_Aires',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      }).format(ahora),
    };
  }

  private mapearFuncion(funcion: any): Funcion {
    // Indicar `Funcion` como tipo de retorno no sirve para manejar las columnas que devuelve
    // Supabase: puedo acceder a las propiedades, pero no tienen el contenido de la tabla.
    // Este mapeo asigna a `peliculaId` y `salaId` los valores de sus columnas correspondientes.
    return {
      id: funcion.id,
      peliculaId: funcion.pelicula_id,
      salaId: funcion.sala_id,
      fecha: funcion.fecha,
      hora: funcion.hora,
      precioEntrada: Number(funcion.precio_entrada),
      idioma: funcion.idioma,
      proyeccion: funcion.proyeccion,
      estaCancelada: Boolean(funcion.esta_cancelada),
    };
  }
}
