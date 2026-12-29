import { Dialogo } from './Dialogo';
import { useCallback, useEffect, useRef, useState } from 'react';
import { request } from './bridge';
import { Markdown, MarkdownEditor, safeLink } from './MarkdownEditor';
import type { Attachment, CardComment, CardDetails } from './cardTools';
import type { State } from './model';
type Props = {
  cardId: string;
  state: State;
  act: (type: string, fields: object) => Promise<boolean>;
};
const colors = [
  ['green', 'Verde', '#4bce97'],
  ['pink', 'Rosa', '#e774bb'],
  ['red', 'Rojo', '#f87168'],
  ['purple', 'Violeta', '#9f8fef'],
  ['yellow', 'Amarillo', '#f5cd47'],
  ['blue', 'Azul', '#579dff'],
];
export function CardWorkspace({ cardId, state, act }: Props) {
  const [details, setDetails] = useState<CardDetails>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editor, setEditor] = useState<{
    kind: 'trello' | 'focus';
    id: string;
    text: string;
    existing: boolean;
  }>();
  const [properties, setProperties] = useState(false);
  const [link, setLink] = useState('');
  const [sticker, setSticker] = useState('taco-cool');
  const live = useRef(true);
  const load = useCallback(async () => {
    try {
      const d = await request<CardDetails>('CARD_DETAILS', { cardId });
      if (live.current) {
        setDetails(d);
        setError('');
      }
    } catch (e) {
      if (live.current) setError(e instanceof Error ? e.message : 'No se pudo cargar la tarjeta.');
    }
  }, [cardId]);
  useEffect(() => {
    live.current = true;
    void load();
    return () => {
      live.current = false;
    };
  }, [load]);
  async function perform(type: string, fields: object = {}) {
    if (busy) return false;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await request(type, { cardId, ...fields });
      setNotice('Cambio guardado en Trello.');
      await load();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar.');
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function upload(file: File) {
    if (file.size > 10 * 1024 * 1024) throw Error('El archivo supera 10 MB.');
    setBusy(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(',')[1]);
        r.onerror = () => reject(Error('No se pudo leer el archivo.'));
        r.readAsDataURL(file);
      });
      const result = await request<Attachment>('CARD_ATTACHMENT', {
        cardId,
        name: file.name,
        mimeType: file.type,
        base64,
        requestId: crypto.randomUUID(),
      });
      await load();
      return result;
    } finally {
      setBusy(false);
    }
  }
  const comments = details?.comments.filter((c) => !c.data.text.includes('TF:v1:')) ?? [];
  const notes = (state.focusNotes ?? []).filter((n) => n.cardId === cardId);
  function editComment(c: CardComment) {
    setError('');
    setEditor({ kind: 'trello', id: c.id, text: c.data.text, existing: true });
  }
  return (
    <section className="card-workspace">
      <div className="section-title">
        <h2>Tu tarjeta en Trello</h2>
        <button disabled={busy} onClick={() => void load()}>
          Actualizar detalle
        </button>
      </div>
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      <div className="actions">
        <button
          className="primary"
          disabled={busy || !details}
          onClick={() => {
            setError('');
            setEditor({ kind: 'trello', id: crypto.randomUUID(), text: '', existing: false });
          }}
        >
          Crear comentario en Trello
        </button>
        <button
          disabled={busy}
          onClick={() => {
            setError('');
            setEditor({ kind: 'focus', id: crypto.randomUUID(), text: '', existing: false });
          }}
        >
          Agregar nota a Trello Focus
        </button>
        <button disabled={!details || busy} onClick={() => setProperties(true)}>
          Editar tarjeta
        </button>
      </div>
      {details && (
        <>
          <div
            className="cover-preview"
            style={{
              backgroundColor:
                colors.find((c) => c[0] === details.card.cover?.color)?.[2] ?? '#edf5e7',
            }}
          >
            <strong>{details.card.name}</strong>
            {details.card.cover?.idAttachment && <small>Portada: imagen adjunta</small>}
          </div>
          <Markdown text={details.card.desc ?? ''} />
          <div className="card-tools-grid">
            <section>
              <h3>Miembros</h3>
              {details.members.map((m) => (
                <label className="check" key={m.id}>
                  <input
                    type="checkbox"
                    checked={details.card.idMembers?.includes(m.id) ?? false}
                    disabled={busy}
                    onChange={(e) =>
                      void perform('CARD_UPDATE', { memberId: m.id, add: e.target.checked })
                    }
                  />
                  {m.fullName}
                </label>
              ))}
            </section>
            <section>
              <h3>Color de portada</h3>
              <div className="color-options">
                {colors.map(([color, name, hex]) => (
                  <button
                    key={color}
                    title={name}
                    aria-label={'Portada ' + name}
                    disabled={busy}
                    style={{ background: hex }}
                    onClick={() => void perform('CARD_UPDATE', { color })}
                  >
                    {name}
                  </button>
                ))}
              </div>
              <p>
                Trello ofrece rosa y violeta; no tiene una opción llamada magenta. Una portada usa
                color o imagen.
              </p>
            </section>
          </div>
          <section>
            <h3>Archivos y enlaces adjuntos</h3>
            <div className="attachment-grid">
              {details.attachments.map((a) => (
                <article key={a.id}>
                  {safeLink(a.url) && (
                    <a href={a.url} target="_blank" rel="noreferrer">
                      {a.mimeType?.startsWith('image/') && (
                        <img src={a.url} alt={a.name} loading="lazy" referrerPolicy="no-referrer" />
                      )}
                      {a.name} ↗
                    </a>
                  )}
                  {a.mimeType?.startsWith('image/') && (
                    <button
                      disabled={busy}
                      onClick={() => void perform('CARD_UPDATE', { coverAttachment: a.id })}
                    >
                      Usar como portada
                    </button>
                  )}
                </article>
              ))}
            </div>
            <label>
              Subir foto o documento
              <input
                type="file"
                disabled={busy}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file)
                    try {
                      await upload(file);
                      setNotice('Archivo adjuntado a la tarjeta.');
                    } catch (e) {
                      setError(e instanceof Error ? e.message : 'No se pudo adjuntar.');
                    }
                }}
              />
            </label>
            <form
              className="editor-toolbar"
              onSubmit={async (e) => {
                e.preventDefault();
                if (await perform('CARD_ATTACHMENT', { url: link, requestId: crypto.randomUUID() }))
                  setLink('');
              }}
            >
              <input
                aria-label="URL del adjunto"
                type="url"
                required
                placeholder="https://…"
                value={link}
                onChange={(e) => setLink(e.target.value)}
              />
              <button disabled={busy}>Adjuntar enlace</button>
            </form>
          </section>
          <section>
            <h3>Stickers</h3>
            <div className="actions">
              <select
                aria-label="Sticker"
                value={sticker}
                onChange={(e) => setSticker(e.target.value)}
              >
                <option value="taco-cool">Taco cool</option>
                {details.customStickers.map((s, i) => (
                  <option key={s.id} value={s.id}>
                    Sticker personal {i + 1}
                  </option>
                ))}
              </select>
              <button
                disabled={busy}
                onClick={() =>
                  void perform('CARD_STICKER', { image: sticker, requestId: crypto.randomUUID() })
                }
              >
                Agregar sticker
              </button>
            </div>
            {details.stickers.map((s) => (
              <p key={s.id}>
                {s.image}{' '}
                <button
                  disabled={busy}
                  onClick={() => void perform('CARD_STICKER_REMOVE', { stickerId: s.id })}
                >
                  Quitar sticker
                </button>
              </p>
            ))}
          </section>
        </>
      )}
      <section className="focus-notes">
        <h3>Notas de Trello Focus</h3>
        <p>
          Estas notas no suman minutos. Aparecen dentro del mismo comentario que lleva el total de
          horas.
        </p>
        {notes.map((n) => (
          <article key={n.id}>
            <Markdown text={n.text} />
            <small>{new Date(n.date).toLocaleString('es-AR')}</small>
            <button
              disabled={busy}
              onClick={() => setEditor({ kind: 'focus', id: n.id, text: n.text, existing: true })}
            >
              Editar nota
            </button>
          </article>
        ))}
        {!notes.length && <p>Todavía no hay notas.</p>}
      </section>
      <section className="trello-comments">
        <h3>Comentarios de la tarjeta</h3>
        <p>Comentarios normales de Trello, separados del registro de tiempo.</p>
        {comments.map((c) => (
          <article key={c.id}>
            <strong>{c.memberCreator?.fullName ?? 'Miembro de Trello'}</strong>
            <small>{new Date(c.date).toLocaleString('es-AR')}</small>
            <Markdown text={c.data.text} />
            {c.idMemberCreator === state.member?.id && (
              <button disabled={busy} onClick={() => editComment(c)}>
                Editar comentario
              </button>
            )}
          </article>
        ))}
        {details && !comments.length && <p>No hay comentarios normales en esta tarjeta.</p>}
      </section>
      {editor && (
        <Dialogo
          titulo="comment-title"
          cerrar={() => setEditor(undefined)}
          ocupado={busy}
          clase="editor-modal"
        >
          <button
            className="close"
            aria-label="Cerrar comentario"
            disabled={busy}
            onClick={() => setEditor(undefined)}
          >
            ×
          </button>
          <h2 id="comment-title">
            {editor.kind === 'focus'
              ? 'Nota en Trello Focus'
              : editor.existing
                ? 'Editar comentario de Trello'
                : 'Nuevo comentario en Trello'}
          </h2>
          <MarkdownEditor
            value={editor.text}
            onChange={(text) => setEditor({ ...editor, text })}
            upload={upload}
            disabled={busy}
            maxLength={editor.kind === 'focus' ? 2000 : 16000}
          />
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <button
            className="primary"
            disabled={busy || !editor.text.trim()}
            onClick={async () => {
              if (editor.kind === 'focus') {
                setBusy(true);
                try {
                  if (await act('FOCUS_NOTE_SAVE', { cardId, id: editor.id, text: editor.text })) {
                    setEditor(undefined);
                    await load();
                  } else setError('No se pudo guardar la nota. Revisá el aviso del panel.');
                } finally {
                  setBusy(false);
                }
              } else if (
                await perform(editor.existing ? 'CARD_COMMENT_EDIT' : 'CARD_COMMENT', {
                  commentId: editor.id,
                  requestId: editor.id,
                  text: editor.text,
                })
              )
                setEditor(undefined);
            }}
          >
            {busy
              ? 'Guardando…'
              : editor.kind === 'focus'
                ? 'Guardar en Trello Focus'
                : 'Publicar en Trello'}
          </button>
        </Dialogo>
      )}
      {properties && details && (
        <Dialogo
          titulo="properties-title"
          cerrar={() => setProperties(false)}
          ocupado={busy}
          clase="editor-modal"
        >
          <button
            className="close"
            aria-label="Cerrar edición"
            disabled={busy}
            onClick={() => setProperties(false)}
          >
            ×
          </button>
          <h2 id="properties-title">Editar tarjeta</h2>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const d = new FormData(e.currentTarget);
              if (
                await perform('CARD_UPDATE', {
                  name: d.get('name'),
                  desc: d.get('desc'),
                  idList: d.get('list'),
                })
              )
                setProperties(false);
            }}
          >
            <label>
              Título
              <input name="name" required defaultValue={details.card.name} />
            </label>
            <label>
              Descripción Markdown
              <textarea name="desc" rows={8} defaultValue={details.card.desc} />
            </label>
            <label>
              Lista
              <select name="list" defaultValue={details.card.idList}>
                {details.lists.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button className="primary" disabled={busy}>
              Guardar tarjeta
            </button>
          </form>
        </Dialogo>
      )}
    </section>
  );
}
