const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { io } = require('socket.io-client');

const TEST_PORT = 3099;
const BASE_URL = `http://localhost:${TEST_PORT}`;
const TEST_DB_PATH = path.join(__dirname, '..', 'data', 'test-integration.sqlite');

function cleanupTestDbFiles() {
  const files = [
    TEST_DB_PATH,
    `${TEST_DB_PATH}-wal`,
    `${TEST_DB_PATH}-shm`
  ];
  for (const file of files) {
    fs.rmSync(file, { force: true });
  }
}

async function waitForServerReady(url, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/state`);
      if (res.ok) {
        return;
      }
    } catch (_) {
      // Serwer jeszcze startuje
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Serwer testowy nie uruchomił się w czasie ${timeoutMs} ms.`);
}

function connectClient() {
  return new Promise((resolve, reject) => {
    const socket = io(BASE_URL, {
      transports: ['websocket'],
      reconnection: false
    });

    const timer = setTimeout(() => {
      socket.disconnect();
      reject(new Error('Przekroczono czas oczekiwania na połączenie Socket.io.'));
    }, 5000);

    socket.once('state:init', (initPayload) => {
      clearTimeout(timer);
      resolve({ socket, initPayload });
    });

    socket.once('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function emitUpdate(socket, payload) {
  return new Promise((resolve) => {
    socket.emit('variable:update', payload, (response) => {
      resolve(response);
    });
  });
}

test('Kompleksowa weryfikacja aplikacji monitorowania zmiennych procesowych', async (t) => {
  cleanupTestDbFiles();

  const serverProcess = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      DB_PATH: TEST_DB_PATH
    },
    stdio: 'pipe'
  });

  t.after(async () => {
    serverProcess.kill('SIGTERM');
    await new Promise((resolve) => serverProcess.once('exit', resolve));
    cleanupTestDbFiles();
  });

  await waitForServerReady(BASE_URL);

  await t.test('1. Routing HTTP: przekierowanie na /dashboard oraz walidacja parametru :nrstacji', async () => {
    const rootRes = await fetch(`${BASE_URL}/`, { redirect: 'manual' });
    assert.equal(rootRes.status, 302);
    assert.equal(rootRes.headers.get('location'), '/dashboard');

    const dashboardRes = await fetch(`${BASE_URL}/dashboard`);
    assert.equal(dashboardRes.status, 200);

    const lowercaseStationRes = await fetch(`${BASE_URL}/stacja/st-01`, { redirect: 'manual' });
    assert.equal(lowercaseStationRes.status, 302);
    assert.equal(lowercaseStationRes.headers.get('location'), '/stacja/ST-01');

    const validStationRes = await fetch(`${BASE_URL}/stacja/ST-01`);
    assert.equal(validStationRes.status, 200);

    const xssStationRes = await fetch(`${BASE_URL}/stacja/ST%3Cscript%3E`);
    assert.equal(xssStationRes.status, 400);

    const tooLongStationRes = await fetch(`${BASE_URL}/stacja/STANOWISKO_NUMER_123456789`);
    assert.equal(tooLongStationRes.status, 400);
  });

  await t.test('2. Inicjalizacja bazy danych: 3 zmienne procesowe z wartościami domyślnymi', async () => {
    const res = await fetch(`${BASE_URL}/api/state`);
    assert.equal(res.status, 200);

    const data = await res.json();
    assert.equal(data.currentState.length, 3);
    assert.deepEqual(
      data.currentState.map((v) => v.variable_key),
      ['temperatura', 'cisnienie', 'predkosc_linii']
    );
    assert.equal(data.history.length, 0);
  });

  await t.test('3. Walidacja po stronie serwera: odrzucanie błędnych typów, NaN, Infinity i przekroczeń zakresu', async () => {
    const { socket } = await connectClient();
    t.after(() => socket.disconnect());

    const invalidInputs = [
      { stationId: 'ST-01', variableKey: 'temperatura', rawValue: '' },
      { stationId: 'ST-01', variableKey: 'temperatura', rawValue: '   ' },
      { stationId: 'ST-01', variableKey: 'temperatura', rawValue: 'NaN' },
      { stationId: 'ST-01', variableKey: 'temperatura', rawValue: 'Infinity' },
      { stationId: 'ST-01', variableKey: 'temperatura', rawValue: 'abc123' },
      { stationId: 'ST-01', variableKey: 'temperatura', rawValue: '500' },
      { stationId: 'ST-01', variableKey: 'cisnienie', rawValue: '-1.5' },
      { stationId: 'ST-01', variableKey: 'nieznana_zmienna', rawValue: '10' },
      { stationId: 'INVALID!@#', variableKey: 'temperatura', rawValue: '25' }
    ];

    for (const payload of invalidInputs) {
      const ack = await emitUpdate(socket, payload);
      assert.equal(ack.ok, false, `Oczekiwano odrzucenia dla: ${JSON.stringify(payload)}`);
      assert.ok(typeof ack.error === 'string' && ack.error.length > 0);
    }

    const commaDecimalAck = await emitUpdate(socket, {
      stationId: 'st-01',
      variableKey: 'temperatura',
      rawValue: '26,75'
    });
    assert.equal(commaDecimalAck.ok, true);
    assert.equal(commaDecimalAck.latestChange.new_value, 26.75);
    assert.equal(commaDecimalAck.latestChange.station_id, 'ST-01');
  });

  await t.test('4. Komunikacja dwukierunkowa: rozgłaszanie zmian w czasie rzeczywistym między klientami', async () => {
    const operator = await connectClient();
    const dashboard = await connectClient();
    t.after(() => {
      operator.socket.disconnect();
      dashboard.socket.disconnect();
    });

    const broadcastPromise = new Promise((resolve) => {
      dashboard.socket.once('state:updated', (payload) => resolve(payload));
    });

    const ack = await emitUpdate(operator.socket, {
      stationId: 'ST-02',
      variableKey: 'cisnienie',
      rawValue: '8.25'
    });

    assert.equal(ack.ok, true);

    const broadcasted = await broadcastPromise;
    assert.equal(broadcasted.latestChange.variable_key, 'cisnienie');
    assert.equal(broadcasted.latestChange.new_value, 8.25);
    assert.equal(broadcasted.latestChange.station_id, 'ST-02');

    const pressureState = broadcasted.currentState.find((v) => v.variable_key === 'cisnienie');
    assert.equal(pressureState.current_value, 8.25);
  });

  await t.test('5. Współbieżność zapisu: 9 równoległych aktualizacji z 3 stanowisk bez błędów transakcji', async () => {
    const c1 = await connectClient();
    const c2 = await connectClient();
    const c3 = await connectClient();
    t.after(() => {
      c1.socket.disconnect();
      c2.socket.disconnect();
      c3.socket.disconnect();
    });

    const concurrentRequests = [
      emitUpdate(c1.socket, { stationId: 'ST-01', variableKey: 'predkosc_linii', rawValue: '50' }),
      emitUpdate(c2.socket, { stationId: 'ST-02', variableKey: 'predkosc_linii', rawValue: '55' }),
      emitUpdate(c3.socket, { stationId: 'ST-03', variableKey: 'predkosc_linii', rawValue: '60' }),
      emitUpdate(c1.socket, { stationId: 'ST-01', variableKey: 'temperatura', rawValue: '30' }),
      emitUpdate(c2.socket, { stationId: 'ST-02', variableKey: 'temperatura', rawValue: '31' }),
      emitUpdate(c3.socket, { stationId: 'ST-03', variableKey: 'temperatura', rawValue: '32' }),
      emitUpdate(c1.socket, { stationId: 'ST-01', variableKey: 'cisnienie', rawValue: '7.1' }),
      emitUpdate(c2.socket, { stationId: 'ST-02', variableKey: 'cisnienie', rawValue: '7.2' }),
      emitUpdate(c3.socket, { stationId: 'ST-03', variableKey: 'cisnienie', rawValue: '7.3' })
    ];

    const results = await Promise.all(concurrentRequests);
    for (const res of results) {
      assert.equal(res.ok, true, `Błąd współbieżnego zapisu: ${res.error}`);
    }

    const stateRes = await fetch(`${BASE_URL}/api/state`);
    const finalData = await stateRes.json();

    const speedHistoryDesc = finalData.history.filter((h) => h.variable_key === 'predkosc_linii');
    assert.equal(speedHistoryDesc.length, 3);

    // weryfikacja ciągłości łańcucha previous_value -> new_value w historii SQLite
    for (let i = 0; i < speedHistoryDesc.length - 1; i += 1) {
      assert.equal(
        speedHistoryDesc[i].previous_value,
        speedHistoryDesc[i + 1].new_value,
        'Przerwana ciągłość wartości poprzednich w dzienniku zmian'
      );
    }
  });
});
