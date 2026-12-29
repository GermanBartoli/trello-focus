import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'vite';
test('Web independiente: credenciales aisladas, persistencia y cargas serializadas sin Chrome', async () => {
  const memory = new Map<string, string>(),
    events = new EventTarget();
  let lock: Promise<unknown> = Promise.resolve();
  let solicitudes = 0;
  const timers: (() => void)[] = [];
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => memory.set(key, value),
      removeItem: (key: string) => memory.delete(key),
    },
  });
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      locks: {
        request: (_name: string, fn: () => unknown) => {
          solicitudes++;
          const pending = lock.then(fn);
          lock = pending.catch(() => {});
          return pending;
        },
      },
    },
  });
  Object.assign(globalThis, { window: events, location: { href: 'https://prueba.example/' } });
  const originalInterval = globalThis.setInterval;
  Object.assign(globalThis, {
    setInterval: (fn: () => void) => {
      timers.push(fn);
      return 1;
    },
  });
  const member = 'a'.repeat(24),
    cardId = 'b'.repeat(24);
  let remote: { id: string; idMemberCreator: string; data: { text: string } };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options: RequestInit = {}) => {
    assert.ok((new Headers(options.headers).get('Authorization') ?? '').startsWith('OAuth '));
    assert.ok(String(url).startsWith('https://api.trello.com/1/'));
    if (String(url).includes('members/me?'))
      return Response.json({ id: member, fullName: 'Cuenta simulada' });
    if (String(url).includes('filter=commentCard')) return Response.json(remote ? [remote] : []);
    if (String(url).includes('/actions/comments')) {
      remote = {
        id: 'comentario',
        idMemberCreator: member,
        data: { text: JSON.parse(String(options.body)).text },
      };
      return Response.json(remote);
    }
    if (options.method === 'PUT') {
      remote.data.text = JSON.parse(String(options.body)).text;
      return Response.json(remote);
    }
    if (String(url).includes('/actions/')) return Response.json(remote);
    if (String(url).includes('/cards/'))
      return Response.json({
        id: cardId,
        name: 'Prueba',
        url: 'https://trello.com/c/AbCd1234',
        idMembers: [member],
      });
    throw Error('Petición no simulada');
  };
  try {
    const result = await build({
      configFile: false,
      publicDir: false,
      logLevel: 'silent',
      build: {
        write: false,
        lib: { entry: 'src/webRuntime.ts', formats: ['es'], fileName: 'web-test' },
        rollupOptions: { output: { inlineDynamicImports: true } },
      },
    });
    assert.ok(Array.isArray(result));
    const cargarModulo = (sufijo = '') =>
      import(
        'data:text/javascript;base64,' +
          Buffer.from(result[0].output[0].code + sufijo).toString('base64')
      );
    const runtime = await cargarModulo();
    assert.equal(globalThis.chrome, undefined);
    let liberar!: () => void;
    lock = new Promise<void>((resolve) => {
      liberar = resolve;
    });
    const antes = solicitudes;
    for (let segundo = 0; segundo < 5; segundo++) timers[0]();
    assert.equal(
      solicitudes - antes,
      1,
      'Un bloqueo prolongado admite un solo tick pendiente por pestaña.',
    );
    liberar();
    await lock;
    await new Promise((resolve) => setImmediate(resolve));
    timers[0]();
    await lock;
    assert.equal(
      solicitudes - antes,
      2,
      'El reloj vuelve a actualizarse después de liberar el bloqueo.',
    );
    await runtime.webRequest('SETTINGS', { minutes: 35, manualMinutes: 45, notifications: false });
    await runtime.webRequest('CONNECT', {
      credentials: { key: 'a'.repeat(32), token: 'solo-prueba' },
    });
    await Promise.all([
      runtime.webRequest('ADD', { cardId, seconds: 600, id: 'uno' }),
      runtime.webRequest('ADD', { cardId, seconds: 1800, id: 'dos' }),
    ]);
    const state = await runtime.webRequest('STATE');
    assert.equal(state.entries.length, 2);
    assert.equal(state.minutes, 35);
    assert.equal(state.manualMinutes, 45);
    assert.match(remote.data.text, /40 min/);
    assert.equal(state.credentialsStored, true);
    assert.equal(state.credentials, undefined);
    assert.ok([...memory.keys()].every((key) => key.startsWith('trello-focus-web:')));
    // Cambiar la URL sin agregar un fragmento permite recargar el módulo también en Bun.
    const reloaded = await cargarModulo('\n// recarga');
    assert.notEqual(reloaded, runtime);
    assert.equal((await reloaded.webRequest('STATE')).entries.length, 2);
    await reloaded.webRequest('START', { cardId });
    const stored = JSON.parse(memory.get('trello-focus-web:state')!);
    stored.session.end = Date.now() - 120000;
    memory.set('trello-focus-web:state', JSON.stringify(stored));
    await timers[0]();
    await lock;
    assert.equal((await reloaded.webRequest('STATE')).session.review, true);
    await reloaded.webRequest('CANCEL');
    await reloaded.webRequest('DISCONNECT');
    assert.equal(memory.has('trello-focus-web:credentials'), false);
    assert.equal((await reloaded.webRequest('STATE')).entries.length, 2);
    // La recuperación conserva el original y no necesita contactar Trello.
    const damaged = '{historial incompleto';
    memory.set('trello-focus-web:state', damaged);
    memory.set(
      'trello-focus-web:credentials',
      JSON.stringify({ key: 'prueba', token: 'solo-simulación' }),
    );
    await assert.rejects(runtime.webRequest('STATE'), /datos locales están dañados/);
    assert.equal((await runtime.webRequest('EXPORT_RECOVERY')).state, damaged);
    const storage = globalThis.localStorage;
    const originalSet = storage.setItem;
    storage.setItem = (key: string, value: string) => {
      if (key.includes('storageRecoveryBackup')) throw Error('Sin espacio');
      originalSet(key, value);
    };
    await assert.rejects(runtime.webRequest('RECOVER_STATE'), /No se pudo guardar el respaldo/);
    assert.equal(memory.get('trello-focus-web:state'), damaged);
    storage.setItem = originalSet;
    globalThis.fetch = async () => {
      throw Error('La recuperación no debe contactar Trello');
    };
    const recovered = await runtime.webRequest('RECOVER_STATE');
    assert.equal(recovered.entries.length, 0);
    assert.equal(recovered.recoveryBackupAvailable, true);
    assert.equal(JSON.parse(memory.get('trello-focus-web:credentials')!).token, 'solo-simulación');
    assert.equal((await runtime.webRequest('EXPORT_RECOVERY')).state, damaged);
    await runtime.webRequest('DISCONNECT');
    await assert.rejects(runtime.webRequest('RECOVER_STATE'), /no necesita restablecerse/);
    memory.set('trello-focus-web:state', '{}');
    await assert.rejects(runtime.webRequest('STATE'), /datos locales están dañados/);
    await runtime.webRequest('RECOVER_STATE');
    assert.equal(
      [...memory.keys()].filter((key) => key.startsWith('trello-focus-web:storageRecoveryBackup:'))
        .length,
      2,
    );
  } finally {
    globalThis.setInterval = originalInterval;
    globalThis.fetch = originalFetch;
  }
});
