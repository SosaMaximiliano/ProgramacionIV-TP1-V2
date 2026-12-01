import { SupabaseService } from './../../services/supabase.service';
import { DatosRegistro, Usuario } from './../../models/usuario.model';
import { Component, inject, signal } from '@angular/core';
import {
  ReactiveFormsModule,
  FormBuilder,
  FormGroup,
  FormsModule,
  Validators,
} from '@angular/forms';
import { RouterLink, Router } from '@angular/router';

@Component({
  imports: [ReactiveFormsModule, FormsModule, RouterLink],
  selector: 'app-registro-component',
  styleUrl: './registro.component.css',
  templateUrl: './registro.component.html',
})
export class RegistroComponent {
  datosRegistro = {
    correo: '',
    nombre: '',
    apellido: '',
    fechaNacimiento: '',
    tipoSangre: '',
    colorOjos: '',
    diasVacaciones: 0,
  };
  password = '';
  repetirPassword = '';
  mensaje = signal('');
  registroCompletado = signal<boolean>(false);
  procesando = signal(false);

  private fb = inject(FormBuilder);

  constructor(
    private supabaseService: SupabaseService,
    private router: Router,
  ) {}

  formRegistro: FormGroup = this.fb.group({
    nombre: ['', [Validators.required, Validators.minLength(2)]],
    apellido: ['', [Validators.required, Validators.minLength(2)]],
    correo: ['', [Validators.required, Validators.email]],
    fechaNacimiento: ['', [Validators.required]],
    tipoSangre: ['', [Validators.required]],
    colorOjos: ['', [Validators.required]],
    diasVacaciones: ['', [Validators.required, Validators.min(0), Validators.max(365)]],
    password: ['', [Validators.required, Validators.minLength(8)]],
    repetirPassword: ['', [Validators.required, Validators.minLength(8)]],
  });

  esCampoInvalido(nombreCampo: string): boolean {
    const campo = this.formRegistro.get(nombreCampo);
    return !!(campo && campo.invalid && (campo.dirty || campo.touched));
  }

  private moverValoresControl() {
    this.datosRegistro.nombre = this.formRegistro.get('nombre')?.value;
    this.datosRegistro.apellido = this.formRegistro.get('apellido')?.value;
    this.datosRegistro.correo = this.formRegistro.get('correo')?.value;
    this.datosRegistro.fechaNacimiento = this.formRegistro.get('fechaNacimiento')?.value;
    this.datosRegistro.tipoSangre = this.formRegistro.get('tipoSangre')?.value;
    this.datosRegistro.colorOjos = this.formRegistro.get('colorOjos')?.value;
    this.datosRegistro.diasVacaciones = this.formRegistro.get('diasVacaciones')?.value;
    this.password = this.formRegistro.get('password')?.value;
    this.repetirPassword = this.formRegistro.get('repetirPassword')?.value;
  }

  async registrarse() {
    this.mensaje.set('');
    this.registroCompletado.set(false);
    this.moverValoresControl();

    if (this.password !== this.repetirPassword) {
      this.mensaje.set('Las contraseñas no coinciden.');
      return;
    }

    this.procesando.set(true);

    try {
      const datos: DatosRegistro = { ...this.datosRegistro, password: this.password };
      const sesionIniciada = await this.supabaseService.registrarse(datos);

      if (sesionIniciada) {
        this.registroCompletado.set(true);
        this.mensaje.set('Cuenta creada correctamente.');
        await this.router.navigateByUrl('/inicio');
      } else {
        this.registroCompletado.set(true);
        this.mensaje.set(
          'La cuenta fue creada. Revisá tu correo para confirmar la dirección antes de iniciar sesión.',
        );
      }
    } catch (error) {
      console.error(error);
      this.mensaje.set(this.mensajeErrorRegistro(error));
    } finally {
      this.procesando.set(false);
    }
  }

  private mensajeErrorRegistro(error: unknown): string {
    const mensaje =
      typeof error === 'object' && error !== null && 'message' in error
        ? String(error.message)
        : '';

    if (/user already registered|already registered|user_already_exists/i.test(mensaje)) {
      return 'Ya existe una cuenta con ese correo. Iniciá sesión o registrate con otra dirección.';
    }

    if (/password/i.test(mensaje)) {
      return 'La contraseña no cumple los requisitos de seguridad. Usá al menos 8 caracteres.';
    }

    if (/email|e-mail/i.test(mensaje)) {
      return 'No se pudo registrar ese correo. Verificá que esté escrito correctamente e intentá de nuevo.';
    }

    if (/fetch|network|timeout|failed to send/i.test(mensaje)) {
      return 'No pudimos conectar con el servicio de registro. Revisá tu conexión e intentá de nuevo.';
    }

    return mensaje
      ? `No se pudo completar el registro: ${mensaje}`
      : 'No se pudo completar el registro. Intentá nuevamente.';
  }
}
