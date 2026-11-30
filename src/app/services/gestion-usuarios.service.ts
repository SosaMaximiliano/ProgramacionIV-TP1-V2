import { Service } from '@angular/core';
import { RolUsuario } from '../models/usuario.model';
import { getSupabaseClient } from './supabase-client';

export interface UsuarioAdministrable {
  id: string;
  email: string;
  nombre: string;
  apellido: string;
  rol: RolUsuario;
}

interface UsuarioDesdeSupabase {
  id: string;
  email: string | null;
  nombre: string | null;
  apellido: string | null;
  rol: string;
}

@Service()
export class GestionUsuariosService {
  async listarUsuarios(): Promise<UsuarioAdministrable[]> {
    const supabase = await getSupabaseClient();
    const { data, error } = await supabase.rpc('listar_usuarios_admin');
    if (error) throw error;

    return ((data ?? []) as UsuarioDesdeSupabase[]).map((usuario) => ({
      id: usuario.id,
      email: usuario.email ?? '',
      nombre: usuario.nombre ?? '',
      apellido: usuario.apellido ?? '',
      rol: usuario.rol as RolUsuario,
    }));
  }

  async cambiarRol(usuarioId: string, rol: RolUsuario): Promise<void> {
    const supabase = await getSupabaseClient();
    const { error } = await supabase.rpc('cambiar_rol_usuario', {
      p_usuario_id: usuarioId,
      p_rol: rol,
    });
    if (error) throw error;
  }
}
