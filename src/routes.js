const path = require('path');
const express = require('express');
const { validateStationId } = require('./validator');
const { getCurrentState, getRecentHistory } = require('./db');
const { VARIABLES } = require('./config');

const router = express.Router();
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderStationErrorPage(errorMessage) {
  return `<!DOCTYPE html>
<html lang="pl">
<head>
  <meta charset="UTF-8">
  <title>Błędny identyfikator stanowiska</title>
  <link rel="stylesheet" href="/css/style.css">
</head>
<body>
  <main class="container error-page">
    <section class="panel-card">
      <h1>Nieprawidłowy adres stanowiska</h1>
      <p>${escapeHtml(errorMessage)}</p>
      <p class="muted">Przykładowe poprawne adresy: <code>/stacja/ST-01</code>, <code>/stacja/1</code>, <code>/stacja/LINIA_A</code></p>
      <a class="btn btn-primary" href="/dashboard">Przejdź do panelu Dashboard</a>
    </section>
  </main>
</body>
</html>`;
}

router.get('/', (req, res) => {
  res.redirect('/dashboard');
});

router.get('/dashboard', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'dashboard.html'));
});

router.get('/stacja/:nrstacji', (req, res) => {
  const stationValidation = validateStationId(req.params.nrstacji);

  if (!stationValidation.valid) {
    res.status(400).send(renderStationErrorPage(stationValidation.error));
    return;
  }

  if (req.params.nrstacji !== stationValidation.value) {
    res.redirect(`/stacja/${encodeURIComponent(stationValidation.value)}`);
    return;
  }

  res.sendFile(path.join(PUBLIC_DIR, 'station.html'));
});

router.get('/stacja/*', (req, res) => {
  res.status(400).send(
    renderStationErrorPage(
      'Nieprawidłowy format adresu stanowiska. Identyfikator musi być pojedynczym ciągiem znaków bez ukośników.'
    )
  );
});

router.get('/api/state', async (req, res, next) => {
  try {
    const [currentState, history] = await Promise.all([
      getCurrentState(),
      getRecentHistory()
    ]);

    res.json({
      currentState,
      history,
      variablesConfig: VARIABLES
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
