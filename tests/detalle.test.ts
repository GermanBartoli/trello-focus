import test from 'node:test';
import assert from 'node:assert/strict';
import { cardTools, type SolicitudTarjeta } from '../src/cardTools.ts';
import { initial } from '../src/model.ts';

const boardId = 'b'.repeat(24),
  cardId = 'c'.repeat(24),
  miembro = 'a'.repeat(24),
  adjunto = 'd'.repeat(24);
function escenario() {
  const state = initial();
  state.member = { id: miembro, name: 'Prueba' };
  const llamadas: { ruta: string; metodo: string; datos?: object }[] = [];
  const api = async (ruta: string, metodo = 'GET', datos?: object) => {
    llamadas.push({ ruta, metodo, datos });
    if (ruta.startsWith('members/me/')) throw Error('Sin stickers personalizados');
    if (ruta.startsWith('actions/'))
      return { idMemberCreator: miembro, data: { card: { id: cardId }, text: 'TF:v1:registro' } };
    if (ruta.includes('/members?')) return [{ id: miembro, fullName: 'Prueba' }];
    if (ruta.includes('/lists?')) return [{ id: 'lista', name: 'Pendientes' }];
    if (ruta.includes('/labels?')) return [{ id: 'etiqueta' }];
    if (ruta.startsWith('cards/' + cardId + '?') || metodo === 'PUT')
      return { id: cardId, idBoard: boardId, name: 'Tarea', url: 'https://ejemplo.test', ...datos };
    return [];
  };
  const enviar = (mensaje: SolicitudTarjeta) =>
    cardTools({ boardId, cardId, ...mensaje }, state, api, async () => {});
  return { enviar, llamadas, state };
}
test('Recupera las opciones y los detalles aun si faltan stickers personalizados', async () => {
  const { enviar, state } = escenario();
  assert.deepEqual(await enviar({ type: 'BOARD_OPTIONS' }), {
    members: [{ id: miembro, fullName: 'Prueba' }],
    lists: [{ id: 'lista', name: 'Pendientes' }],
    labels: [{ id: 'etiqueta' }],
  });
  await enviar({ type: 'CARD_DETAILS' });
  const detalle = await enviar({ type: 'CARD_DETAILS' });
  assert.equal(state.cards.length, 1);
  assert.deepEqual(detalle, {
    card: state.cards[0],
    members: [{ id: miembro, fullName: 'Prueba' }],
    comments: [],
    attachments: [],
    stickers: [],
    customStickers: [],
    lists: [{ id: 'lista', name: 'Pendientes' }],
  });
});
test('Actualiza descripción y portada, agrega un enlace y quita el sticker solicitado', async () => {
  const { enviar, llamadas } = escenario();
  await enviar({ type: 'CARD_DETAILS' });
  await enviar({ type: 'CARD_UPDATE', desc: 'Nueva', coverAttachment: adjunto });
  assert.deepEqual(llamadas.at(-1)?.datos, {
    desc: 'Nueva',
    cover: { idAttachment: adjunto, size: 'normal', brightness: 'light' },
  });
  await enviar({ type: 'CARD_ATTACHMENT', url: 'https://ejemplo.test', name: 'Documento' });
  assert.deepEqual(llamadas.at(-1)?.datos, {
    url: 'https://ejemplo.test/',
    name: 'Documento',
    setCover: false,
  });
  await enviar({ type: 'CARD_STICKER_REMOVE', stickerId: adjunto });
  assert.equal(llamadas.at(-1)?.metodo, 'DELETE');
  assert.equal(llamadas.at(-1)?.ruta, 'cards/' + cardId + '/stickers/' + adjunto);
});
test('Los datos inválidos y el comentario reservado no generan escrituras', async () => {
  const { enviar, llamadas } = escenario();
  await assert.rejects(enviar({ type: 'BOARD_OPTIONS', boardId: '!' }), /Identificador/);
  await assert.rejects(enviar({ type: 'CARD_UPDATE', desc: 'x'.repeat(16385) }), /Descripción/);
  await assert.rejects(
    enviar({ type: 'CARD_COMMENT_EDIT', commentId: adjunto, text: 'Cambio' }),
    /registro de Trello Focus/,
  );
  await assert.rejects(enviar({ type: 'DESCONOCIDA' }), /no permitida/);
  assert.ok(llamadas.every((c) => c.metodo === 'GET'));
});

test('Las estadísticas ordenan las tarjetas y tableros por tiempo real sin incluir otros registros', async () => {
  const { weeklyStats } = await import('../src/weeklyStats.ts');
  const { matchesExtra, cardPanelState } = await import('../src/model.ts');
  const { state } = escenario();
  const ahora = new Date('2026-10-14T15:00:00Z');
  state.boards = [
    { id: boardId, name: 'Uno' },
    { id: 'otro', name: 'Dos' },
  ];
  state.cards = [
    {
      id: cardId,
      name: 'A',
      url: 'https://ejemplo.test/a',
      idBoard: boardId,
      labels: [{ id: 'roja', name: 'Roja' }],
    },
    { id: 'otra', name: 'B', url: 'https://ejemplo.test/b', idBoard: 'otro' },
  ];
  state.entries = state.cards.map((c, i) => ({
    id: c.id,
    cardId: c.id,
    note: '',
    kind: 'manual',
    date: ahora.toISOString(),
    seconds: (i + 1) * 60,
  }));
  assert.equal(cardPanelState(state, cardId).total, 60);
  assert.ok(matchesExtra(state.cards[0], { person: '', label: 'roja', due: '', completion: '' }));
  const semana = weeklyStats(state, 0, ahora);
  assert.deepEqual(
    semana.cards.map((c) => c.name),
    ['B', 'A'],
  );
  assert.deepEqual(
    semana.boards.map((b) => b.seconds),
    [120, 60],
  );
});
test('Al crear una tarjeta se conserva el resto del tablero y se evita duplicar el resultado', async () => {
  const estado = initial(),
    lista = 'l'.repeat(24);
  estado.cards = [
    { id: 'otra', url: 'https://ejemplo.test/otra', name: 'Anterior' },
    { id: cardId, url: 'https://ejemplo.test/actual', name: 'Copia previa' },
  ];
  const api = async (ruta: string) =>
    ruta.startsWith('lists/')
      ? { idBoard: boardId }
      : ruta === 'cards'
        ? { id: cardId, name: 'Nueva', url: 'https://ejemplo.test/actual' }
        : [];
  await cardTools(
    { type: 'CARD_CREATE', name: 'Nueva', boardId, listId: lista },
    estado,
    api,
    async () => {},
  );
  assert.deepEqual(
    estado.cards.map((c) => c.name),
    ['Anterior', 'Nueva'],
  );
});
