import { Service } from '@angular/core';
import { getSupabaseClient } from './supabase-client';
import { ComponenteCombo, Producto } from '../models/producto.model';

export interface DatosCombo {
  nombre: string;
  precio: number;
  componentes: ComponenteCombo[];
}

@Service()
export class ProductosService {
  async obtenerProductos(): Promise<Producto[] | []> {
    const supabase = await getSupabaseClient();
    const { data, error } = await supabase.from('productos').select('*').order('id');
    if (error) throw error;
    return (data ?? []) as Producto[];
  }

  async obtenerPorId(id: string): Promise<Producto | null> {
    const supabase = await getSupabaseClient();
    const { data, error } = await supabase.from('productos').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    return data as Producto | null;
  }

  async actualizar(
    id: string,
    cambios: Pick<Producto, 'categoria' | 'nombre' | 'precio'>,
  ): Promise<void> {
    const supabase = await getSupabaseClient();
    const { data, error } = await supabase
      .from('productos')
      .update(cambios)
      .eq('id', id)
      .select('id')
      .maybeSingle();

    if (error) throw error;
    if (!data) throw new Error('No se encontró el producto o no tenés permiso para editarlo.');
  }

  async crear(alta: Pick<Producto, 'categoria' | 'nombre' | 'precio'>): Promise<void> {
    const supabase = await getSupabaseClient();

    const { data, error } = await supabase
      .from('productos')
      .insert({ ...alta, activo: true })
      .select('id')
      .single();

    if (error) throw error;
    if (!data) throw new Error('Supabase no devolvió el producto creado.');
  }

  async obtenerComponentesCombo(comboId: string): Promise<ComponenteCombo[]> {
    const supabase = await getSupabaseClient();
    const { data, error } = await supabase
      .from('combo_componentes')
      .select('producto_id, cantidad')
      .eq('combo_id', comboId)
      .order('producto_id');

    if (error) throw error;

    return (data ?? []).map((componente) => ({
      productoId: componente.producto_id,
      cantidad: Number(componente.cantidad),
    }));
  }

  async obtenerComponentesCombos(comboIds: string[]): Promise<Record<string, ComponenteCombo[]>> {
    if (comboIds.length === 0) return {};

    const supabase = await getSupabaseClient();
    const { data, error } = await supabase
      .from('combo_componentes')
      .select('combo_id, producto_id, cantidad')
      .in('combo_id', comboIds)
      .order('producto_id');

    if (error) throw error;

    return (data ?? []).reduce<Record<string, ComponenteCombo[]>>((porCombo, componente) => {
      const combo = porCombo[componente.combo_id] ?? [];
      combo.push({
        productoId: componente.producto_id,
        cantidad: Number(componente.cantidad),
      });
      porCombo[componente.combo_id] = combo;
      return porCombo;
    }, {});
  }

  async crearCombo(combo: DatosCombo): Promise<string> {
    const supabase = await getSupabaseClient();
    const { data, error } = await supabase.rpc('crear_combo', {
      p_nombre: combo.nombre,
      p_precio: combo.precio,
      p_componentes: combo.componentes.map((componente) => ({
        producto_id: componente.productoId,
        cantidad: componente.cantidad,
      })),
    });

    if (error) throw error;
    if (typeof data !== 'string') throw new Error('Supabase no devolvió el ID del combo creado.');
    return data;
  }

  async actualizarCombo(comboId: string, combo: DatosCombo): Promise<void> {
    const supabase = await getSupabaseClient();
    const { data, error } = await supabase.rpc('actualizar_combo', {
      p_combo_id: comboId,
      p_nombre: combo.nombre,
      p_precio: combo.precio,
      p_componentes: combo.componentes.map((componente) => ({
        producto_id: componente.productoId,
        cantidad: componente.cantidad,
      })),
    });

    if (error) throw error;
    if (data !== comboId) throw new Error('Supabase no confirmó la actualización del combo.');
  }
}
