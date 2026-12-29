import { Dialogo } from './Dialogo';
import { version } from '../package.json';
import { StorageRecovery } from './RecoveryPanel';
import { STORAGE_ERROR } from './storageRecovery';
import { ExtensionInfo } from './ExtensionInfo';
import { ExtensionAccess, useExtensionPresence, ConnectionSettings } from './ExtensionAccess';
import { CardCover } from './CardCover';
import { Statistics } from './Statistics';
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { send, extension, subscribeState } from './bridge';
import {
  initial,
  format,
  remaining,
  needsCoverRefresh,
  matchesExtra,
  sortCards,
  isArchived,
  matchesStatus,
  type CardStatus,
  type State,
  type Card,
} from './model';
import './style.css';
import { EntryHistory } from './EntryHistory';
import { CardWorkspace } from './CardWorkspace';
import { ExtraCardFilters } from './ExtraCardFilters';
import { CreateCard } from './CreateCard';
const params = new URLSearchParams(location.search);
const popup = params.get('view') === 'popup';
function readRoute() {
  const p = new URLSearchParams(location.search);
  const view = p.get('view');
  return {
    view: ['settings', 'history', 'card', 'statistics'].includes(view ?? '') ? view! : 'cards',
    cardId: p.get('card') ?? '',
  };
}
function useSavedFilter<T extends string | boolean>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('trello-focus-filter-' + key) ?? 'null');
      return typeof saved === typeof fallback ? saved : fallback;
    } catch {
      return fallback;
    }
  });
  function update(next: T) {
    setValue(next);
    try {
      localStorage.setItem('trello-focus-filter-' + key, JSON.stringify(next));
    } catch {
      /* El filtro sigue disponible aunque el almacenamiento esté lleno. */
    }
  }
  return [value, update] as const;
}
function App() {
  const presence = useExtensionPresence(!extension);
  const [state, setState] = useState<State>(initial);
  const [route, setRoute] = useState(readRoute);
  const { view, cardId } = route;
  const [error, setError] = useState('');
  const [storageDamaged, setStorageDamaged] = useState(false);
  const [notificationPermission, setNotificationPermission] = useState(
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
  );
  const [preferencesSaved, setPreferencesSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editingCredentials, setEditingCredentials] = useState(false);
  const [query, setQuery] = useSavedFilter<string>('query', '');
  const [board, setBoard] = useSavedFilter<string>('board', '');
  const [list, setList] = useSavedFilter<string>('list', '');
  const status: CardStatus = state.cardStatus ?? 'active';
  const [onlyMine, setOnlyMine] = useSavedFilter<boolean>('onlyMine', true);
  const [favorite, setFavorite] = useSavedFilter<boolean>('favorite', false);
  const [showCover, setShowCover] = useSavedFilter<boolean>('showCover', false);
  const [manual, setManual] = useState<Card>();
  const [starting, setStarting] = useState<Card>();
  const [now, setNow] = useState(Date.now());
  const [creating, setCreating] = useState(false);
  const [person, setPerson] = useSavedFilter<string>('person', '');
  const [label, setLabel] = useSavedFilter<string>('label', '');
  const [due, setDue] = useSavedFilter<string>('due', '');
  const [completion, setCompletion] = useSavedFilter<string>('completion', '');

  function navigate(view: string, cardId = '') {
    const url = new URL(location.href);
    url.searchParams.set('view', view);
    if (cardId) url.searchParams.set('card', cardId);
    else url.searchParams.delete('card');
    if (url.href !== location.href) history.pushState(null, '', url);
    setRoute(readRoute());
    setManual(undefined);
    setStarting(undefined);
    setError('');
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    const onPop = () => {
      setRoute(readRoute());
      setManual(undefined);
      setError('');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const coverRefreshAttempted = useRef(false);
  useEffect(() => {
    if (
      view !== 'cards' ||
      (!showCover && state.cardSort !== 'cover-priority') ||
      !needsCoverRefresh(state) ||
      coverRefreshAttempted.current
    )
      return;
    coverRefreshAttempted.current = true;
    void act('REFRESH');
  }, [view, showCover, state]);
  const detailCard = state.cards.find((c) => c.id === cardId);
  const cardEntries = state.entries.filter((e) => e.cardId === cardId);
  async function act(type: string, fields: object = {}) {
    setBusy(true);
    setError('');
    try {
      const result = await send(type, fields);
      if (result) setState(result);
      if (type === 'RECOVER_STATE') setStorageDamaged(false);
      return true;
    } catch (e) {
      if (e instanceof Error && e.message === STORAGE_ERROR) setStorageDamaged(true);
      setError(e instanceof Error ? e.message : 'No se pudo completar.');
      return false;
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void act('STATE');
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const unsubscribe = subscribeState(setState);
    return () => {
      clearInterval(tick);
      unsubscribe();
    };
  }, []);
  const today = new Date().toDateString();
  const todaySeconds = state.entries
    .filter((e) => new Date(e.date).toDateString() === today)
    .reduce((s, e) => s + e.seconds, 0);
  const weekStart = new Date();
  weekStart.setHours(0, 0, 0, 0);
  weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
  const weekSeconds = state.entries
    .filter((e) => new Date(e.date) >= weekStart)
    .reduce((s, e) => s + e.seconds, 0);
  const cards = sortCards(
    state.cards.filter(
      (c) =>
        matchesExtra(c, { person, label, due, completion }) &&
        matchesStatus(c, state, status) &&
        (!board || c.idBoard === board) &&
        (!list || c.idList === list) &&
        (!onlyMine || c.idMembers?.includes(state.member?.id ?? '')) &&
        (!favorite || state.favorites.includes(c.id)) &&
        c.name.toLowerCase().includes(query.toLowerCase()),
    ),
    state.entries,
    state.cardSort,
  );
  const pending = Object.entries(state.ledgers)
    .filter(([, l]) => l.error)
    .map(([id, l]) => ({ ...l, cardName: state.cards.find((c) => c.id === id)?.name ?? id }));
  const s = state.session;
  const seconds = s ? remaining(s, now) : state.minutes * 60;
  function exportData() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = `trello-focus-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const timer = (
    <section className="timer">
      <div className="eyebrow">{s ? 'TU SESIÓN ACTUAL' : 'UN PASO A LA VEZ'}</div>
      <h2>{s ? s.card.name : 'Hacé espacio para concentrarte.'}</h2>
      <div className="clock">
        {String(Math.floor(seconds / 60)).padStart(2, '0')}
        <span>:</span>
        {String(seconds % 60).padStart(2, '0')}
      </div>
      <p>
        {s?.review
          ? 'La sesión terminó mientras Chrome no estaba disponible. Confirmá si trabajaste ese tiempo.'
          : s
            ? s.end
              ? 'Tu tiempo está en marcha.'
              : 'Sesión en pausa.'
            : 'Elegí una tarjeta y empezá tu próxima sesión.'}
      </p>
      {s && (
        <form
          key={s.id}
          className="session-note"
          onSubmit={(e) => {
            e.preventDefault();
            void act('SESSION_NOTE', { note: new FormData(e.currentTarget).get('note') });
          }}
        >
          <label>
            Mensaje de la sesión (opcional)
            <input name="note" maxLength={200} defaultValue={s.note ?? ''} />
          </label>
          <button disabled={busy}>Guardar mensaje</button>
        </form>
      )}
      {s && (
        <div className="actions">
          {!s.review && (
            <button disabled={busy} onClick={() => void act(s.end ? 'PAUSE' : 'RESUME')}>
              {s.end ? 'Pausar' : 'Continuar'}
            </button>
          )}
          <button className="primary" disabled={busy} onClick={() => void act('FINISH')}>
            {s.review ? 'Confirmar tiempo' : 'Terminar y guardar'}
          </button>
          <button
            className="ghost"
            disabled={busy}
            onClick={() => {
              if (confirm('¿Descartar esta sesión sin sumar tiempo?')) void act('CANCEL');
            }}
          >
            Descartar
          </button>
          <a href={s.card.url} target="_blank" rel="noreferrer">
            Abrir tarjeta ↗
          </a>
        </div>
      )}
    </section>
  );
  return (
    <div className={popup ? 'app popup' : 'app'}>
      {!popup && (
        <a className="salto-contenido" href="#contenido">
          Saltar al contenido
        </a>
      )}
      {!popup && (
        <aside>
          <div className="brand">
            <span className="brand-icon">◷</span> Trello Focus
          </div>
          <p className="tagline">Tu tiempo, en foco.</p>
          <nav>
            {[
              ['cards', '▦', 'Mis tarjetas'],
              ['history', '◷', 'Mi tiempo'],
              ['statistics', '▥', 'Estadísticas'],
              ['settings', '⚙', 'Configuración'],
            ].map(([id, icon, label]) => (
              <button
                key={id}
                className={view === id || (view === 'card' && id === 'cards') ? 'selected' : ''}
                onClick={() => navigate(id)}
              >
                <span>{icon}</span>
                {label}
              </button>
            ))}
          </nav>
          <div className="aside-bottom">
            <span className="dot" />{' '}
            {state.connected
              ? extension
                ? 'Cuenta conectada'
                : 'Web conectada'
              : extension
                ? 'Sin conexión a Trello'
                : 'Web sin conectar'}
            <small>{state.member?.name ?? 'Conectá tu cuenta para empezar'}</small>
            <span className="version">
              v{extension ? chrome.runtime.getManifest().version : version + ' · Web'} · Hecho para
              enfocarte
            </span>
          </div>
        </aside>
      )}
      <main id="contenido" tabIndex={-1}>
        <header className="top">
          <div>
            <div className="eyebrow">TU ESPACIO DE TRABAJO</div>
            <h1>
              {popup
                ? 'Trello Focus'
                : view === 'statistics'
                  ? 'Tu dedicación, a la vista.'
                  : view === 'settings'
                    ? 'A tu manera.'
                    : view === 'history'
                      ? 'Cada minuto cuenta.'
                      : view === 'card'
                        ? 'Tu trabajo, en detalle.'
                        : 'Menos ruido. Más foco.'}
            </h1>
          </div>
          {!popup && (
            <button
              disabled={busy || !state.connected}
              onClick={() => void act(board ? 'BOARD' : 'REFRESH', board ? { id: board } : {})}
            >
              {busy ? 'Cargando…' : '↻ Actualizar tarjetas'}
            </button>
          )}
        </header>
        {!extension && <ExtensionAccess presence={presence} />}
        {error && (
          <div className="notice error" role="alert">
            {error}
          </div>
        )}
        {(storageDamaged || state.recoveryBackupAvailable) && (
          <StorageRecovery
            damaged={storageDamaged}
            busy={busy}
            recover={() => void act('RECOVER_STATE')}
          />
        )}
        {!!pending.length && (
          <div className="notice error">
            {pending.length} tarjeta(s) con sincronización pendiente.{' '}
            <button disabled={busy} onClick={() => void act('SYNC')}>
              Reintentar sincronización
            </button>{' '}
            <button disabled={busy} onClick={() => void act('DISCARD_SYNC')}>
              Descartar pendientes
            </button>
            <p>
              Descartar conserva el tiempo local y detiene estos envíos pendientes. Una nueva carga
              o sesión vuelve a intentar sincronizar esa tarjeta.
            </p>
            <details>
              <summary>Ver motivos</summary>
              {pending.map((p, i) => (
                <p key={i}>
                  <strong>{p.cardName}</strong>
                  <br />
                  {p.error}
                </p>
              ))}
            </details>
          </div>
        )}
        {popup ? (
          <>
            {timer}
            <button className="primary wide" onClick={() => void send('OPEN')}>
              Abrir mi panel ↗
            </button>
          </>
        ) : view === 'statistics' ? (
          <Statistics state={state} openCard={(id) => navigate('card', id)} />
        ) : view === 'settings' ? (
          <section className="settings">
            <ConnectionSettings extension={extension} detected={!!presence.version}>
              <div className="section-title">
                <span className="pill">01</span>
                <h2>Conectá tu cuenta de Trello</h2>
              </div>
              <p>
                La extensión crea y actualiza un comentario propio por tarjeta. Tus credenciales se
                guardan en este navegador y se envían directamente a Trello. La web y la extensión
                tienen almacenamiento independiente.
              </p>
              <ol>
                <li>
                  Creá una aplicación en{' '}
                  <a target="_blank" rel="noreferrer" href="https://trello.com/apps/admin">
                    Trello Apps ↗
                  </a>{' '}
                  y obtené su API key.
                </li>
                <li>Ingresá la key y abrí la autorización de Trello.</li>
                <li>Pegá el token que Trello te muestra y conectá tu cuenta.</li>
              </ol>
              <div className="connection-state" role="status">
                <strong>
                  {state.connected
                    ? `✓ Cuenta conectada: ${state.member?.name ?? 'Trello'}`
                    : 'Cuenta sin conectar'}
                </strong>
                <p>
                  {state.credentialsStored
                    ? 'API key y token guardados en este perfil. Sus valores permanecen ocultos.'
                    : 'Ingresá tus credenciales para conectar Trello.'}
                </p>
              </div>
              {state.credentialsStored && !editingCredentials ? (
                <div className="saved-credentials">
                  <label>
                    API key de Trello
                    <input
                      type="password"
                      value="credencial-guardada"
                      readOnly
                      aria-label="API key guardada"
                    />
                  </label>
                  <label>
                    Token de Trello
                    <input
                      type="password"
                      value="credencial-guardada"
                      readOnly
                      aria-label="Token guardado"
                    />
                  </label>
                  <button className="primary" disabled>
                    {state.connected ? '✓ Cuenta conectada' : 'Credenciales guardadas'}
                  </button>
                  <button onClick={() => setEditingCredentials(true)}>Cambiar credenciales</button>
                </div>
              ) : (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const f = e.currentTarget;
                    const data = new FormData(f);
                    if (
                      await act('CONNECT', {
                        credentials: {
                          key: String(data.get('key')).trim(),
                          token: String(data.get('token')).trim(),
                        },
                      })
                    ) {
                      f.reset();
                      setEditingCredentials(false);
                      await act('REFRESH');
                    }
                  }}
                >
                  <label>
                    API key de Trello
                    <input
                      name="key"
                      type="password"
                      required
                      autoComplete="off"
                      placeholder="La API key de tu aplicación"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={(e) => {
                      const key = (
                        e.currentTarget.form!.elements.namedItem('key') as HTMLInputElement
                      ).value.trim();
                      if (!/^[a-f0-9]{32}$/i.test(key)) {
                        setError('Ingresá primero una API key de Trello válida.');
                        return;
                      }
                      window.open(
                        `https://trello.com/1/authorize?expiration=30days&scope=read,write&response_type=token&name=Trello%20Focus&key=${encodeURIComponent(key)}`,
                        '_blank',
                        'noopener,noreferrer',
                      );
                    }}
                  >
                    Abrir autorización de Trello ↗
                  </button>
                  <label>
                    Token de Trello
                    <input
                      name="token"
                      type="password"
                      required
                      autoComplete="off"
                      placeholder="No es el token de Pomello"
                    />
                  </label>
                  <button className="primary" disabled={busy}>
                    Conectar cuenta
                  </button>
                  {state.credentialsStored && (
                    <button type="button" onClick={() => setEditingCredentials(false)}>
                      Cancelar cambio
                    </button>
                  )}
                </form>
              )}
            </ConnectionSettings>
            <hr />
            <div className="section-title">
              <span className="pill">02</span>
              <h2>Tu ritmo de trabajo</h2>
            </div>
            <form
              key={`${state.minutes}-${state.manualMinutes}-${state.notifications}`}
              onSubmit={async (e) => {
                e.preventDefault();
                const d = new FormData(e.currentTarget);
                setPreferencesSaved(false);
                if (
                  await act('SETTINGS', {
                    minutes: Number(d.get('minutes')),
                    manualMinutes:
                      Number(d.get('manualHours')) * 60 + Number(d.get('manualMinutes')),
                    notifications: d.get('notifications') === 'on',
                  })
                )
                  setPreferencesSaved(true);
              }}
            >
              <label>
                Duración de la sesión (minutos)
                <input
                  name="minutes"
                  type="number"
                  min="1"
                  max="180"
                  defaultValue={state.minutes}
                />
              </label>
              <fieldset className="manual-default">
                <legend>Tiempo manual predeterminado</legend>
                <div className="two">
                  <label>
                    Horas
                    <input
                      name="manualHours"
                      type="number"
                      min="0"
                      max="24"
                      step="1"
                      required
                      defaultValue={Math.floor((state.manualMinutes ?? 15) / 60)}
                    />
                  </label>
                  <label>
                    Minutos
                    <input
                      name="manualMinutes"
                      type="number"
                      min="0"
                      max="59"
                      step="1"
                      required
                      defaultValue={(state.manualMinutes ?? 15) % 60}
                    />
                  </label>
                </div>
                <p>
                  Se usará al sumar tiempo desde el panel y desde Trello. Podés cambiarlo para cada
                  carga. Máximo: 24 horas en total.
                </p>
              </fieldset>
              <label className="check">
                <input name="notifications" type="checkbox" defaultChecked={state.notifications} />{' '}
                Notificar al completar una sesión
              </label>
              {!extension && (
                <>
                  <p>
                    En la web, las notificaciones requieren permiso del navegador y mantener la
                    pestaña abierta.
                  </p>
                  <button
                    type="button"
                    disabled={
                      notificationPermission === 'granted' ||
                      notificationPermission === 'unsupported'
                    }
                    onClick={async () => {
                      try {
                        setNotificationPermission(await Notification.requestPermission());
                      } catch {
                        setError('No se pudo solicitar permiso para notificaciones.');
                      }
                    }}
                  >
                    {notificationPermission === 'granted'
                      ? '✓ Notificaciones habilitadas'
                      : 'Habilitar notificaciones del navegador'}
                  </button>
                  {notificationPermission === 'denied' && (
                    <p>
                      El navegador bloqueó las notificaciones. Podés habilitarlas en los permisos de
                      este sitio.
                    </p>
                  )}
                </>
              )}
              <button disabled={busy}>Guardar preferencias</button>
              {preferencesSaved && <p role="status">✓ Preferencias guardadas.</p>}
            </form>
            <hr />
            <ExtensionInfo extension={extension} detected={!!presence.version} />
            <hr />
            <h2>Tus datos</h2>
            <p>
              Historial local de este navegador. Exportalo antes de borrar datos o quitar la
              extensión. La exportación no incluye credenciales. La web y la extensión no comparten
              automáticamente su historial: evitá registrar la misma tarea desde ambos a la vez.
            </p>
            <div className="actions">
              <button onClick={exportData}>Exportar historial JSON</button>
              <button disabled={busy} onClick={() => void act('DISCONNECT')}>
                Desconectar autorización
              </button>
            </div>
          </section>
        ) : view === 'card' ? (
          <>
            <section className="card-detail">
              <button onClick={() => navigate('cards')}>← Mis tarjetas</button>
              <h2>{detailCard?.name ?? 'Historial de la tarjeta'}</h2>
              <p>
                {detailCard
                  ? (state.boards.find((b) => b.id === detailCard.idBoard)?.name ?? 'Trello')
                  : 'Esta tarjeta ya no está en la lista cargada. Su historial local se conserva.'}
              </p>
              <strong className="detail-total">
                {format(cardEntries.reduce((total, e) => total + e.seconds, 0))}
              </strong>
              <p>
                {cardEntries.length} registros ·{' '}
                {detailCard && isArchived(detailCard, state) ? 'Archivada' : 'Tiempo registrado'}
              </p>
              <div className="actions">
                {detailCard && (
                  <>
                    <button
                      className="primary"
                      disabled={busy || !!s || !state.connected}
                      onClick={() => detailCard && setStarting(detailCard)}
                    >
                      ▶ {state.minutes} min
                    </button>
                    <button
                      disabled={busy || !state.connected}
                      onClick={() => setManual(detailCard)}
                    >
                      ＋ Sumar tiempo
                    </button>
                  </>
                )}
                <a
                  href={detailCard?.url ?? 'https://trello.com/c/' + encodeURIComponent(cardId)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Abrir en Trello ↗
                </a>
              </div>
            </section>
            {s?.card.id === cardId && timer}
            <CardWorkspace key={'tools-' + cardId} cardId={cardId} state={state} act={act} />
            <EntryHistory
              key={cardId}
              state={state}
              cardId={cardId}
              busy={busy}
              act={act}
              openCard={(id) => navigate('card', id)}
            />
          </>
        ) : (
          <>
            <div className="stats">
              <article>
                <span>HOY</span>
                <strong>{format(todaySeconds)}</strong>
                <small>Tiempo registrado</small>
              </article>
              <article>
                <span>ESTA SEMANA</span>
                <strong>{format(weekSeconds)}</strong>
                <small>Desde el lunes</small>
              </article>
              <article>
                <span>SESIONES DE HOY</span>
                <strong>
                  {
                    state.entries.filter(
                      (e) => e.kind === 'session' && new Date(e.date).toDateString() === today,
                    ).length
                  }
                  <em> completadas</em>
                </strong>
                <small>Cada sesión es un avance</small>
              </article>
            </div>
            {timer}
            {view === 'history' ? (
              <>
                <button onClick={exportData}>Exportar historial ↗</button>
                <EntryHistory
                  state={state}
                  busy={busy}
                  act={act}
                  openCard={(id) => navigate('card', id)}
                />
              </>
            ) : (
              <section className="cards-section">
                <div className="section-title">
                  <h2>
                    Tus próximas tareas <span className="count">{cards.length}</span>
                  </h2>
                  <label className="search">
                    ⌕{' '}
                    <input
                      aria-label="Buscar tarjeta"
                      placeholder="Buscar una tarjeta…"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </label>
                </div>
                <button
                  className="primary"
                  disabled={busy || !state.connected}
                  onClick={() => setCreating(true)}
                >
                  ＋ Crear tarjeta
                </button>
                <ExtraCardFilters
                  state={state}
                  board={board}
                  value={{ person, label, due, completion }}
                  change={(key, value) => {
                    if (key === 'person') {
                      setPerson(value);
                      setOnlyMine(false);
                    }
                    if (key === 'label') setLabel(value);
                    if (key === 'due') setDue(value);
                    if (key === 'completion') setCompletion(value);
                  }}
                />
                <div className="filters">
                  <select
                    aria-label="Estado de las tarjetas"
                    value={status}
                    disabled={busy}
                    onChange={async (e) => {
                      if (await act('FILTER', { status: e.target.value })) {
                        if (state.connected)
                          await act(board ? 'BOARD' : 'REFRESH', board ? { id: board } : {});
                      }
                    }}
                  >
                    <option value="active">Activas</option>
                    <option value="archived">Archivadas</option>
                    <option value="all">Todas</option>
                  </select>
                  <select
                    aria-label="Orden de las tarjetas"
                    value={state.cardSort ?? 'default'}
                    disabled={busy}
                    onChange={(e) => void act('SORT', { order: e.target.value })}
                  >
                    <option value="default">Orden original</option>
                    <option value="cover-priority">Prioridad: rojo → rosa → verde</option>
                    <option value="time-desc">Más tiempo → Menos tiempo</option>
                    <option value="time-asc">Menos tiempo → Más tiempo</option>
                    <option value="recent">Trabajo más reciente primero</option>
                    <option value="oldest">Trabajo más antiguo primero</option>
                  </select>
                  <select
                    aria-label="Tablero"
                    value={board}
                    onChange={(e) => {
                      setBoard(e.target.value);
                      setList('');
                      setPerson('');
                      setLabel('');
                      if (e.target.value) void act('BOARD', { id: e.target.value });
                    }}
                  >
                    <option value="">Todos los tableros</option>
                    {state.boards.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                  <select aria-label="Lista" value={list} onChange={(e) => setList(e.target.value)}>
                    <option value="">Todas las listas</option>
                    {state.lists
                      .filter((l) =>
                        state.cards.some(
                          (c) => c.idList === l.id && (!board || c.idBoard === board),
                        ),
                      )
                      .map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                  </select>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={onlyMine}
                      onChange={(e) => {
                        setOnlyMine(e.target.checked);
                        if (e.target.checked) setPerson('');
                      }}
                    />
                    Asignadas a mí
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={showCover}
                      onChange={(e) => setShowCover(e.target.checked)}
                    />
                    Mostrar portada
                  </label>
                  <button
                    className={favorite ? 'selected' : ''}
                    onClick={() => setFavorite(!favorite)}
                  >
                    ☆ Favoritas
                  </button>
                </div>
                {!cards.length ? (
                  <div className="empty">
                    <div className="empty-icon">▦</div>
                    <h3>
                      {state.connected
                        ? 'Un espacio listo para tus tareas'
                        : 'Tu próximo momento de foco empieza acá'}
                    </h3>
                    <p>
                      {state.connected
                        ? 'Actualizá las tarjetas o cambiá los filtros de persona, tablero o lista.'
                        : 'Conectá Trello para ver tus tarjetas, registrar tiempo y empezar una sesión.'}
                    </p>
                    <button
                      className="primary"
                      onClick={() => (state.connected ? void act('REFRESH') : navigate('settings'))}
                    >
                      {state.connected ? 'Cargar mis tarjetas' : 'Conectar Trello ↗'}
                    </button>
                  </div>
                ) : (
                  <div className="grid">
                    {cards.map((c) => (
                      <article className="card" key={c.id}>
                        {showCover && <CardCover cover={c.cover} />}
                        <div className="card-top">
                          <span className="board-label">
                            {state.boards.find((b) => b.id === c.idBoard)?.name ?? 'Trello'}
                          </span>
                          <button
                            aria-label={`Favorita: ${c.name}`}
                            className="star"
                            disabled={busy}
                            onClick={() => void act('FAVORITE', { id: c.id })}
                          >
                            {state.favorites.includes(c.id) ? '★' : '☆'}
                          </button>
                        </div>
                        <h3>
                          <a
                            href={`?view=card&card=${encodeURIComponent(c.id)}`}
                            onClick={(e) => {
                              if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
                                e.preventDefault();
                                navigate('card', c.id);
                              }
                            }}
                          >
                            {c.name}
                          </a>
                        </h3>
                        <p>
                          {isArchived(c, state) && <strong>Archivada · </strong>}
                          {state.lists.find((l) => l.id === c.idList)?.name ?? 'Tarjeta de Trello'}
                        </p>
                        <div className="card-time">
                          ◷{' '}
                          {format(
                            state.entries
                              .filter((e) => e.cardId === c.id)
                              .reduce((n, e) => n + e.seconds, 0),
                          )}
                          <span>registrados</span>
                        </div>
                        <div className="card-actions">
                          <button
                            className="primary"
                            disabled={busy || !!s}
                            onClick={() => setStarting(c)}
                          >
                            ▶ {state.minutes} min
                          </button>
                          <button disabled={busy} onClick={() => setManual(c)}>
                            ＋ Sumar tiempo
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            )}
          </>
        )}
        <footer>Trello Focus · Un comentario por tarjeta. Cada minuto en su lugar.</footer>
        <div className="gb-credit">
          <a
            href="https://germanbartoli.pages.dev/"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Hecho por Germán Bartoli · Abrir portfolio"
          >
            <span>Hecho por Germán Bartoli</span>
            <img
              src="./german-bartoli.webp"
              alt="German Bartoli — Developer"
              width="64"
              height="64"
              loading="lazy"
            />
          </a>
        </div>
      </main>
      {creating && (
        <CreateCard
          state={state}
          initialBoard={board}
          onClose={() => setCreating(false)}
          onCreated={(card) => {
            setCreating(false);
            void act('STATE');
            navigate('card', card.id);
          }}
        />
      )}
      {starting && (
        <Dialogo titulo="start-title" cerrar={() => setStarting(undefined)} ocupado={busy}>
          <button
            className="close"
            aria-label="Cerrar sesión"
            onClick={() => setStarting(undefined)}
          >
            ×
          </button>
          <h2 id="start-title">Iniciar sesión de {state.minutes} minutos</h2>
          <p>{starting.name}</p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const d = new FormData(e.currentTarget);
              if (await act('START', { cardId: starting.id, note: d.get('note') }))
                setStarting(undefined);
            }}
          >
            <label>
              Mensaje opcional de la sesión
              <textarea
                name="note"
                maxLength={200}
                rows={3}
                placeholder="¿En qué vas a trabajar?"
              />
            </label>
            <button className="primary" disabled={busy}>
              Iniciar sesión
            </button>
          </form>
          {error && <p className="error">{error}</p>}
        </Dialogo>
      )}
      {manual && (
        <Dialogo
          titulo="manual-title"
          cerrar={() => setManual(undefined)}
          ocupado={busy}
          clase="registro-manual"
          focoInicial='input[name="hours"]'
        >
          <button className="close" aria-label="Cerrar" onClick={() => setManual(undefined)}>
            ×
          </button>
          <div className="eyebrow">REGISTRO MANUAL</div>
          <h2 id="manual-title">Sumar tiempo</h2>
          <p>{manual.name}</p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const d = new FormData(e.currentTarget);
              if (
                await act('ADD', {
                  cardId: manual.id,
                  id: crypto.randomUUID(),
                  seconds: (Number(d.get('hours')) * 60 + Number(d.get('minutes'))) * 60,
                  note: d.get('note'),
                })
              )
                setManual(undefined);
            }}
          >
            <div className="two">
              <label>
                Horas
                <input
                  name="hours"
                  type="number"
                  min="0"
                  max="24"
                  defaultValue={Math.floor((state.manualMinutes ?? 15) / 60)}
                  required
                />
              </label>
              <label>
                Minutos
                <input
                  name="minutes"
                  type="number"
                  min="0"
                  max="59"
                  defaultValue={(state.manualMinutes ?? 15) % 60}
                  required
                />
              </label>
            </div>
            <label>
              Nota opcional
              <input name="note" maxLength={200} placeholder="¿En qué trabajaste?" />
            </label>
            <button className="primary wide" disabled={busy}>
              {busy ? 'Guardando…' : 'Sumar al registro'}
            </button>
          </form>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </Dialogo>
      )}
    </div>
  );
}
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
