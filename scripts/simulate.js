const { io } = require('socket.io-client');

const SERVER_URL = process.env.SERVER_URL || 'http://localhost:3000';
const INTERVAL_MS = Number(process.env.SIM_INTERVAL_MS) || 2000;

const STATIONS = [
  { stationId: 'SIM-ST01', variableKey: 'temperatura', maxStep: 1.8 },
  { stationId: 'SIM-ST02', variableKey: 'cisnienie', maxStep: 0.45 },
  { stationId: 'SIM-ST03', variableKey: 'predkosc_linii', maxStep: 3.5 }
];

let variablesConfig = {};
const currentValues = {};
let timerId = null;

function clampAndRound(value, min, max) {
  const clamped = Math.min(max, Math.max(min, value));
  return Math.round((clamped + Number.EPSILON) * 100) / 100;
}

function connectStation(stationId) {
  return new Promise((resolve, reject) => {
    const socket = io(SERVER_URL, {
      reconnection: false
    });

    const timeout = setTimeout(() => {
      socket.disconnect();
      reject(new Error(`Nie można połączyć z serwerem pod adresem ${SERVER_URL}. Upewnij się, że działa "npm start".`));
    }, 4000);

    socket.once('state:init', (payload) => {
      clearTimeout(timeout);
      variablesConfig = payload.variablesConfig || {};
      for (const item of payload.currentState || []) {
        currentValues[item.variable_key] = Number(item.current_value);
      }
      resolve(socket);
    });

    socket.once('connect_error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });
}

async function startSimulation() {
  console.log(`[SIMULATOR] Łączenie 3 wirtualnych stanowisk z ${SERVER_URL}...`);

  const connections = {};
  for (const st of STATIONS) {
    connections[st.stationId] = await connectStation(st.stationId);
    console.log(`[SIMULATOR] Połączono stanowisko ${st.stationId} (zmienna: ${st.variableKey})`);
  }

  console.log(`[SIMULATOR] Rozpoczęto generowanie pomiarów co ${INTERVAL_MS} ms. Naciśnij Ctrl+C, aby zatrzymać.`);

  let turnIndex = 0;

  timerId = setInterval(() => {
    const task = STATIONS[turnIndex % STATIONS.length];
    turnIndex += 1;

    const def = variablesConfig[task.variableKey];
    if (!def) {
      return;
    }

    const base = typeof currentValues[task.variableKey] === 'number'
      ? currentValues[task.variableKey]
      : def.defaultValue;

    const delta = (Math.random() * 2 - 1) * task.maxStep;
    const nextValue = clampAndRound(base + delta, def.min, def.max);

    const socket = connections[task.stationId];
    socket.emit(
      'variable:update',
      {
        stationId: task.stationId,
        variableKey: task.variableKey,
        rawValue: String(nextValue)
      },
      (ack) => {
        if (ack && ack.ok) {
          currentValues[task.variableKey] = ack.latestChange.new_value;
          console.log(
            `[${task.stationId}] ${ack.latestChange.display_name}: ${ack.latestChange.previous_value.toFixed(2)} -> ${ack.latestChange.new_value.toFixed(2)} ${ack.latestChange.unit}`
          );
        } else {
          console.error(`[${task.stationId}] Odrzucono zmianę:`, ack && ack.error);
        }
      }
    );
  }, INTERVAL_MS);

  const shutdown = () => {
    console.log('\n[SIMULATOR] Zatrzymywanie symulacji i rozłączanie stanowisk...');
    if (timerId) {
      clearInterval(timerId);
    }
    for (const socket of Object.values(connections)) {
      socket.disconnect();
    }
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startSimulation().catch((err) => {
  console.error('[SIMULATOR] Błąd:', err.message);
  process.exit(1);
});
