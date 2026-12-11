import { useEffect, useState } from 'react';
import { FOOD_REPORT_TYPES, getFoodCatalogReports, markFoodCatalogReportReviewed, type FoodCatalogReport } from '../../lib/foodCatalogReports';
import FoodCatalogCorrectionForm from './FoodCatalogCorrectionForm';
import './FoodCatalogReports.css';

const PAGE_SIZE = 20;
const date = new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium' });

function reportValue(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' ? value : '—';
}

export default function FoodCatalogReports() {
  const [reports, setReports] = useState<FoodCatalogReport[]>([]);
  const [reviewed, setReviewed] = useState(false);
  const [page, setPage] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    getFoodCatalogReports(reviewed, page, PAGE_SIZE).then(
      rows => { if (active) setReports(rows); },
      () => { if (active) setError('No se pudieron cargar los reportes.'); },
    ).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reviewed, page, refresh]);

  async function review(id: string) {
    setSaving(id);
    setError('');
    try {
      await markFoodCatalogReportReviewed(id);
      setReports(rows => rows.filter(row => row.id !== id));
      setRefresh(value => value + 1);
    } catch {
      setError('No se pudo marcar el reporte como revisado.');
    } finally {
      setSaving(null);
    }
  }

  return (
    <section className="food-catalog-reports" aria-label="Reportes del catálogo">
      <label>Estado
        <select value={reviewed ? 'reviewed' : 'pending'} disabled={saving !== null || editing !== null} onChange={event => {
          setReviewed(event.target.value === 'reviewed');
          setPage(0);
        }}>
          <option value="pending">Pendientes</option>
          <option value="reviewed">Revisados</option>
        </select>
      </label>
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error} <button type="button" className="btn btn-ghost" onClick={() => setRefresh(value => value + 1)}>Volver a cargar</button></p>}
      {loading ? <p role="status">Cargando reportes…</p> : (
        <>
          {!error && reports.length === 0 && <p>{reviewed ? 'No hay reportes revisados en esta página.' : 'No hay reportes pendientes en esta página.'}</p>}
          {reports.slice(0, PAGE_SIZE).map(report => {
            const food = report.ficha;
            return (
              <article key={report.id}>
                <h3>{food.nombre}</h3>
                <p>{FOOD_REPORT_TYPES[report.tipo]} · {date.format(new Date(report.creado_at))}</p>
                <p>{food.codigoBarras ? `Código ${reportValue(food.codigoBarras)} · ` : ''}{report.alimento_id}{food.fuente ? ` · ${reportValue(food.fuente)}` : ''}</p>
                <p>
                  Base {reportValue(food.cantidadBase)} {reportValue(food.unidad)} · {reportValue(food.caloriasBase)} kcal
                  {' · '}P {reportValue(food.proteinaBase)} g · C {reportValue(food.carbohidratosBase)} g · G {reportValue(food.grasaBase)} g
                  {typeof food.cantidadPorcion === 'number' && ` · Porción ${food.cantidadPorcion} ${reportValue(food.unidad)}`}
                  {typeof food.unidadesPorcion === 'number' && ` (${food.unidadesPorcion} u)`}
                  {typeof food.cucharasPorcion === 'number' && ` (${food.cucharasPorcion} cucharas medidoras)`}
                </p>
                {report.detalle && <p className="food-catalog-report-details">{report.detalle}</p>}
                {editing === report.id ? <FoodCatalogCorrectionForm foodId={report.alimento_id} snapshot={food}
                  ownerId={report.autor_id} reportId={report.id}
                  onCancel={() => setEditing(null)} onSaved={() => {
                    setEditing(null);
                    setNotice(report.alimento_id.startsWith('personal_')
                      ? 'Corrección guardada en la biblioteca personal.' : 'Corrección publicada en el catálogo.');
                    setRefresh(value => value + 1);
                  }} /> : <div className="food-catalog-pagination">
                  <button type="button" className="btn btn-ghost" disabled={saving !== null || editing !== null} onClick={() => {
                    setNotice('');
                    setEditing(report.id);
                  }}>Corregir ficha</button>
                  {!report.revisado && <button type="button" className="btn btn-ghost" disabled={saving !== null || editing !== null} onClick={() => void review(report.id)}>
                    {saving === report.id ? 'Guardando…' : 'Marcar como revisado'}
                  </button>}
                </div>}
              </article>
            );
          })}
          {(page > 0 || reports.length > PAGE_SIZE) && (
            <div className="food-catalog-pagination">
              <button type="button" className="btn btn-ghost" disabled={page === 0 || saving !== null || editing !== null} onClick={() => setPage(page - 1)}>Anterior</button>
              <span>Página {page + 1}</span>
              <button type="button" className="btn btn-ghost" disabled={reports.length <= PAGE_SIZE || saving !== null || editing !== null} onClick={() => setPage(page + 1)}>Siguiente</button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
