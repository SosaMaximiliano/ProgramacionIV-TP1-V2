import { CurrencyPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import {
  FormArray,
  FormBuilder,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { ComponenteCombo, ComponenteComboDetalle, Producto } from '../../models/producto.model';
import { ProductosService } from '../../services/productos.service';

type ComponenteComboForm = FormGroup<{
  productoId: FormControl<string>;
  cantidad: FormControl<number>;
}>;

@Component({
  imports: [ReactiveFormsModule, CurrencyPipe],
  selector: 'app-productos.component',
  styleUrl: './productos.component.css',
  templateUrl: './productos.component.html',
})
export class ProductosComponent {
  productos = signal<Producto[]>([]);
  composicionCombos = signal<Record<string, ComponenteComboDetalle[]>>({});
  productoEditable = signal<string | null>(null);
  guardando = signal(false);
  crear = signal(false);
  crearComboVisible = signal(false);
  editar = signal(false);
  error = signal('');
  mensaje = signal('');

  private fb = inject(FormBuilder);

  productosIndividuales = computed(() =>
    this.productos().filter(
      (producto) => producto.activo && producto.categoria.toLowerCase() !== 'combo',
    ),
  );

  formProducto = this.fb.nonNullable.group({
    categoria: ['', Validators.required],
    nombre: ['', Validators.required],
    precio: [0, [Validators.required, Validators.min(0)]],
  });

  formCombo = this.fb.nonNullable.group({
    nombre: ['', Validators.required],
    precio: [0, [Validators.required, Validators.min(0)]],
    componentes: this.fb.array<ComponenteComboForm>([]),
  });

  get componentesCombo(): FormArray<ComponenteComboForm> {
    return this.formCombo.controls.componentes;
  }

  constructor(private productosService: ProductosService) {}

  async ngOnInit(): Promise<void> {
    await this.cargarProductos();
  }

  private async cargarProductos(): Promise<void> {
    try {
      const productos = await this.productosService.obtenerProductos();
      this.productos.set(productos);

      const combos = productos.filter((producto) => this.esCombo(producto));
      const componentesPorCombo = await this.productosService.obtenerComponentesCombos(
        combos.map((combo) => combo.id),
      );
      const productosPorId = new Map(
        productos.map((producto) => [producto.id, producto] as const),
      );

      this.composicionCombos.set(
        Object.fromEntries(
          combos.map((combo) => [
            combo.id,
            (componentesPorCombo[combo.id] ?? []).map((componente) => ({
              ...componente,
              nombre: productosPorId.get(componente.productoId)?.nombre ?? 'Producto no disponible',
            })),
          ]),
        ),
      );
    } catch (error) {
      this.error.set(this.obtenerMensajeError(error, 'No se pudieron cargar los productos.'));
    }
  }

  mostrarAltaProducto(): void {
    this.limpiarMensajes();
    this.editar.set(false);
    this.crearComboVisible.set(false);
    this.productoEditable.set(null);
    this.formProducto.reset({ categoria: '', nombre: '', precio: 0 });
    this.crear.set(!this.crear());
  }

  mostrarAltaCombo(): void {
    this.limpiarMensajes();
    this.editar.set(false);
    this.crear.set(false);
    this.productoEditable.set(null);
    this.limpiarFormularioCombo();
    this.crearComboVisible.set(!this.crearComboVisible());
    if (this.crearComboVisible() && this.componentesCombo.length === 0) {
      this.agregarComponente();
    }
  }

  mostrarEdicion(): void {
    this.limpiarMensajes();
    this.crear.set(false);
    this.crearComboVisible.set(false);
    this.productoEditable.set(null);
    this.editar.update((valor) => !valor);
  }

  async iniciarEdicion(producto: Producto): Promise<void> {
    this.limpiarMensajes();
    this.crear.set(false);
    this.crearComboVisible.set(false);
    this.editar.set(true);

    if (this.esCombo(producto)) {
      this.guardando.set(true);
      try {
        const componentes = await this.productosService.obtenerComponentesCombo(producto.id);
        this.formCombo.controls.nombre.setValue(producto.nombre);
        this.formCombo.controls.precio.setValue(producto.precio);
        this.componentesCombo.clear();
        componentes.forEach((componente) => this.agregarComponente(componente));
        this.productoEditable.set(producto.id);
      } catch (error) {
        this.error.set(this.obtenerMensajeError(error, 'No se pudo cargar la composición del combo.'));
      } finally {
        this.guardando.set(false);
      }
      return;
    }

    this.formProducto.setValue({
      categoria: producto.categoria,
      nombre: producto.nombre,
      precio: producto.precio,
    });
    this.productoEditable.set(producto.id);
  }

  esCombo(producto: Producto): boolean {
    return producto.categoria.toLowerCase() === 'combo';
  }

  cancelarEdicion(): void {
    this.productoEditable.set(null);
    this.formProducto.reset({ categoria: '', nombre: '', precio: 0 });
    this.limpiarFormularioCombo();
    this.error.set('');
  }

  cancelarCreacion(): void {
    this.crear.set(false);
    this.crearComboVisible.set(false);
    this.formProducto.reset({ categoria: '', nombre: '', precio: 0 });
    this.limpiarFormularioCombo();
    this.error.set('');
  }

  async modificarProducto(): Promise<void> {
    const id = this.productoEditable();
    if (id === null) return;

    if (this.formProducto.invalid) {
      this.formProducto.markAllAsTouched();
      return;
    }

    this.guardando.set(true);
    this.limpiarMensajes();

    try {
      await this.productosService.actualizar(id, this.formProducto.getRawValue());
      this.productoEditable.set(null);
      await this.cargarProductos();
      this.mensaje.set('El producto se actualizó correctamente.');
    } catch (error) {
      this.error.set(this.obtenerMensajeError(error, 'No se pudo actualizar el producto.'));
    } finally {
      this.guardando.set(false);
    }
  }

  async crearProducto(): Promise<void> {
    if (this.formProducto.invalid) {
      this.formProducto.markAllAsTouched();
      return;
    }

    this.guardando.set(true);
    this.limpiarMensajes();

    try {
      await this.productosService.crear(this.formProducto.getRawValue());
      this.crear.set(false);
      this.formProducto.reset({ categoria: '', nombre: '', precio: 0 });
      await this.cargarProductos();
      this.mensaje.set('El producto se creó correctamente.');
    } catch (error) {
      this.error.set(this.obtenerMensajeError(error, 'No se pudo crear el producto.'));
    } finally {
      this.guardando.set(false);
    }
  }

  agregarComponente(componente?: ComponenteCombo): void {
    this.componentesCombo.push(
      new FormGroup({
        productoId: new FormControl(componente?.productoId ?? '', {
          nonNullable: true,
          validators: [Validators.required],
        }),
        cantidad: new FormControl(componente?.cantidad ?? 1, {
          nonNullable: true,
          validators: [Validators.required, Validators.min(1)],
        }),
      }),
    );
  }

  quitarComponente(indice: number): void {
    this.componentesCombo.removeAt(indice);
  }

  precioSugeridoCombo(): number {
    const totalIndividual = this.componentesCombo.controls.reduce((total, control) => {
      const producto = this.productosIndividuales().find(
        (item) => item.id === control.controls.productoId.value,
      );
      return total + (producto?.precio ?? 0) * control.controls.cantidad.value;
    }, 0);

    return Math.round(totalIndividual * 0.9 * 100) / 100;
  }

  usarPrecioSugerido(): void {
    this.formCombo.controls.precio.setValue(this.precioSugeridoCombo());
  }

  async guardarCombo(): Promise<void> {
    if (this.formCombo.invalid || this.componentesCombo.length === 0) {
      this.formCombo.markAllAsTouched();
      this.error.set('Completá el nombre, el precio y al menos un producto del combo.');
      return;
    }

    const componentes = this.formCombo.getRawValue().componentes;
    const ids = componentes.map((componente) => componente.productoId);
    if (new Set(ids).size !== ids.length) {
      this.error.set('No repitas productos en el combo. Elegí el producto una vez e indicá la cantidad.');
      return;
    }

    const id = this.productoEditable();
    const combo = {
      nombre: this.formCombo.controls.nombre.value.trim(),
      precio: this.formCombo.controls.precio.value,
      componentes,
    };

    this.guardando.set(true);
    this.limpiarMensajes();

    try {
      if (id === null) {
        await this.productosService.crearCombo(combo);
        this.mensaje.set('El combo se creó correctamente.');
      } else {
        await this.productosService.actualizarCombo(id, combo);
        this.mensaje.set('El combo se actualizó correctamente.');
      }

      this.productoEditable.set(null);
      this.crearComboVisible.set(false);
      this.limpiarFormularioCombo();
      await this.cargarProductos();
    } catch (error) {
      this.error.set(this.obtenerMensajeError(error, 'No se pudo guardar el combo.'));
    } finally {
      this.guardando.set(false);
    }
  }

  private limpiarFormularioCombo(): void {
    this.formCombo.reset({ nombre: '', precio: 0 });
    this.componentesCombo.clear();
  }

  private limpiarMensajes(): void {
    this.error.set('');
    this.mensaje.set('');
  }

  private obtenerMensajeError(error: unknown, mensajeBase: string): string {
    if (typeof error === 'object' && error !== null && 'message' in error) {
      return `${mensajeBase} ${String(error.message)}`;
    }

    return mensajeBase;
  }
}
