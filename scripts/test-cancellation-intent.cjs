const { test } = require('node:test');
const assert = require('node:assert/strict');
const { cancellation, intent, tenant, fixture } = require('./fixtures/cancellation-fixture.cjs');

test('regex is conservative across cancellation, negation, item removal and compound messages', () => {
  for (const text of ['hủy đơn giúp mình', '取消訂單', '請幫我取消訂單', 'cancel my order', 'hủy toàn bộ đơn']) assert.equal(intent.cancellationRegex(text), 'cancel', text);
  for (const text of ['đừng hủy đơn', '不要取消訂單', "don't cancel my order", '您好，不用取消了', 'Chào quán, đừng hủy đơn', 'Hello, do not cancel my order']) assert.equal(intent.cancellationRegex(text), 'not_cancel', text);
  for (const text of ['bỏ ly trà thôi', '取消珍珠', '不取消訂單，取消飲料', 'hủy đơn nếu không giao kịp', 'đừng hủy đơn nhưng bỏ trà', 'đơn này hủy được không?']) assert.equal(intent.cancellationRegex(text), 'unknown', text);
  assert.equal(cancellation.cancellationReference('hủy đơn giúp mình'), null);
});

test('Clef schema and thresholds reject malformed probabilities', () => {
  assert.equal(intent.probabilityDecision(.90, { review: .6, clear: .9 }).clarity, 'clear');
  assert.equal(intent.probabilityDecision(.6, { review: .6, clear: .9 }).clarity, 'review');
  assert.equal(intent.probabilityDecision(.599, { review: .6, clear: .9 }).clarity, 'none');
  for (const value of [NaN, Infinity, -1, 1.1]) assert.throws(() => intent.probabilityDecision(value, { review: .6, clear: .9 }));
  for (const output of [{}, { answers: { explicit_cancel: 1 } }, { answers: { explicit_cancel: { type: 'noul', noul: '0.9' } } }]) assert.throws(() => intent.readClefProbability(output));
});

test('Clef 2 model selector and classifierVersion resolution handle clef-2, clef, and clef-flash', async t => {
  assert.equal(intent.resolveClefModelSelector('@cf/cloudflare/clef-2'), 'clef-2');
  assert.equal(intent.resolveClefModelSelector('@cf/cloudflare/clef'), 'clef');
  assert.equal(intent.resolveClefModelSelector('@cf/cloudflare/clef-flash'), 'clef-flash');

  const f = fixture(t); f.order();
  const dDefault = await intent.classifyCancellation('mình không qua lấy nữa được rồi', 'NEW', { review: .6, clear: .9 }, f.env, tenant);
  assert.equal(f.calls[0].model, '@cf/cloudflare/clef-2');
  assert.equal(f.calls[0].input.model, 'clef-2');
  assert.equal(dDefault.source, 'clef-flash');
  assert.equal(dDefault.classifierVersion, 'clef-2-cancellation-v9-tw');

  f.env.CLEF_MODEL_VARIANT = '@cf/cloudflare/clef';
  const dV1 = await intent.classifyCancellation('mình không qua lấy nữa được rồi', 'NEW', { review: .6, clear: .9 }, f.env, tenant);
  assert.equal(f.calls[1].model, '@cf/cloudflare/clef');
  assert.equal(f.calls[1].input.model, 'clef');
  assert.equal(dV1.classifierVersion, 'clef-27b-cancellation-v8-tw');

  f.env.CLEF_MODEL_VARIANT = '@cf/cloudflare/clef-flash';
  const dFlash = await intent.classifyCancellation('mình không qua lấy nữa được rồi', 'NEW', { review: .6, clear: .9 }, f.env, tenant);
  assert.equal(f.calls[2].model, '@cf/cloudflare/clef-flash');
  assert.equal(f.calls[2].input.model, 'clef-flash');
  assert.equal(dFlash.classifierVersion, intent.CLASSIFIER_VERSION);
});
