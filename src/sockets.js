const { validateStationId, validateVariableUpdate } = require('./validator');
const { getCurrentState, getRecentHistory, updateVariableTransaction } = require('./db');
const { VARIABLES } = require('./config');

function registerSocketHandlers(io) {
  function broadcastClientCount() {
    io.emit('clients:count', { count: io.engine.clientsCount });
  }

  io.on('connection', async (socket) => {
    console.log(`[SOCKET] Nowe połączenie klienta: ${socket.id}`);
    broadcastClientCount();

    try {
      const [currentState, history] = await Promise.all([
        getCurrentState(),
        getRecentHistory()
      ]);

      socket.emit('state:init', {
        currentState,
        history,
        variablesConfig: VARIABLES
      });
    } catch (err) {
      console.error(`[SOCKET] Błąd inicjalizacji stanu dla ${socket.id}:`, err.message);
      socket.emit('server:error', {
        message: 'Nie udało się pobrać aktualnego stanu procesu z bazy danych.'
      });
    }

    socket.on('variable:update', async (payload, ack) => {
      const respond = typeof ack === 'function' ? ack : () => {};

      if (!payload || typeof payload !== 'object') {
        respond({ ok: false, error: 'Nieprawidłowy format żądania.' });
        return;
      }

      const stationCheck = validateStationId(payload.stationId);
      if (!stationCheck.valid) {
        respond({ ok: false, error: stationCheck.error });
        return;
      }

      const valueCheck = validateVariableUpdate(payload.variableKey, payload.rawValue);
      if (!valueCheck.valid) {
        respond({ ok: false, error: valueCheck.error });
        return;
      }

      try {
        const result = await updateVariableTransaction({
          variableKey: payload.variableKey,
          newValue: valueCheck.value,
          stationId: stationCheck.value
        });

        console.log(
          `[PROCESS] ${result.latestChange.display_name}: ${result.latestChange.previous_value} -> ${result.latestChange.new_value} ${result.latestChange.unit} (Stanowisko: ${stationCheck.value})`
        );

        respond({
          ok: true,
          latestChange: result.latestChange
        });

        io.emit('state:updated', {
          currentState: result.currentState,
          latestChange: result.latestChange
        });
      } catch (err) {
        console.error('[DB] Błąd zapisu transakcji:', err.message);
        respond({
          ok: false,
          error: 'Błąd serwera podczas zapisu danych do bazy.'
        });
      }
    });

    socket.on('disconnect', (reason) => {
      console.log(`[SOCKET] Rozłączono klienta ${socket.id} (${reason})`);
      broadcastClientCount();
    });
  });
}

module.exports = {
  registerSocketHandlers
};
