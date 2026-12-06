(function initDashboardView() {
  const MAX_CHART_POINTS = 25;
  const MAX_TABLE_ROWS = 50;

  const connectionBadgeEl = document.getElementById('connection-badge');
  const connectionTextEl = document.getElementById('connection-text');
  const activeClientsEl = document.getElementById('active-clients');
  const kpiCardsEl = document.getElementById('kpi-cards');
  const historyTbodyEl = document.getElementById('history-tbody');
  const historyCounterEl = document.getElementById('history-counter');
  const chartCanvas = document.getElementById('process-chart');

  let variablesConfig = {};
  let chartInstance = null;
  let historyItems = [];
  const kpiRefs = {};

  function setConnectionState(isOnline) {
    connectionBadgeEl.classList.toggle('badge--online', isOnline);
    connectionBadgeEl.classList.toggle('badge--offline', !isOnline);
    connectionTextEl.textContent = isOnline ? 'Połączono na żywo' : 'Rozłączono';
  }

  function formatDateTime(isoString) {
    if (!isoString) {
      return '--';
    }
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) {
      return isoString;
    }
    return date.toLocaleString('pl-PL', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  }

  function formatShortTime(isoString) {
    if (!isoString) {
      return 'Start';
    }
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) {
      return isoString;
    }
    return date.toLocaleTimeString('pl-PL', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  }

  function formatNum(value) {
    return Number(value).toFixed(2);
  }

  function renderKpiCards(currentState) {
    kpiCardsEl.innerHTML = '';

    currentState.forEach((item) => {
      const def = variablesConfig[item.variable_key] || {};

      const article = document.createElement('article');
      article.className = 'panel-card';

      const cardTop = document.createElement('div');
      cardTop.className = 'card-top';

      const nameEl = document.createElement('h3');
      nameEl.className = 'var-name';
      nameEl.textContent = item.display_name;

      const stationEl = document.createElement('span');
      stationEl.className = 'badge';
      stationEl.textContent = item.updated_by_station;

      cardTop.appendChild(nameEl);
      cardTop.appendChild(stationEl);

      const valueDisplay = document.createElement('div');
      valueDisplay.className = 'value-display';

      const valueNumberEl = document.createElement('span');
      valueNumberEl.className = 'value-number';
      valueNumberEl.style.color = def.color || 'inherit';
      valueNumberEl.textContent = formatNum(item.current_value);

      const valueUnitEl = document.createElement('span');
      valueUnitEl.className = 'value-unit';
      valueUnitEl.textContent = item.unit;

      valueDisplay.appendChild(valueNumberEl);
      valueDisplay.appendChild(valueUnitEl);

      const metaEl = document.createElement('p');
      metaEl.className = 'meta-line';
      metaEl.textContent = `Aktualizacja: ${formatDateTime(item.updated_at)}`;

      article.appendChild(cardTop);
      article.appendChild(valueDisplay);
      article.appendChild(metaEl);

      kpiCardsEl.appendChild(article);

      kpiRefs[item.variable_key] = {
        article,
        stationEl,
        valueNumberEl,
        metaEl
      };
    });
  }

  function updateKpiCards(currentState, highlightedKey) {
    currentState.forEach((item) => {
      const ref = kpiRefs[item.variable_key];
      if (!ref) {
        return;
      }

      ref.valueNumberEl.textContent = formatNum(item.current_value);
      ref.stationEl.textContent = item.updated_by_station;
      ref.metaEl.textContent = `Aktualizacja: ${formatDateTime(item.updated_at)}`;

      if (highlightedKey && item.variable_key === highlightedKey) {
        ref.article.classList.remove('panel-card--updated');
        void ref.article.offsetWidth;
        ref.article.classList.add('panel-card--updated');
      }
    });
  }

  function buildChronologicalSeries(currentState, recentHistoryDesc) {
    const runningState = {};
    currentState.forEach((item) => {
      runningState[item.variable_key] = Number(item.current_value);
    });

    const sliceDesc = recentHistoryDesc.slice(0, MAX_CHART_POINTS);
    if (sliceDesc.length === 0) {
      return [
        {
          label: 'Stan początkowy',
          values: { ...runningState }
        }
      ];
    }

    const snapshots = [];
    for (let i = 0; i < sliceDesc.length; i += 1) {
      const entry = sliceDesc[i];
      snapshots.push({
        label: `${formatShortTime(entry.changed_at)} (${entry.station_id})`,
        values: { ...runningState }
      });
      runningState[entry.variable_key] = Number(entry.previous_value);
    }

    snapshots.push({
      label: 'Bazowy',
      values: { ...runningState }
    });

    return snapshots.reverse();
  }

  function initOrResetChart(currentState, recentHistoryDesc) {
    const series = buildChronologicalSeries(currentState, recentHistoryDesc);
    const labels = series.map((point) => point.label);

    const variableKeys = Object.keys(variablesConfig);
    const datasets = variableKeys.map((key) => {
      const def = variablesConfig[key];
      return {
        label: `${def.name} (${def.unit})`,
        data: series.map((point) => point.values[key]),
        borderColor: def.color,
        backgroundColor: def.color,
        yAxisID: def.yAxisID || 'y',
        borderWidth: 2,
        pointRadius: 3.5,
        pointHoverRadius: 6,
        tension: 0.2
      };
    });

    if (chartInstance) {
      chartInstance.destroy();
    }

    chartInstance = new Chart(chartCanvas, {
      type: 'line',
      data: {
        labels,
        datasets
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
          mode: 'index',
          intersect: false
        },
        plugins: {
          legend: {
            labels: {
              color: '#f8fafc',
              font: {
                size: 12
              }
            }
          }
        },
        scales: {
          x: {
            ticks: {
              color: '#94a3b8',
              maxRotation: 25
            },
            grid: {
              color: 'rgba(51, 65, 85, 0.45)'
            }
          },
          y: {
            type: 'linear',
            position: 'left',
            title: {
              display: true,
              text: 'Temperatura (°C) / Prędkość (m/min)',
              color: '#94a3b8'
            },
            ticks: {
              color: '#94a3b8'
            },
            grid: {
              color: 'rgba(51, 65, 85, 0.45)'
            }
          },
          y1: {
            type: 'linear',
            position: 'right',
            title: {
              display: true,
              text: 'Ciśnienie (bar)',
              color: '#38bdf8'
            },
            ticks: {
              color: '#38bdf8'
            },
            grid: {
              drawOnChartArea: false
            }
          }
        }
      }
    });
  }

  function appendChartPoint(currentState, latestChange) {
    if (!chartInstance) {
      return;
    }

    const stateMap = {};
    currentState.forEach((item) => {
      stateMap[item.variable_key] = Number(item.current_value);
    });

    const label = `${formatShortTime(latestChange.changed_at)} (${latestChange.station_id})`;
    chartInstance.data.labels.push(label);

    const variableKeys = Object.keys(variablesConfig);
    variableKeys.forEach((key, index) => {
      if (chartInstance.data.datasets[index]) {
        chartInstance.data.datasets[index].data.push(stateMap[key]);
      }
    });

    if (chartInstance.data.labels.length > MAX_CHART_POINTS) {
      chartInstance.data.labels.shift();
      chartInstance.data.datasets.forEach((ds) => {
        ds.data.shift();
      });
    }

    chartInstance.update();
  }

  function createHistoryRow(entry) {
    const tr = document.createElement('tr');

    const timeTd = document.createElement('td');
    timeTd.className = 'mono';
    timeTd.textContent = formatDateTime(entry.changed_at);

    const nameTd = document.createElement('td');
    nameTd.textContent = entry.display_name;

    const prevTd = document.createElement('td');
    prevTd.className = 'mono';
    prevTd.textContent = `${formatNum(entry.previous_value)} ${entry.unit}`;

    const newTd = document.createElement('td');
    newTd.className = 'mono';
    newTd.textContent = `${formatNum(entry.new_value)} ${entry.unit}`;

    const diff = Number(entry.new_value) - Number(entry.previous_value);
    const deltaTd = document.createElement('td');
    deltaTd.className = 'mono';
    if (diff > 0) {
      deltaTd.classList.add('delta-up');
      deltaTd.textContent = `+${formatNum(diff)} ${entry.unit}`;
    } else if (diff < 0) {
      deltaTd.classList.add('delta-down');
      deltaTd.textContent = `${formatNum(diff)} ${entry.unit}`;
    } else {
      deltaTd.classList.add('delta-same');
      deltaTd.textContent = `0.00 ${entry.unit}`;
    }

    const stationTd = document.createElement('td');
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = entry.station_id;
    stationTd.appendChild(badge);

    tr.appendChild(timeTd);
    tr.appendChild(nameTd);
    tr.appendChild(prevTd);
    tr.appendChild(newTd);
    tr.appendChild(deltaTd);
    tr.appendChild(stationTd);

    return tr;
  }

  function renderHistoryTable(entries) {
    historyCounterEl.textContent = `Liczba wpisów: ${entries.length}`;
    historyTbodyEl.innerHTML = '';

    if (entries.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 6;
      td.className = 'empty-state';
      td.textContent = 'Brak zarejestrowanych zmian w bazie danych.';
      tr.appendChild(td);
      historyTbodyEl.appendChild(tr);
      return;
    }

    entries.slice(0, MAX_TABLE_ROWS).forEach((entry) => {
      historyTbodyEl.appendChild(createHistoryRow(entry));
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
    historyItems = Array.isArray(payload.history) ? payload.history : [];

    renderKpiCards(payload.currentState);
    initOrResetChart(payload.currentState, historyItems);
    renderHistoryTable(historyItems);
  });

  socket.on('state:updated', (payload) => {
    if (!payload || !Array.isArray(payload.currentState) || !payload.latestChange) {
      return;
    }

    const changedKey = payload.latestChange.variable_key;
    updateKpiCards(payload.currentState, changedKey);

    historyItems.unshift(payload.latestChange);
    if (historyItems.length > MAX_TABLE_ROWS) {
      historyItems.pop();
    }

    renderHistoryTable(historyItems);
    appendChartPoint(payload.currentState, payload.latestChange);
  });
})();
