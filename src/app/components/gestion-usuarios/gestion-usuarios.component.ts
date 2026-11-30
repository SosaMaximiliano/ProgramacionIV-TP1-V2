import { Component, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RolUsuario } from '../../models/usuario.model';
import {
  GestionUsuariosService,
  UsuarioAdministrable,
} from '../../services/gestion-usuarios.service';

interface UsuarioEnPantalla extends UsuarioAdministrable {
  rolNuevo: RolUsuario;
}

@Component({
  imports: [FormsModule],
  selector: 'app-gestion-usuarios',
  templateUrl: './gestion-usuarios.component.html',
  styleUrl: './gestion-usuarios.component.css',
})
export class GestionUsuariosComponent implements OnInit {
  readonly roles: RolUsuario[] = ['usuario', 'empleado', 'administrador'];
  usuarios = signal<UsuarioEnPantalla[]>([]);
  cargando = signal(true);
  guardandoId = signal<string | null>(null);
  error = signal('');
  mensaje = signal('');

  constructor(private gestionUsuariosService: GestionUsuariosService) {}

  ngOnInit(): void {
    void this.cargarUsuarios();
  }

  async cargarUsuarios(): Promise<void> {
    this.cargando.set(true);
    this.error.set('');
    try {
      const usuarios = await this.gestionUsuariosService.listarUsuarios();
      this.usuarios.set(usuarios.map((usuario) => ({ ...usuario, rolNuevo: usuario.rol })));
    } catch (error) {
      console.error('No se pudieron cargar los usuarios', error);
      this.error.set('No se pudieron cargar los usuarios. Revisá las funciones SQL y los permisos de Supabase.');
    } finally {
      this.cargando.set(false);
    }
  }

  async guardarRol(usuario: UsuarioEnPantalla): Promise<void> {
    if (usuario.rolNuevo === usuario.rol || this.guardandoId()) return;
    this.guardandoId.set(usuario.id);
    this.error.set('');
    this.mensaje.set('');
    try {
      await this.gestionUsuariosService.cambiarRol(usuario.id, usuario.rolNuevo);
      this.usuarios.update((lista) =>
        lista.map((actual) =>
          actual.id === usuario.id ? { ...actual, rol: usuario.rolNuevo } : actual,
        ),
      );
      this.mensaje.set(`Se actualizó el rol de ${usuario.email}.`);
    } catch (error) {
      console.error('No se pudo cambiar el rol', error);
      this.error.set(error instanceof Error ? error.message : 'No se pudo cambiar el rol.');
      this.usuarios.update((lista) =>
        lista.map((actual) =>
          actual.id === usuario.id ? { ...actual, rolNuevo: actual.rol } : actual,
        ),
      );
    } finally {
      this.guardandoId.set(null);
    }
  }
}
