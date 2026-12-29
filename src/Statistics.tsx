import { useMemo, useState } from 'react';
import { format, type State } from './model';
import { weeklyStats } from './weeklyStats';
function Bars({
  items,
  onOpen,
}: {
  items: { id: string; name: string; seconds: number }[];
  onOpen?: (id: string) => void;
}) {
  const max = Math.max(1, ...items.map((i) => i.seconds));
  return (
    <div className="ranking">
      {items.map((i) => (
        <div key={i.id}>
          <div className="ranking-label">
            {onOpen ? (
              <button className="text-link" onClick={() => onOpen(i.id)}>
                {i.name}
              </button>
            ) : (
              <span>{i.name}</span>
            )}
            <strong>{format(i.seconds)}</strong>
          </div>
          <div className="bar-track">
            <div style={{ width: (i.seconds / max) * 100 + '%' }} />
          </div>
        </div>
      ))}
      {!items.length && <p>Todavía no hay tiempo registrado en esta semana.</p>}
    </div>
  );
}
export function Statistics({ state, openCard }: { state: State; openCard: (id: string) => void }) {
  const [offset, setOffset] = useState(0);
  const today = new Date().toDateString();
  const data = useMemo(() => ({ ...weeklyStats(state, offset), today }), [state, offset, today]);
  const last = new Date(data.end);
  last.setDate(last.getDate() - 1);
  const date = (d: Date) =>
    d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' });
  const max = Math.max(1, ...data.days.map((d) => d.seconds));
  const percent = data.total ? Math.round((data.sessionSeconds / data.total) * 100) : 0;
  return (
    <section className="analytics">
      <div className="analytics-heading">
        <div>
          <div className="eyebrow">TU TIEMPO EN PERSPECTIVA</div>
          <h2>{offset === 0 ? 'Esta semana' : 'Semana seleccionada'}</h2>
          <p>
            {date(data.start)} — {date(last)}
          </p>
        </div>
        <div className="actions">
          <button onClick={() => setOffset(offset - 1)} aria-label="Semana anterior">
            ← Anterior
          </button>
          <button disabled={offset === 0} onClick={() => setOffset(0)}>
            Esta semana
          </button>
          <button
            disabled={offset === 0}
            onClick={() => setOffset(offset + 1)}
            aria-label="Semana siguiente"
          >
            Siguiente →
          </button>
        </div>
      </div>
      <p>
        Datos de tu historial local, incluyendo tarjetas archivadas. Cada registro se cuenta en su
        fecha guardada; las sesiones en curso se suman al terminarlas. Los filtros de «Mis tarjetas»
        no afectan estas estadísticas.
      </p>
      <div className="metric-grid">
        <article>
          <span>TIEMPO REGISTRADO</span>
          <strong>{format(data.total)}</strong>
          <small>
            {data.previousTotal
              ? (((data.total - data.previousTotal) / data.previousTotal) * 100).toFixed(0) +
                '% respecto de la semana anterior completa'
              : 'Sin tiempo en la semana anterior para comparar'}
          </small>
        </article>
        <article>
          <span>PROMEDIO DIARIO</span>
          <strong>{format(data.average)}</strong>
          <small>
            {offset === 0
              ? 'Incluye los días transcurridos, incluido hoy'
              : 'Sobre los 7 días de la semana'}
          </small>
        </article>
        <article>
          <span>DÍAS CON ACTIVIDAD</span>
          <strong>{data.activeDays} / 7</strong>
          <small>{data.cards.length} tarjetas trabajadas</small>
        </article>
        <article>
          <span>SESIONES GUARDADAS</span>
          <strong>{data.sessions}</strong>
          <small>Incluye sesiones terminadas antes de tiempo</small>
        </article>
      </div>
      <div className="chart-grid">
        <article className="chart-panel">
          <h3>Tu semana, día por día</h3>
          <p>Tiempo registrado de lunes a domingo</p>
          <div className="daily-chart">
            {data.days.map((d) => (
              <div
                key={d.date.toISOString()}
                aria-current={d.date.toDateString() === data.today ? 'date' : undefined}
                className="daily-column"
              >
                <strong>{format(d.seconds)}</strong>
                <div className="daily-track">
                  <div
                    style={{ height: (d.seconds / max) * 100 + '%' }}
                    title={date(d.date) + ': ' + format(d.seconds)}
                  />
                </div>
                <span>{d.date.toLocaleDateString('es-AR', { weekday: 'short' })}</span>
              </div>
            ))}
          </div>
        </article>
        <article className="chart-panel">
          <h3>¿Dónde pusiste el foco?</h3>
          <p>Las 5 tarjetas con más tiempo · clic para abrir su historial</p>
          <Bars items={data.cards.slice(0, 5)} onOpen={openCard} />
        </article>
        <article className="chart-panel">
          <h3>Tiempo por tablero</h3>
          <p>Distribución de toda la semana</p>
          <Bars items={data.boards} />
        </article>
        <article className="chart-panel">
          <h3>Sesiones y cargas manuales</h3>
          <p>Dos maneras de registrar tu trabajo</p>
          <div className="donut-layout">
            <div
              className="donut"
              role="img"
              aria-label={
                data.total ? percent + '% del tiempo proviene de sesiones' : 'Sin tiempo registrado'
              }
              style={{
                background: data.total
                  ? 'conic-gradient(#214e3d 0 ' + percent + '%, #bfdc98 ' + percent + '% 100%)'
                  : '#e8ede6',
              }}
            >
              <div>
                <strong>{percent}%</strong>
                <span>en sesiones</span>
              </div>
            </div>
            <div>
              <p>
                <span className="legend-dot" />
                Sesiones: <strong>{format(data.sessionSeconds)}</strong>
              </p>
              <p>
                <span className="legend-dot manual" />
                Manual: <strong>{format(data.total - data.sessionSeconds)}</strong>
              </p>
            </div>
          </div>
        </article>
      </div>
      <div className="analytics-insight">
        <h3>Una mirada a tu ritmo</h3>
        <p>
          {data.total
            ? 'Tu día con más tiempo fue ' +
              data.days
                .reduce((a, b) => (b.seconds > a.seconds ? b : a))
                .date.toLocaleDateString('es-AR', { weekday: 'long' }) +
              '. Trabajaste en ' +
              data.cards.length +
              ' tarjetas durante ' +
              data.activeDays +
              ' días.'
            : 'Todavía no hay actividad en esta semana. Registrá tiempo o elegí una semana anterior para ver tus gráficos.'}
        </p>
        <small>
          El tiempo registrado refleja dedicación; no mide por sí solo la productividad.
        </small>
      </div>
    </section>
  );
}
