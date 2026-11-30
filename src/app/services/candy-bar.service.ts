import { Service, inject } from '@angular/core';
import { Producto } from '../models/producto.model';
import { getSupabaseClient } from './supabase-client';
import { ProductosService } from './productos.service';

@Service()
export class CandyBarService {
  private productoService = inject(ProductosService);

  async obtenerProductos() {
    return this.productoService.obtenerProductos();
  }

  async obtenerPorId(id: string): Promise<Producto | null> {
    return this.productoService.obtenerPorId(id);
  }

  async obtenerComponentesCombos(comboIds: string[]) {
    return this.productoService.obtenerComponentesCombos(comboIds);
  }
}
