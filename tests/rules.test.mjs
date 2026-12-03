import test from 'node:test';
import assert from 'node:assert/strict';
import {
  attemptCast,
  CastWindup,
  createCharacter,
  findUnsupported,
  GestureSequence,
  Terrain,
  spells,
} from '../src/rules.ts';

test('a valid spell spends mana, then rejects cooldown and insufficient mana', () => {
  const character = createCharacter();
  assert.equal(attemptCast(character, 'ember', 1000), 'cast');
  assert.equal(character.mana, 85);
  assert.equal(attemptCast(character, 'ember', 1100), 'cooldown');
  assert.equal(character.mana, 85);
  character.mana = 2;
  assert.equal(attemptCast(character, 'ember', 10000), 'mana');
  assert.equal(character.mana, 2);
});

test('ember requires a stable fist followed by a stable open palm', () => {
  const gesture = new GestureSequence();
  assert.equal(gesture.update('Open_Palm', 0), undefined);
  assert.equal(gesture.update('Open_Palm', 140), undefined);
  assert.equal(gesture.update('Closed_Fist', 200), undefined);
  assert.equal(gesture.update('Closed_Fist', 360), undefined);
  assert.equal(gesture.update('Open_Palm', 400), undefined);
  assert.equal(gesture.update('Open_Palm', 550), 'ember');
  assert.equal(gesture.update('Open_Palm', 750), undefined);
});

test('lost tracking clears the gesture sequence and held poses fire once', () => {
  const gesture = new GestureSequence();
  gesture.update('Closed_Fist', 0);
  gesture.update('Closed_Fist', 150);
  gesture.update('No_Hand', 170);
  gesture.update('Open_Palm', 200);
  assert.equal(gesture.update('Open_Palm', 360), undefined);
  gesture.update('Victory', 400);
  assert.equal(gesture.update('Victory', 750), 'shield');
  assert.equal(gesture.update('Victory', 900), undefined);
  gesture.update('Pointing_Up', 1000);
  assert.equal(gesture.update('Pointing_Up', 1350), 'wave');
});

test('a tilted fist charges first, then casts one slash in the matching direction', () => {
  const gesture = new GestureSequence();
  const radians = (degrees) => degrees * Math.PI / 180;
  gesture.update('Closed_Fist', 0, radians(170));
  assert.equal(gesture.update('Closed_Fist', 140, radians(170)), undefined);
  assert.equal(gesture.update('Closed_Fist', 170, radians(-153)), undefined);
  assert.equal(gesture.update('Closed_Fist', 220, radians(172)), undefined);
  assert.equal(gesture.update('Closed_Fist', 260, radians(-149)), undefined);
  assert.equal(gesture.update('Closed_Fist', 350, radians(-145)), 'slash');
  assert.equal(gesture.slashDirection, 1);
  assert.equal(gesture.update('Closed_Fist', 440, radians(-144)), undefined);
  gesture.update('Open_Palm', 460, 0);
  assert.equal(gesture.update('Open_Palm', 600, 0), undefined);
});

test('an already tilted fist does not slash and can still cast ember', () => {
  const gesture = new GestureSequence();
  gesture.update('Closed_Fist', 0, -1.1);
  gesture.update('Closed_Fist', 130, -1.1);
  assert.equal(gesture.update('Closed_Fist', 300, -1.2), undefined);
  gesture.update('Open_Palm', 400, -1.1);
  assert.equal(gesture.update('Open_Palm', 540, -1.1), 'ember');
});

test('additional poses are held and each maps to its own spell', () => {
  const gesture = new GestureSequence();
  const poses = [['Thumb_Up', 'stone'], ['Thumb_Down', 'rain'], ['ILoveYou', 'frost']];
  for (const [index, [pose, spell]] of poses.entries()) {
    const start = index * 600;
    assert.equal(gesture.update(pose, start), undefined);
    assert.equal(gesture.update(pose, start + 310), undefined);
    assert.equal(gesture.update(pose, start + 440), spell);
    assert.equal(gesture.update(pose, start + 500), undefined);
  }
});

test('a windup releases exactly once, charges mana at release and can be cancelled', () => {
  const character = createCharacter();
  const cast = new CastWindup();
  assert.equal(cast.begin(character, 'slash', 1000, -1), 'winding');
  assert.equal(cast.begin(character, 'wave', 1010), 'busy');
  assert.equal(character.mana, 100);
  assert.equal(cast.release(character, 1000 + spells.slash.windup - 1), undefined);
  assert.equal(cast.release(character, 1000 + spells.slash.windup)?.direction, -1);
  assert.equal(character.mana, 100 - spells.slash.cost);
  assert.equal(cast.release(character, 1600), undefined);
  assert.equal(cast.begin(character, 'shield', 2000), 'winding');
  cast.cancel();
  assert.equal(cast.release(character, 2800), undefined);
  assert.equal(character.shieldUntil, 0);
});

test('a building falls when its final path to a grounded piece is broken', () => {
  const structure = [
    { id: 'left', anchored: true, links: ['roof'] },
    { id: 'right', anchored: true, links: ['roof'] },
    { id: 'roof', anchored: false, links: ['left', 'right', 'spire'] },
    { id: 'spire', anchored: false, links: ['roof'] },
  ];
  assert.deepEqual(findUnsupported(structure.filter(({ id }) => id !== 'left')), []);
  assert.deepEqual(findUnsupported(structure.slice(2)), ['roof', 'spire']);
});

test('craters lower the impact area and leave distant ground unchanged', () => {
  const terrain = new Terrain();
  const peak = terrain.heightAt(-49, -57);
  const start = terrain.heightAt(0, 0);
  const distant = terrain.heightAt(32, 32);
  assert.ok(peak > start + 10);
  assert.equal(terrain.crater(0, 0, 6, 4), true);
  assert.ok(terrain.heightAt(0, 0) < start - 3);
  assert.equal(terrain.heightAt(32, 32), distant);
  for (let index = 0; index < 20; index++) terrain.crater(0, 0, 6, 4);
  assert.ok(terrain.heightAt(0, 0) >= terrain.floor);
});
