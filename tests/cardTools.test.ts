import test from 'node:test';
import assert from 'node:assert/strict';
import { cardTools, httpUrl } from '../src/cardTools.ts';
import { initial, comment, type State } from '../src/model.ts';
const cardId = 'a'.repeat(24),
  member = 'b'.repeat(24),
  action = 'c'.repeat(24),
  board = 'd'.repeat(24);
type Llamada = {
  path: string;
  method: string;
  body?: { text?: string; value?: string; cover?: object; image?: string; idList?: string };
};
function setup() {
  const state: State = { ...initial(), member: { id: member, name: 'Prueba' } };
  const calls: Llamada[] = [];
  let author = member;
  const api = async (path: string, method = 'GET', body?: object) => {
    calls.push({ path, method, body });
    if (path.startsWith('actions/'))
      return { idMemberCreator: author, data: { card: { id: cardId }, text: 'Comentario normal' } };
    if (path.includes('?fields=id,name,url'))
      return { id: cardId, idBoard: board, name: 'Tarjeta', url: 'https://trello.com/c/AbCd1234' };
    if (path.startsWith('cards/') && method === 'PUT' && !path.includes('comments'))
      return { id: cardId, ...body };
    return method === 'GET' ? [] : { id: action, ...body };
  };
  return {
    state,
    calls,
    api,
    save: async () => {},
    setAuthor: (id: string) => {
      author = id;
    },
  };
}
test('Comentarios normales conservan Markdown y solo permiten editar al autor de la tarjeta', async () => {
  const s = setup();
  const text = 'Texto\n```sql\nselect 1;\n```';
  await cardTools({ type: 'CARD_COMMENT', cardId, text }, s.state, s.api, s.save);
  assert.equal(s.calls[0].body.text, text);
  assert.match(s.calls[0].path, /actions\/comments$/);
  await cardTools(
    { type: 'CARD_COMMENT_EDIT', cardId, commentId: action, text: 'Editado' },
    s.state,
    s.api,
    s.save,
  );
  s.setAuthor('otra');
  await assert.rejects(
    () =>
      cardTools(
        { type: 'CARD_COMMENT_EDIT', cardId, commentId: action, text: 'No' },
        s.state,
        s.api,
        s.save,
      ),
    /tus comentarios/,
  );
});
test('Adjuntos usan multipart y rechazan enlaces ejecutables y archivos demasiado grandes', async () => {
  const s = setup();
  await cardTools(
    {
      type: 'CARD_ATTACHMENT',
      cardId,
      name: 'prueba.txt',
      base64: btoa('hola'),
      mimeType: 'text/plain',
    },
    s.state,
    s.api,
    s.save,
  );
  assert.ok(s.calls[0].body instanceof FormData);
  const archivo = s.calls[0].body.get('file');
  assert.ok(archivo instanceof Blob);
  assert.equal(await archivo.text(), 'hola');
  assert.equal(s.calls[0].body.get('setCover'), 'false');
  assert.throws(() => httpUrl('javascript:alert(1)'));
  await assert.rejects(
    () =>
      cardTools(
        { type: 'CARD_ATTACHMENT', cardId, name: 'x', base64: 'A'.repeat(14000001) },
        s.state,
        s.api,
        s.save,
      ),
    /10 MB/,
  );
});
test('Miembros, portadas y stickers se modifican por operaciones específicas', async () => {
  const s = setup();
  await cardTools(
    { type: 'CARD_UPDATE', cardId, memberId: member, add: true },
    s.state,
    s.api,
    s.save,
  );
  assert.equal(s.calls[0].body.value, member);
  await cardTools({ type: 'CARD_UPDATE', cardId, color: 'pink' }, s.state, s.api, s.save);
  assert.deepEqual(s.calls[1].body.cover, { color: 'pink', size: 'normal', brightness: 'light' });
  await assert.rejects(
    () => cardTools({ type: 'CARD_UPDATE', cardId, color: 'magenta' }, s.state, s.api, s.save),
    /no admitido/,
  );
  await cardTools({ type: 'CARD_STICKER', cardId, image: 'taco-cool' }, s.state, s.api, s.save);
  assert.equal(s.calls.at(-1).body.image, 'taco-cool');
});
test('Las notas generales aparecen en el comentario único sin sumar tiempo', () => {
  const state = initial();
  state.focusNotes = [
    { id: 'nota', cardId, text: 'Revisar mañana', date: new Date().toISOString() },
  ];
  assert.match(comment(state, cardId), /Total acumulado: 0 min/);
  assert.match(comment(state, cardId), /Revisar mañana/);
  assert.equal(state.entries.length, 0);
});

test('Crear tarjeta valida destino y selecciones antes de publicar y conserva el resultado', async () => {
  const state = initial(),
    calls: Llamada[] = [];
  let closed = false;
  const list = 'e'.repeat(24),
    label = 'f'.repeat(24);
  const api = async (path: string, method = 'GET', body?: object) => {
    calls.push({ path, method, body });
    if (path.startsWith('lists/')) return { idBoard: board, closed };
    if (path.includes('/members')) return [{ id: member }];
    if (path.includes('/labels')) return [{ id: label }];
    return { id: cardId, idBoard: board, ...body };
  };
  const message = {
    type: 'CARD_CREATE',
    boardId: board,
    listId: list,
    name: 'Nueva tarea',
    desc: '**Detalle**',
    members: [member],
    labels: [label],
  };
  let saved = 0;
  const result = await cardTools(message, state, api, async () => {
    saved++;
  });
  assert.ok(result && typeof result === 'object' && 'id' in result);
  assert.equal(result.id, cardId);
  assert.equal(saved, 1);
  assert.equal(state.cards.length, 1);
  assert.equal(calls.find((c) => c.method === 'POST').body.idList, list);
  closed = true;
  await assert.rejects(() => cardTools(message, state, api, async () => {}), /archivada/);
  closed = false;
  await assert.rejects(
    () => cardTools({ ...message, members: ['9'.repeat(24)] }, state, api, async () => {}),
    /no pertenecen/,
  );
  await assert.rejects(
    () => cardTools({ ...message, name: ' ' }, state, api, async () => {}),
    /Escribí/,
  );
  assert.equal(calls.filter((c) => c.method === 'POST').length, 1);
});
