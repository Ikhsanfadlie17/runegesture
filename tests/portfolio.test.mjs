import test from 'node:test';
import assert from 'node:assert/strict';
import { RuneTrial, SlashCalibration, summarizePlaytest } from '../src/portfolio.ts';

test('the challenge counts each objective once and scores completed runs', () => {
  const trial = new RuneTrial();
  trial.spend(21);
  trial.update(1500, [true, false, false]);
  trial.update(1500, [true, true, false]);
  assert.equal(trial.completedCount, 2);
  trial.update(1000, [false, true, true]);
  assert.equal(trial.result, 'success');
  assert.equal(trial.remaining, 71000);
  assert.equal(trial.score, 3939);
  trial.update(70000, [false, false, false]);
  assert.equal(trial.remaining, 71000);
});

test('a timed-out run cannot earn completion bonuses', () => {
  const trial = new RuneTrial();
  trial.update(1500, [true, false, false]);
  trial.update(73500, [false, true, true]);
  assert.equal(trial.result, 'timeout');
  assert.equal(trial.score, 1000);
});

test('calibration requires a stable fist, a relative tilt and then an open palm', () => {
  const calibration = new SlashCalibration();
  calibration.update('Closed_Fist', 0.02, 0);
  calibration.update('Closed_Fist', 0.03, 200);
  assert.equal(calibration.stage, 'tilt');
  calibration.update('Closed_Fist', 0.16, 260);
  assert.equal(calibration.stage, 'tilt');
  calibration.update('Closed_Fist', -0.67, 300);
  calibration.update('Closed_Fist', -0.71, 440);
  assert.equal(calibration.stage, 'palm');
  calibration.update('Open_Palm', -0.2, 500);
  const threshold = calibration.update('Open_Palm', -0.2, 670);
  assert.equal(calibration.stage, 'complete');
  assert.ok(threshold > 0.43 && threshold < 0.61);
});

test('playtest summary counts missed marked attempts and separates webcam windup from idle activations', () => {
  const events = [
    { type: 'attempt', ms: 1000, expected: 'slash' },
    { type: 'detected', ms: 1300, expected: 'slash', spell: 'slash' },
    { type: 'cast_start', ms: 1310, expected: 'slash', castId: 1, source: 'webcam', spell: 'slash' },
    { type: 'cast_release', ms: 1710, expected: 'slash', castId: 1, source: 'webcam', spell: 'slash' },
    { type: 'attempt', ms: 4900, expected: 'slash' },
    { type: 'detected', ms: 8400, expected: 'idle', spell: 'wave' },
    { type: 'cast_start', ms: 9200, expected: 'idle', castId: 2, source: 'keyboard', spell: 'ember' },
    { type: 'cast_release', ms: 9550, expected: 'idle', castId: 2, source: 'keyboard', spell: 'ember' },
  ];
  const frames = Array.from({ length: 101 }, (_, index) => ({ ms: index * 100, expected: 'idle' }));
  const summary = summarizePlaytest(events, frames);
  assert.deepEqual(summary.attemptsBySpell.slash, { attempts: 2, correct: 1 });
  assert.equal(summary.unintendedDetectionsPerMinute, 6);
  assert.equal(summary.webcamCastWindupP95Ms, 400);
});
