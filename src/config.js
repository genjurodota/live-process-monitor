const path = require('path');

const PORT = Number(process.env.PORT) || 3000;
const DB_DIR = path.join(__dirname, '..', 'data');
const DB_PATH = process.env.DB_PATH || path.join(DB_DIR, 'process.sqlite');
const HISTORY_LIMIT = 50;

const VARIABLES = Object.freeze({
  temperatura: {
    key: 'temperatura',
    name: 'Temperatura',
    unit: '°C',
    min: -20,
    max: 300,
    step: '0.1',
    defaultValue: 22.5,
    color: '#f97316',
    yAxisID: 'y'
  },
  cisnienie: {
    key: 'cisnienie',
    name: 'Ciśnienie',
    unit: 'bar',
    min: 0,
    max: 25,
    step: '0.01',
    defaultValue: 6.4,
    color: '#38bdf8',
    yAxisID: 'y1'
  },
  predkosc_linii: {
    key: 'predkosc_linii',
    name: 'Prędkość linii',
    unit: 'm/min',
    min: 0,
    max: 120,
    step: '0.5',
    defaultValue: 45.0,
    color: '#22c55e',
    yAxisID: 'y'
  }
});

module.exports = {
  PORT,
  DB_DIR,
  DB_PATH,
  HISTORY_LIMIT,
  VARIABLES
};
