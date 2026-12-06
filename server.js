const http = require('http');
const path = require('path');
const express = require('express');
const { Server } = require('socket.io');

const { PORT } = require('./src/config');
const { initDatabase, closeDatabase } = require('./src/db');
const routes = require('./src/routes');
const { registerSocketHandlers } = require('./src/sockets');

async function bootstrap() {
  await initDatabase();
  console.log('[DB] Baza danych SQLite zainicjalizowana pomyślnie.');

  const app = express();
  const httpServer = http.createServer(app);
  const io = new Server(httpServer);

  app.disable('x-powered-by');
  app.use(express.json());
  app.use(express.static(path.join(__dirname, 'public')));
  app.use('/', routes);

  app.use((req, res) => {
    res.status(404).send('Nie znaleziono żądanego zasobu (404).');
  });

  app.use((err, req, res, next) => {
    console.error('[HTTP] Nieobsłużony błąd serwera:', err);
    res.status(500).json({ error: 'Wewnętrzny błąd serwera.' });
  });

  registerSocketHandlers(io);

  httpServer.listen(PORT, () => {
    console.log(`[SERVER] Aplikacja uruchomiona pod adresem http://localhost:${PORT}`);
    console.log(`[SERVER] Dashboard: http://localhost:${PORT}/dashboard`);
    console.log(`[SERVER] Przykładowe stanowisko: http://localhost:${PORT}/stacja/ST-01`);
  });

  const gracefulShutdown = async (signal) => {
    console.log(`[SERVER] Otrzymano sygnał ${signal}. Zamykanie serwera...`);
    io.close();
    httpServer.close(async () => {
      try {
        await closeDatabase();
        console.log('[DB] Połączenie z bazą SQLite zostało zamknięte.');
        process.exit(0);
      } catch (err) {
        console.error('[DB] Błąd podczas zamykania bazy:', err);
        process.exit(1);
      }
    });
  };

  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  console.error('[FATAL] Krytyczny błąd podczas uruchamiania aplikacji:', err);
  process.exit(1);
});
