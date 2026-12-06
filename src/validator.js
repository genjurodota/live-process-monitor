const { VARIABLES } = require('./config');

const STATION_ID_REGEX = /^[a-zA-Z0-9_-]{1,20}$/;
const NUMERIC_STRING_REGEX = /^[+-]?(\d+\.?\d*|\.\d+)$/;

function validateStationId(rawStationId) {
  if (typeof rawStationId !== 'string') {
    return {
      valid: false,
      error: 'Identyfikator stanowiska musi być ciągiem znaków.'
    };
  }

  const trimmed = rawStationId.trim();
  if (!STATION_ID_REGEX.test(trimmed)) {
    return {
      valid: false,
      error: 'Nieprawidłowy numer stanowiska. Dozwolone są wyłącznie litery, cyfry, myślnik oraz podkreślenie (1-20 znaków).'
    };
  }

  return {
    valid: true,
    value: trimmed.toUpperCase()
  };
}

function validateVariableUpdate(variableKey, rawValue) {
  if (typeof variableKey !== 'string' || !Object.prototype.hasOwnProperty.call(VARIABLES, variableKey)) {
    return {
      valid: false,
      error: 'Nieznana zmienna procesowa.'
    };
  }

  const variableDef = VARIABLES[variableKey];

  if (rawValue === null || rawValue === undefined || typeof rawValue === 'boolean' || typeof rawValue === 'object') {
    return {
      valid: false,
      error: 'Wartość musi być poprawną liczbą.'
    };
  }

  const normalizedString = String(rawValue).trim().replace(',', '.');
  if (normalizedString.length === 0) {
    return {
      valid: false,
      error: 'Pole wartości nie może być puste.'
    };
  }

  if (!NUMERIC_STRING_REGEX.test(normalizedString)) {
    return {
      valid: false,
      error: 'Wprowadzona wartość nie jest poprawną liczbą.'
    };
  }

  const parsedNumber = Number(normalizedString);
  if (!Number.isFinite(parsedNumber)) {
    return {
      valid: false,
      error: 'Wartość musi być skończoną liczbą.'
    };
  }

  const roundedValue = Math.round((parsedNumber + Number.EPSILON) * 100) / 100;

  if (roundedValue < variableDef.min || roundedValue > variableDef.max) {
    return {
      valid: false,
      error: `Dopuszczalny zakres dla zmiennej ${variableDef.name} wynosi od ${variableDef.min} do ${variableDef.max} ${variableDef.unit}.`
    };
  }

  return {
    valid: true,
    value: roundedValue,
    variable: variableDef
  };
}

module.exports = {
  validateStationId,
  validateVariableUpdate
};
