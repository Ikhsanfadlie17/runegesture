import { angleBetween, defaultSlashThreshold } from './portfolio.ts';

export const spells = {
  ember: { key: 1, name: 'Bola Bara', gesture: 'Kepal, lalu buka', color: 0xffa052, windup: 340, cost: 15, cooldown: 1150, damage: 46, radius: 2.6, crater: 0.85 },
  wave: { key: 2, name: 'Gelombang Rune', gesture: 'Tahan telunjuk', color: 0x95f1d6, windup: 500, cost: 32, cooldown: 3600, damage: 78, radius: 7.5, crater: 2.6 },
  shield: { key: 3, name: 'Perisai Rune', gesture: 'Tahan tanda V', color: 0xaac7ff, windup: 300, cost: 12, cooldown: 5200, damage: 0, radius: 0, crater: 0 },
  slash: { key: 4, name: 'Tebasan Rune', gesture: 'Kepal, lalu miringkan', color: 0xf5df91, windup: 390, cost: 21, cooldown: 1650, damage: 84, radius: 1.05, crater: 0.8 },
  stone: { key: 5, name: 'Hentakan Batu', gesture: 'Tahan jempol naik', color: 0xe5b488, windup: 530, cost: 28, cooldown: 2750, damage: 82, radius: 4, crater: 3.4 },
  rain: { key: 6, name: 'Hujan Bara', gesture: 'Tahan jempol turun', color: 0xff8a69, windup: 660, cost: 40, cooldown: 5700, damage: 58, radius: 2.55, crater: 0.95 },
  frost: { key: 7, name: 'Pecah Es', gesture: 'Buka jempol, telunjuk, kelingking', color: 0xa8e9ff, windup: 440, cost: 24, cooldown: 2400, damage: 63, radius: 4.7, crater: 0.35 },
} as const;

export type Spell = keyof typeof spells;
export const spellOrder = Object.keys(spells) as Spell[];
export type SlashDirection = 1 | -1;

export function createCharacter() {
  return {
    hp: 100,
    mana: 100,
    maxMana: 100,
    magicPower: 1,
    shieldUntil: 0,
    lastCast: Object.fromEntries(spellOrder.map((spell) => [spell, -Infinity])) as Record<Spell, number>,
  };
}

export type Character = ReturnType<typeof createCharacter>;

export function cooldownRemaining(character: Character, spell: Spell, now: number) {
  return Math.max(0, spells[spell].cooldown - (now - character.lastCast[spell]));
}

function castAvailability(character: Character, spell: Spell, now: number) {
  if (character.hp <= 0) return 'defeated';
  if (cooldownRemaining(character, spell, now) > 0) return 'cooldown';
  if (character.mana < spells[spell].cost) return 'mana';
  return 'ready';
}

export function attemptCast(character: Character, spell: Spell, now: number) {
  const result = castAvailability(character, spell, now);
  if (result !== 'ready') return result;
  character.mana -= spells[spell].cost;
  character.lastCast[spell] = now;
  if (spell === 'shield') character.shieldUntil = now + 2400;
  return 'cast';
}

export type Casting = { spell: Spell; started: number; direction: SlashDirection };

export class CastWindup {
  pending?: Casting;

  begin(character: Character, spell: Spell, now: number, direction: SlashDirection = 1) {
    if (this.pending) return 'busy';
    const result = castAvailability(character, spell, now);
    if (result !== 'ready') return result;
    this.pending = { spell, started: now, direction };
    return 'winding';
  }

  release(character: Character, now: number) {
    const cast = this.pending;
    if (!cast || now - cast.started < spells[cast.spell].windup) return;
    this.cancel();
    return attemptCast(character, cast.spell, now) === 'cast' ? cast : undefined;
  }

  cancel() { this.pending = undefined; }
}

const heldSpells: Partial<Record<string, Spell>> = {
  Victory: 'shield', Pointing_Up: 'wave', Thumb_Up: 'stone', Thumb_Down: 'rain', ILoveYou: 'frost',
};

export class GestureSequence {
  private pose = 'No_Hand';
  private since = 0;
  private consumed = false;
  private fistAt = -Infinity;
  private fistAngle?: number;
  private tiltSince = 0;
  private tiltDirection?: SlashDirection;
  slashDirection: SlashDirection = 1;
  tiltThreshold = defaultSlashThreshold;

  reset() {
    this.pose = 'No_Hand';
    this.since = 0;
    this.consumed = false;
    this.clearFist();
    this.slashDirection = 1;
  }

  get primed() {
    return Number.isFinite(this.fistAt);
  }

  private clearFist() {
    this.fistAt = -Infinity;
    this.fistAngle = undefined;
    this.tiltDirection = undefined;
  }

  update(pose: string, now: number, angle?: number): Spell | undefined {
    if (pose === 'No_Hand') {
      this.reset();
      return;
    }
    if (now - this.fistAt > 1150) this.clearFist();
    if (pose !== this.pose) {
      this.pose = pose;
      this.since = now;
      this.consumed = false;
    }
    if (pose === 'Closed_Fist' && this.primed && angle !== undefined && this.fistAngle !== undefined) {
      const tilt = angleBetween(this.fistAngle, angle);
      if (Math.abs(tilt) < this.tiltThreshold) this.tiltDirection = undefined;
      else {
        const direction = tilt > 0 ? 1 : -1;
        if (direction !== this.tiltDirection) {
          this.tiltDirection = direction;
          this.tiltSince = now;
        } else if (now - this.tiltSince >= 80) {
          this.slashDirection = direction;
          this.clearFist();
          return 'slash';
        }
      }
    } else {
      this.tiltDirection = undefined;
    }
    const directSpell = heldSpells[pose];
    const holdTime = directSpell ? (pose === 'Victory' || pose === 'Pointing_Up' ? 320 : 410) : 120;
    if (this.consumed || now - this.since < holdTime) return;
    this.consumed = true;
    if (pose === 'Closed_Fist') {
      this.fistAt = now;
      this.fistAngle = angle;
    }
    if (pose === 'Open_Palm' && this.primed) {
      this.clearFist();
      return 'ember';
    }
    if (directSpell) {
      this.clearFist();
      return directSpell;
    }
  }
}

type Support = { id: string; anchored: boolean; links: readonly string[] };

export function findUnsupported(pieces: readonly Support[]) {
  const byId = new Map(pieces.map((piece) => [piece.id, piece]));
  const connected = new Set<string>();
  const queue = pieces.filter((piece) => piece.anchored);
  for (const piece of queue) connected.add(piece.id);
  for (let index = 0; index < queue.length; index++) {
    for (const id of queue[index].links) {
      const neighbor = byId.get(id);
      if (!neighbor || connected.has(id)) continue;
      connected.add(id);
      queue.push(neighbor);
    }
  }
  return pieces.filter((piece) => !connected.has(piece.id)).map((piece) => piece.id);
}

export class Terrain {
  readonly cells = 112;
  readonly size = 224;
  readonly step = this.size / this.cells;
  readonly half = this.size / 2;
  readonly floor = -5;
  readonly heights = new Float32Array((this.cells + 1) ** 2);

  constructor() {
    this.reset();
  }

  reset() {
    const peaks = [
      [-49, -57, 25, 19, 20], [-34, -66, 13, 12, 16], [-66, -61, 11, 16, 13],
      [53, -51, 12, 22, 14], [52, 30, 8, 18, 17], [-55, 40, 9, 24, 17],
      [15, -79, 13, 25, 14], [-19, 83, 7, 27, 16], [83, 72, 6, 20, 20],
    ];
    for (let row = 0; row <= this.cells; row++) {
      for (let column = 0; column <= this.cells; column++) {
        const x = this.coordinate(column);
        const z = this.coordinate(row);
        let height = Math.sin(x * 0.073) * Math.cos(z * 0.073) * 0.44;
        for (const [centerX, centerZ, peak, width, depth] of peaks) {
          height += peak * Math.exp(-(((x - centerX) / width) ** 2 + ((z - centerZ) / depth) ** 2));
        }
        const noise = Math.sin(x * 0.51 + z * 0.22) * Math.cos(z * 0.36 - x * 0.19);
        height += noise * Math.min(height / 10, 1.15);
        this.heights[this.index(column, row)] = height;
      }
    }
  }

  coordinate(index: number) { return index * this.step - this.half; }

  index(column: number, row: number) { return row * (this.cells + 1) + column; }

  heightAt(x: number, z: number) {
    const column = Math.max(0, Math.min(this.cells, (x + this.half) / this.step));
    const row = Math.max(0, Math.min(this.cells, (z + this.half) / this.step));
    const left = Math.min(Math.floor(column), this.cells - 1);
    const top = Math.min(Math.floor(row), this.cells - 1);
    const u = column - left;
    const v = row - top;
    const a = this.heights[this.index(left, top)];
    const b = this.heights[this.index(left + 1, top)];
    const c = this.heights[this.index(left, top + 1)];
    const d = this.heights[this.index(left + 1, top + 1)];
    return u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }

  crater(x: number, z: number, radius: number, depth: number) {
    const x0 = Math.max(0, Math.floor((x - radius + this.half) / this.step));
    const x1 = Math.min(this.cells, Math.ceil((x + radius + this.half) / this.step));
    const z0 = Math.max(0, Math.floor((z - radius + this.half) / this.step));
    const z1 = Math.min(this.cells, Math.ceil((z + radius + this.half) / this.step));
    let changed = false;
    for (let row = z0; row <= z1; row++) {
      for (let column = x0; column <= x1; column++) {
        const distance = Math.hypot(this.coordinate(column) - x, this.coordinate(row) - z);
        if (distance >= radius) continue;
        const index = this.index(column, row);
        const height = Math.max(this.floor, this.heights[index] - depth * (1 - (distance / radius) ** 2) ** 2);
        if (height < this.heights[index]) {
          this.heights[index] = height;
          changed = true;
        }
      }
    }
    return changed;
  }
}
