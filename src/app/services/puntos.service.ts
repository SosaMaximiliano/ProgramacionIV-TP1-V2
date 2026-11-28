import { Service } from '@angular/core';
import { getSupabaseClient } from './supabase-client';
import { ResumenPuntos } from '../models/puntos.model';
import { AuthError } from '@supabase/supabase-js';

@Service()
export class PuntosService {
  async obtenerResumen(): Promise<ResumenPuntos> {
    const supabase = await getSupabaseClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError) throw authError;
    if (!user || user.is_anonymous) {
      return { saldo: 0, movimientos: [] };
    }

    const [saldoResultado, movimientosResultado] = await Promise.all([
      supabase.from('puntos_clientes').select('saldo').eq('usuario_id', user.id).maybeSingle(),
      supabase
        .from('movimientos_puntos')
        .select('id, venta_id, puntos, tipo, creado_en')
        .eq('usuario_id', user.id)
        .order('creado_en', { ascending: false }),
    ]);

    if (saldoResultado.error) throw saldoResultado.error;
    if (movimientosResultado.error) throw movimientosResultado.error;

    return {
      saldo: Number(saldoResultado.data?.saldo ?? 0),
      movimientos: (movimientosResultado.data ?? []).map((movimiento) => ({
        id: movimiento.id,
        ventaId: movimiento.venta_id,
        puntos: Number(movimiento.puntos),
        tipo: movimiento.tipo,
        creadoEn: movimiento.creado_en,
      })),
    };
  }
}
