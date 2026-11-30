import { Component, OnInit, computed, signal } from '@angular/core';
import { CurrencyPipe, DecimalPipe } from '@angular/common';
import { ReporteService, FacturacionDiaria } from '../../services/reporte.service';
import { jsPDF } from 'jspdf';

@Component({
  imports: [CurrencyPipe, DecimalPipe],
  selector: 'app-reporte-facturacion',
  templateUrl: './reporte-facturacion.component.html',
  styleUrl: './reporte-facturacion.component.css',
})
export class ReporteFacturacionComponent implements OnInit {
  filas = signal<FacturacionDiaria[]>([]);
  cargando = signal(true);
  error = signal('');
  facturacionTotal = computed(() =>
    this.filas().reduce((total, fila) => total + fila.facturacion, 0),
  );
  entradasTotal = computed(() =>
    this.filas().reduce((total, fila) => total + fila.entradasVendidas, 0),
  );

  constructor(private reporteService: ReporteService) {}

  ngOnInit(): void {
    void this.cargarReporte();
  }

  private async cargarReporte(): Promise<void> {
    this.cargando.set(true);
    this.error.set('');
    try {
      this.filas.set(await this.reporteService.obtenerFacturacionDiaria());
    } catch (error) {
      console.error('No se pudo cargar el reporte de facturación', error);
      this.error.set(
        'No se pudo cargar el reporte. Verificá los permisos y la función SQL de reportes en Supabase.',
      );
    } finally {
      this.cargando.set(false);
    }
  }

  fechaLegible(fecha: string): string {
    return fecha.split('-').reverse().join('/');
  }

  exportarCsv(): void {
    const filas = [
      ['Día', 'Entradas vendidas', 'Facturación'],
      ...this.filas().map((fila) => [
        this.fechaLegible(fila.fecha),
        String(fila.entradasVendidas),
        fila.facturacion.toFixed(2),
      ]),
      ['TOTAL', String(this.entradasTotal()), this.facturacionTotal().toFixed(2)],
    ];
    const contenido = '\uFEFF' + filas.map((fila) => fila.map(this.celdaCsv).join(';')).join('\r\n');
    this.descargar(contenido, 'reporte-facturacion.csv', 'text/csv;charset=utf-8');
  }

  exportarPdf(): void {
    const pdf = new jsPDF();
    const margen = 18;
    let y = 20;
    pdf.setFontSize(18);
    pdf.text('Reporte diario de facturación', margen, y);
    y += 10;
    pdf.setFontSize(10);
    pdf.text(`Facturación total: ${this.moneda(this.facturacionTotal())}`, margen, y);
    pdf.text(`Entradas vendidas: ${this.entradasTotal()}`, 110, y);
    y += 12;
    pdf.setFont('helvetica', 'bold');
    pdf.text('Día', margen, y);
    pdf.text('Entradas', 100, y);
    pdf.text('Facturación', 145, y);
    y += 4;
    pdf.setDrawColor(190);
    pdf.line(margen, y, 192, y);
    y += 7;
    pdf.setFont('helvetica', 'normal');
    for (const fila of this.filas()) {
      if (y > 275) {
        pdf.addPage();
        y = 20;
      }
      pdf.text(this.fechaLegible(fila.fecha), margen, y);
      pdf.text(String(fila.entradasVendidas), 100, y);
      pdf.text(this.moneda(fila.facturacion), 145, y);
      y += 8;
    }
    pdf.save('reporte-facturacion.pdf');
  }

  private celdaCsv(valor: string): string {
    return `"${valor.replaceAll('"', '""')}"`;
  }

  private moneda(valor: number): string {
    return new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' }).format(valor);
  }

  private descargar(contenido: string, nombre: string, tipo: string): void {
    const url = URL.createObjectURL(new Blob([contenido], { type: tipo }));
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = nombre;
    enlace.click();
    URL.revokeObjectURL(url);
  }
}
