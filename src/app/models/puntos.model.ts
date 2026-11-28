export interface MovimientoPuntos {
  id: number;
  ventaId: number;
  puntos: number;
  tipo: 'compra' | 'cancelacion' | 'canje' | 'devolucion_canje';
  creadoEn: string;
}

export interface ResumenPuntos {
  saldo: number;
  movimientos: MovimientoPuntos[];
}
