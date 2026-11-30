import { Component, OnInit, signal } from '@angular/core';
import { CurrencyPipe, Location } from '@angular/common';
import { CandyBarService } from '../../services/candy-bar.service';
import { ComponenteComboDetalle, Producto } from '../../models/producto.model';
import { CarritoService } from '../../services/carrito.service';

@Component({
  imports: [CurrencyPipe],
  selector: 'app-candy-bar',
  styleUrl: './candy-bar.component.css',
  templateUrl: './candy-bar.component.html',
})
export class CandyBarComponent implements OnInit {
  productos = signal<Producto[]>([]);
  composicionCombos = signal<Record<string, ComponenteComboDetalle[]>>({});
  cargando = signal(true);
  errorCarga = signal('');

  constructor(
    private candyBarService: CandyBarService,
    public carritoService: CarritoService,
    private location: Location,
  ) {}

  ngOnInit(): void {
    void this.cargarProductos();
  }

  private async cargarProductos(): Promise<void> {
    this.cargando.set(true);
    this.errorCarga.set('');

    try {
      const productos = await this.candyBarService.obtenerProductos();
      this.productos.set(productos);

      const combos = productos.filter((producto) => producto.categoria.toLowerCase() === 'combo');
      const componentesPorCombo = await this.candyBarService.obtenerComponentesCombos(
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
      console.error(error);
      this.errorCarga.set('No se pudieron cargar los productos. Intentá de nuevo más tarde.');
    } finally {
      this.cargando.set(false);
    }
  }

  totalCarrito(): number {
    return this.carritoService.carrito().reduce(
      (total, item) => total + item.producto.precio * item.cantidad,
      0,
    );
  }

  unidadesEnCarrito(): number {
    return this.carritoService.carrito().reduce((total, item) => total + item.cantidad, 0);
  }

  volverACompra(): void {
    this.location.back();
  }
}
