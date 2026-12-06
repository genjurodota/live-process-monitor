(function initStationView() {
  const NUMERIC_REGEX = /^[+-]?(\d+\.?\d*|\.\d+)$/;

  function extractStationIdFromPath() {
    const segments = window.location.pathname.split('/').filter(Boolean);
    const raw = segments.length >= 2 ? decodeURIComponent(segments[1]) : 'UNKNOWN';
    return raw.toUpperCase();
  }

  function formatTimestamp(isoString) {
    if (!isoString) {
      return '--';
    }
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) {
      return isoString;
    }
    return date.toLocaleString('pl-PL', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    });
  }

  function formatValue(val) {
    return Number(val).toFixed(2);
  }

  const stationId = extractStationIdFromPath();
  document.title = `Stanowisko ${stationId} | Panel Operatorski`;

  const stationBadgeEl = document.getElementById('station-badge');
  const connectionBadgeEl = document.getElementById('connection-badge');
  const connectionTextEl = document.getElementById('connection-text');
  const activeClientsEl = document.getElementById('active-clients');
  const cardsContainerEl = document.getElementById('station-cards');

  stationBadgeEl.textContent = `STANOWISKO: ${stationId}`;

  let variablesConfig = {};
  const cardRefs = {};

  function setConnectionState(isOnline) {
    connectionBadgeEl.classList.toggle('badge--online', isOnline);
    connectionBadgeEl.classList.toggle('badge--offline', !isOnline);
    connectionTextEl.textContent = isOnline ? 'Połączono z serwerem' : 'Brak połączenia';
  }

  function validateLocally(variableKey, rawInput) {
    const def = variablesConfig[variableKey];
    if (!def) {
      return { valid: false, error: 'Brak definicji zmiennej.' };
    }

    const normalized = String(rawInput).trim().replace(',', '.');
    if (normalized.length === 0) {
      return { valid: false, error: 'Wpisz nową wartość przed wysłaniem.' };
    }

    if (!NUMERIC_REGEX.test(normalized)) {
      return { valid: false, error: 'Wartość musi być poprawną liczbą.' };
    }

    const num = Number(normalized);
    if (!Number.isFinite(num)) {
      return { valid: false, error: 'Wartość musi być liczbą skończoną.' };
    }

    const rounded = Math.round((num + Number.EPSILON) * 100) / 100;
    if (rounded < def.min || rounded > def.max) {
      return {
        valid: false,
        error: `Zakres dopuszczalny: od ${def.min} do ${def.max} ${def.unit}.`
      };
    }

    return { valid: true, value: rounded };
  }

  function setCardFeedback(variableKey, message, isError) {
    const ref = cardRefs[variableKey];
    if (!ref) {
      return;
    }
    ref.feedbackEl.textContent = message;
    ref.feedbackEl.classList.remove('feedback-msg--ok', 'feedback-msg--err');
    if (message) {
      ref.feedbackEl.classList.add(isError ? 'feedback-msg--err' : 'feedback-msg--ok');
    }
  }

  function renderCards(currentState) {
    cardsContainerEl.innerHTML = '';

    currentState.forEach((item) => {
      const def = variablesConfig[item.variable_key] || {};

      const article = document.createElement('article');
      article.className = 'panel-card';

      const cardTop = document.createElement('div');
      cardTop.className = 'card-top';

      const nameEl = document.createElement('h3');
      nameEl.className = 'var-name';
      nameEl.textContent = item.display_name;

      const rangeEl = document.createElement('span');
      rangeEl.className = 'var-range';
      rangeEl.textContent = `Zakres: ${def.min} .. ${def.max} ${item.unit}`;

      cardTop.appendChild(nameEl);
      cardTop.appendChild(rangeEl);

      const valueDisplay = document.createElement('div');
      valueDisplay.className = 'value-display';

      const valueNumberEl = document.createElement('span');
      valueNumberEl.className = 'value-number';
      valueNumberEl.style.color = def.color || 'inherit';
      valueNumberEl.textContent = formatValue(item.current_value);

      const valueUnitEl = document.createElement('span');
      valueUnitEl.className = 'value-unit';
      valueUnitEl.textContent = item.unit;

      valueDisplay.appendChild(valueNumberEl);
      valueDisplay.appendChild(valueUnitEl);

      const metaEl = document.createElement('p');
      metaEl.className = 'meta-line';
      metaEl.textContent = `Ostatnia zmiana: ${formatTimestamp(item.updated_at)} (${item.updated_by_station})`;

      const form = document.createElement('form');
      form.className = 'control-form';
      form.noValidate = true;

      const inputRow = document.createElement('div');
      inputRow.className = 'input-row';

      const inputEl = document.createElement('input');
      inputEl.type = 'text';
      inputEl.inputMode = 'decimal';
      inputEl.className = 'value-input';
      inputEl.placeholder = `Nowa wartość (${item.unit})`;
      inputEl.setAttribute('aria-label', `Nowa wartość dla ${item.display_name}`);

      const submitBtn = document.createElement('button');
      submitBtn.type = 'submit';
      submitBtn.className = 'btn btn-primary';
      submitBtn.textContent = 'Zapisz';

      inputRow.appendChild(inputEl);
      inputRow.appendChild(submitBtn);

      const feedbackEl = document.createElement('p');
      feedbackEl.className = 'feedback-msg';

      form.appendChild(inputRow);
      form.appendChild(feedbackEl);

      form.addEventListener('submit', (event) => {
        event.preventDefault();

        if (!socket.connected) {
          setCardFeedback(item.variable_key, 'Brak połączenia z serwerem.', true);
          return;
        }

        const localValidation = validateLocally(item.variable_key, inputEl.value);
        if (!localValidation.valid) {
          setCardFeedback(item.variable_key, localValidation.error, true);
          return;
        }

        submitBtn.disabled = true;
        setCardFeedback(item.variable_key, 'Wysyłanie do serwera...', false);

        socket.emit(
          'variable:update',
          {
            stationId,
            variableKey: item.variable_key,
            rawValue: inputEl.value
          },
          (response) => {
            submitBtn.disabled = false;

            if (!response || !response.ok) {
              setCardFeedback(
                item.variable_key,
                (response && response.error) || 'Serwer odrzucił wartość.',
                true
              );
              return;
            }

            inputEl.value = '';
            setCardFeedback(
              item.variable_key,
              `Zapisano wartość ${formatValue(response.latestChange.new_value)} ${item.unit}.`,
              false
            );
          }
        );
      });

      article.appendChild(cardTop);
      article.appendChild(valueDisplay);
      article.appendChild(metaEl);
      article.appendChild(form);

      cardsContainerEl.appendChild(article);

      cardRefs[item.variable_key] = {
        article,
        valueNumberEl,
        metaEl,
        inputEl,
        feedbackEl
      };
    });
  }

  function updateCards(currentState, highlightedKey) {
    currentState.forEach((item) => {
      const ref = cardRefs[item.variable_key];
      if (!ref) {
        return;
      }

      ref.valueNumberEl.textContent = formatValue(item.current_value);
      ref.metaEl.textContent = `Ostatnia zmiana: ${formatTimestamp(item.updated_at)} (${item.updated_by_station})`;

      if (highlightedKey && item.variable_key === highlightedKey) {
        ref.article.classList.remove('panel-card--updated');
        void ref.article.offsetWidth;
        ref.article.classList.add('panel-card--updated');
      }
    });
  }

  const socket = io();

  socket.on('connect', () => {
    setConnectionState(true);
  });

  socket.on('disconnect', () => {
    setConnectionState(false);
  });

  socket.on('clients:count', (data) => {
    if (data && typeof data.count === 'number') {
      activeClientsEl.textContent = `Aktywne sesje: ${data.count}`;
    }
  });

  socket.on('state:init', (payload) => {
    if (!payload || !Array.isArray(payload.currentState)) {
      return;
    }
    variablesConfig = payload.variablesConfig || {};
    renderCards(payload.currentState);
  });

  socket.on('state:updated', (payload) => {
    if (!payload || !Array.isArray(payload.currentState)) {
      return;
    }
    const changedKey = payload.latestChange ? payload.latestChange.variable_key : null;
    updateCards(payload.currentState, changedKey);
  });
})();
