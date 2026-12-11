import test from 'node:test';
import assert from 'node:assert/strict';
import { pinFor } from '../js/pin.js';

test('código del iPad: los 4 últimos dígitos del usuario, rellenando con ceros', () => {
  assert.equal(pinFor('AEA0001'), '0001');
  assert.equal(pinFor('AEA001'), '0001');
  assert.equal(pinFor('1'), '0001');
  assert.equal(pinFor('0001'), '0001');
  assert.equal(pinFor('AEA1234'), '1234');
  assert.equal(pinFor('AEA00123'), '0123');
  assert.equal(pinFor(' aea 0042 '), '0042');
});

test('sin dígitos no hay código (y por tanto no hay bloqueo)', () => {
  assert.equal(pinFor('DEMO'), null);
  assert.equal(pinFor(''), null);
  assert.equal(pinFor(null), null);
  assert.equal(pinFor(undefined), null);
});
