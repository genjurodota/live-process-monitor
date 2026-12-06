const fs = require('fs');
const sqlite3 = require('sqlite3');
const { DB_DIR, DB_PATH, VARIABLES, HISTORY_LIMIT } = require('./config');

let db = null;
let writeQueue = Promise.resolve();

function enqueueWrite(task) {
  const next = writeQueue.then(() => task());
  writeQueue = next.catch(() => {});
  return next;
}

function run(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function onRun(err) {
      if (err) {
        reject(err);
        return;
      }
      resolve({ lastID: this.lastID, changes: this.changes });
    });
  });
}

function get(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(row);
    });
  });
}

function all(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(rows);
    });
  });
}

async function initDatabase() {
  fs.mkdirSync(DB_DIR, { recursive: true });

  await new Promise((resolve, reject) => {
    db = new sqlite3.Database(DB_PATH, (err) => {
      if (err) {
        reject(err);
        return;
      }
      resolve();
    });
  });

  await enqueueWrite(async () => {
    await run('PRAGMA journal_mode = WAL;');
    await run('PRAGMA foreign_keys = ON;');
    await run('PRAGMA busy_timeout = 5000;');

    await run(`
      CREATE TABLE IF NOT EXISTS current_state (
        variable_key       TEXT PRIMARY KEY,
        display_name       TEXT NOT NULL,
        unit               TEXT NOT NULL,
        current_value      REAL NOT NULL,
        updated_at         TEXT NOT NULL,
        updated_by_station TEXT NOT NULL
      );
    `);

    await run(`
      CREATE TABLE IF NOT EXISTS change_history (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        variable_key   TEXT NOT NULL,
        previous_value REAL NOT NULL,
        new_value      REAL NOT NULL,
        station_id     TEXT NOT NULL,
        changed_at     TEXT NOT NULL,
        FOREIGN KEY (variable_key) REFERENCES current_state(variable_key)
      );
    `);

    await run(`
      CREATE INDEX IF NOT EXISTS idx_change_history_changed_at
      ON change_history(changed_at DESC);
    `);

    const nowIso = new Date().toISOString();
    const variableList = Object.values(VARIABLES);

    await run('BEGIN IMMEDIATE TRANSACTION;');
    try {
      for (const variable of variableList) {
        await run(
          `INSERT OR IGNORE INTO current_state (
            variable_key, display_name, unit, current_value, updated_at, updated_by_station
          ) VALUES (?, ?, ?, ?, ?, ?);`,
          [
            variable.key,
            variable.name,
            variable.unit,
            variable.defaultValue,
            nowIso,
            'SYSTEM_INIT'
          ]
        );
      }
      await run('COMMIT;');
    } catch (err) {
      await run('ROLLBACK;');
      throw err;
    }
  });
}

async function getCurrentState() {
  const rows = await all(`
    SELECT variable_key, display_name, unit, current_value, updated_at, updated_by_station
    FROM current_state;
  `);

  const order = Object.keys(VARIABLES);
  return rows.sort((a, b) => order.indexOf(a.variable_key) - order.indexOf(b.variable_key));
}

async function getRecentHistory(limit = HISTORY_LIMIT) {
  return all(
    `SELECT
      h.id,
      h.variable_key,
      c.display_name,
      c.unit,
      h.previous_value,
      h.new_value,
      h.station_id,
      h.changed_at
    FROM change_history h
    JOIN current_state c ON c.variable_key = h.variable_key
    ORDER BY h.id DESC
    LIMIT ?;`,
    [limit]
  );
}

function updateVariableTransaction({ variableKey, newValue, stationId }) {
  return enqueueWrite(async () => {
    const timestamp = new Date().toISOString();

    await run('BEGIN IMMEDIATE TRANSACTION;');
    try {
      const existingRow = await get(
        'SELECT variable_key, display_name, unit, current_value FROM current_state WHERE variable_key = ?;',
        [variableKey]
      );

      if (!existingRow) {
        throw new Error(`Nie znaleziono zmiennej ${variableKey} w tabeli current_state.`);
      }

      const previousValue = existingRow.current_value;

      await run(
        `UPDATE current_state
         SET current_value = ?, updated_at = ?, updated_by_station = ?
         WHERE variable_key = ?;`,
        [newValue, timestamp, stationId, variableKey]
      );

      const insertResult = await run(
        `INSERT INTO change_history (
          variable_key, previous_value, new_value, station_id, changed_at
        ) VALUES (?, ?, ?, ?, ?);`,
        [variableKey, previousValue, newValue, stationId, timestamp]
      );

      await run('COMMIT;');

      const currentState = await getCurrentState();
      const latestChange = {
        id: insertResult.lastID,
        variable_key: variableKey,
        display_name: existingRow.display_name,
        unit: existingRow.unit,
        previous_value: previousValue,
        new_value: newValue,
        station_id: stationId,
        changed_at: timestamp
      };

      return { currentState, latestChange };
    } catch (err) {
      await run('ROLLBACK;');
      throw err;
    }
  });
}

function closeDatabase() {
  if (!db) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    db.close((err) => {
      if (err) {
        reject(err);
        return;
      }
      db = null;
      resolve();
    });
  });
}

module.exports = {
  initDatabase,
  getCurrentState,
  getRecentHistory,
  updateVariableTransaction,
  closeDatabase
};
