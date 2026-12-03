import './styles.css';
import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import RAPIER from '@dimforge/rapier3d-compat';
import { Arena } from './arena.ts';
import { CameraGestures } from './gestures.ts';
import { FirstPersonHands } from './hands.ts';
import type { CastAnimation } from './hands.ts';
import { CastWindup, cooldownRemaining, createCharacter, spellOrder, spells } from './rules.ts';
import type { SlashDirection, Spell } from './rules.ts';
import { SpellEffects } from './spell-effects.ts';
import type { Aim, CastSource } from './spell-effects.ts';
import { RuneAudio } from './audio.ts';
import { RuneTrial, trialGoals } from './portfolio.ts';

const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const game = get('game');
const viewport = get('viewport');
const play = get<HTMLButtonElement>('play');
const trialButton = get<HTMLButtonElement>('start-trial');
const trialPanel = get('trial-panel');
const trialTime = get('trial-time');
const trialList = get('trial-goals');
const trialStatus = get('trial-status');
const panel = get('start-panel');
const title = get('start-title');
const description = get('start-description');
const notice = get('notice');
const reticle = get('reticle');
const castStage = get('cast-stage');
const castLabel = get('cast-label');
const castMeter = get<HTMLProgressElement>('cast-meter');
const cameraButton = get<HTMLButtonElement>('camera-toggle');
const soundButton = get<HTMLButtonElement>('sound-toggle');
const resetButton = get<HTMLButtonElement>('reset-arena');
const cameraPanel = get('camera-panel');
const cameraStatus = get('camera-status');
const gestureStatus = get('gesture-status');
const cameraView = cameraPanel.querySelector<HTMLElement>('.camera-view')!;
const recordButton = get<HTMLButtonElement>('record');
const markButton = get<HTMLButtonElement>('mark-attempt');
const calibrateButton = get<HTMLButtonElement>('calibrate');
const calibrationStatus = get('calibration-status');
const exportButton = get<HTMLButtonElement>('export');
const recordStatus = get('record-status');
const hpMeter = get<HTMLMeterElement>('hp-meter');
const manaMeter = get<HTMLMeterElement>('mana-meter');
const hpValue = get('hp-value');
const manaValue = get('mana-value');
const destroyedValue = get('destroyed');
const cratersValue = get('craters');
const fpsValue = get('fps');
const damageFlash = get('damage-flash');
const spellList = get('spell-list');
const expected = get<HTMLSelectElement>('expected');
const spellKeys = new Map<string, Spell>();

const spellCards = spellOrder.map((spell) => {
  const { key, name, gesture, color, cost } = spells[spell];
  const card = document.createElement('div');
  const hotkey = document.createElement('kbd');
  const icon = document.createElement('i');
  const text = document.createElement('div');
  const title = document.createElement('b');
  const hint = document.createElement('span');
  const status = document.createElement('small');
  card.className = 'spell ' + spell;
  card.dataset.spell = spell;
  card.style.setProperty('--spell-color', '#' + color.toString(16));
  hotkey.textContent = String(key);
  icon.className = 'spell-glyph';
  icon.setAttribute('aria-hidden', 'true');
  title.textContent = name;
  hint.textContent = gesture;
  status.textContent = cost + ' mana';
  text.append(title, hint);
  card.append(hotkey, icon, text, status);
  spellList.append(card);
  expected.add(new Option(name, spell));
  spellKeys.set('Digit' + key, spell);
  return { card, spell, status };
});

const cameraGestures = new CameraGestures(
  get<HTMLVideoElement>('camera-video'), get<HTMLCanvasElement>('camera-overlay'), expected,
);
const audio = new RuneAudio();
const goalRows = trialGoals.map(({ label }) => {
  const row = document.createElement('li');
  row.textContent = label;
  trialList.append(row);
  return row;
});
const fixedStep = 1 / 60;

function lightArena(scene: THREE.Scene) {
  const sky = new THREE.Mesh(new THREE.SphereGeometry(220, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      high: { value: new THREE.Color(0x79a8b3) },
      low: { value: new THREE.Color(0xe1d5ac) },
      sun: { value: new THREE.Vector3(-0.54, 0.34, -0.77).normalize() },
    },
    vertexShader: `
      varying vec3 direction;
      void main() {
        direction = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 high;
      uniform vec3 low;
      uniform vec3 sun;
      varying vec3 direction;
      void main() {
        vec3 ray = normalize(direction);
        float glow = max(dot(ray, sun), 0.0);
        vec3 color = mix(low, high, smoothstep(-0.07, 0.8, ray.y));
        color += vec3(0.26, 0.17, 0.06) * pow(glow, 18.0);
        color += vec3(0.87, 0.53, 0.23) * smoothstep(0.9992, 0.9996, glow);
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  sky.renderOrder = -5;
  scene.add(sky);
  scene.add(new THREE.HemisphereLight(0xf1edda, 0x6f755d, 2.0));
  const sun = new THREE.DirectionalLight(0xffe3b5, 3.0);
  sun.position.set(-38, 54, 21);
  sun.target.position.set(0, 0, -17);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1536, 1536);
  sun.shadow.camera.left = -43;
  sun.shadow.camera.right = 43;
  sun.shadow.camera.top = 40;
  sun.shadow.camera.bottom = -40;
  sun.shadow.camera.far = 140;
  sun.shadow.bias = -0.00035;
  sun.shadow.normalBias = 0.035;
  scene.add(sun, sun.target);
}

async function launch() {
  await RAPIER.init();
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xc0bda1, 56, 164);
  const view = new THREE.PerspectiveCamera(60, 1, 0.08, 260);
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.07;
  renderer.autoClear = false;
  viewport.append(renderer.domElement);
  lightArena(scene);

  const physics = new RAPIER.World({ x: 0, y: -19.5, z: 0 });
  physics.timestep = fixedStep;
  const arena = new Arena(scene, physics);
  const player = physics.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
  const collider = physics.createCollider(RAPIER.ColliderDesc.capsule(0.52, 0.33), player);
  const controller = physics.createCharacterController(0.018);
  controller.enableSnapToGround(0.38);
  controller.enableAutostep(0.36, 0.24, false);
  controller.setMaxSlopeClimbAngle(Math.PI * 0.33);
  const controls = new PointerLockControls(view, renderer.domElement);
  const pressed = new Set<string>();
  const direction = new THREE.Vector3();
  const gravity = 19.5;
  const hands = new FirstPersonHands();
  const effects = new SpellEffects(scene, arena, collider, (spell, source, now) => {
    renderer.shadowMap.needsUpdate = true;
    audio.play('impact', spell);
    cameraGestures.recordEvent({ type: 'impact', spell, ...source }, now);
  });
  const { x: craterX, z: craterZ } = arena.craterTarget;
  const goalMarkers = [0xf9d993, 0xffac8a, 0x81e1ec].map((color) => {
    const marker = new THREE.Mesh(new THREE.RingGeometry(0.82, 0.99, 32), new THREE.MeshBasicMaterial({
      color, side: THREE.DoubleSide, transparent: true, opacity: 0.82, depthWrite: false,
    }));
    marker.visible = false;
    scene.add(marker);
    return marker;
  });
  goalMarkers[0].position.set(0, 1.45, -21.78);
  goalMarkers[1].position.set(-14, 4.66, -22.72);
  goalMarkers[2].position.set(craterX, 0, craterZ);
  goalMarkers[2].scale.setScalar(2.25);
  goalMarkers[2].rotation.x = -Math.PI / 2;
  const windup = new CastWindup();
  const shield = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.17, 1),
    new THREE.MeshBasicMaterial({ color: spells.shield.color, wireframe: true, transparent: true, opacity: 0.43, depthWrite: false }),
  );
  shield.position.set(0, -0.36, -0.28);
  shield.visible = false;
  view.add(shield);
  scene.add(view);

  let character = createCharacter();
  let playing = false;
  let everPlayed = false;
  let keyboardLook = false;
  let aimLocked = false;
  let jumpQueued = false;
  let velocityY = 0;
  let lastDamage = -Infinity;
  let noticeUntil = 0;
  let accumulator = 0;
  let fpsStart = performance.now();
  let frames = 0;
  let lastTime = fpsStart;
  let castAim: { aim: Aim; source: CastSource } | undefined;
  let castId = 0;
  let trial: RuneTrial | undefined;
  let handAnimation: CastAnimation | undefined;

  function announce(message: string, now = performance.now(), duration = 1450) {
    notice.textContent = message;
    noticeUntil = now + duration;
  }

  function resize() {
    const width = Math.max(1, viewport.clientWidth);
    const height = Math.max(1, viewport.clientHeight);
    renderer.setSize(width, height, false);
    view.aspect = width / height;
    view.updateProjectionMatrix();
    hands.resize(view.aspect);
  }

  function spawn() {
    const position = { x: 0, y: arena.terrain.heightAt(0, 2) + 0.88, z: 2 };
    player.setTranslation(position, true);
    player.setNextKinematicTranslation(position);
    view.position.set(position.x, position.y + 0.67, position.z);
    view.rotation.set(-0.035, 0, 0, 'YXZ');
    velocityY = 0;
    jumpQueued = false;
  }

  function setAimLock(locked: boolean) {
    aimLocked = locked;
    controls.pointerSpeed = locked ? 0 : 0.86;
    reticle.classList.toggle('locked', locked);
  }

  function renderHud(now: number) {
    const hp = Math.ceil(character.hp);
    const mana = Math.floor(character.mana + 0.0001);
    if (hpMeter.value !== hp) {
      hpMeter.value = hp;
      hpValue.textContent = String(hp);
    }
    if (manaMeter.value !== mana) {
      manaMeter.value = mana;
      manaValue.textContent = String(mana);
    }
    destroyedValue.textContent = String(arena.destroyed);
    cratersValue.textContent = String(arena.craters);
    for (const { card, spell, status } of spellCards) {
      const remaining = cooldownRemaining(character, spell, now);
      card.dataset.active = String(remaining > 0);
      card.dataset.charging = String(windup.pending?.spell === spell);
      const label = remaining > 0 ? (remaining / 1000).toFixed(1) + ' dtk' : spells[spell].cost + ' mana';
      if (status.textContent !== label) status.textContent = label;
    }
    castStage.hidden = !windup.pending;
    if (windup.pending) castMeter.value = (now - windup.pending.started) / spells[windup.pending.spell].windup;
    shield.visible = character.shieldUntil > now;
    if (shield.visible) {
      shield.rotation.y += 0.007;
      shield.material.opacity = 0.23 + Math.sin(now * 0.008) * 0.07;
    }
    if (now >= noticeUntil && notice.textContent) notice.textContent = '';
    if (now - lastDamage > 190) damageFlash.classList.remove('visible');
  }

  function renderTrial() {
    const current = trial;
    trialPanel.hidden = !current;
    for (const [index, marker] of goalMarkers.entries()) marker.visible = Boolean(current && !current.result && !current.done[index]);
    if (!current) return;
    const seconds = Math.ceil(current.remaining / 1000);
    trialTime.textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    for (const [index, row] of goalRows.entries()) {
      row.dataset.done = String(current.done[index]);
      const text = (current.done[index] ? '✓ ' : '') + trialGoals[index].label;
      if (row.textContent !== text) row.textContent = text;
    }
    goalMarkers[2].position.y = arena.terrain.heightAt(craterX, craterZ) + 0.11;
    const incomplete = current.done.findIndex((done) => !done);
    const text = current.result ? (
      (current.result === 'success' ? 'Ujian selesai' : current.result === 'defeated' ? 'HP habis' : 'Waktu habis') +
      ' · ' + current.score + ' poin · ' + current.manaSpent + ' mana'
    ) : trialGoals[incomplete]?.hint ?? '';
    if (trialStatus.textContent !== text) trialStatus.textContent = text;
    if (current.result) trialPanel.dataset.result = current.result;
    else delete trialPanel.dataset.result;
  }

  function reset() {
    trial = undefined;
    renderTrial();
    effects.clear();
    cancelWindup();
    arena.reset();
    renderer.shadowMap.needsUpdate = true;
    character = createCharacter();
    lastDamage = -Infinity;
    setAimLock(false);
    spawn();
    physics.step();
    renderHud(performance.now());
    if (!playing) {
      title.textContent = 'Arena Latihan';
      description.textContent = 'Arena siap. Bidik bangunan atau lereng untuk mencoba jurus.';
      play.textContent = 'Masuk arena';
    }
    announce('Arena direset');
  }

  function begin(fallback: boolean) {
    keyboardLook = fallback;
    lastTime = performance.now();
    playing = true;
    everPlayed = true;
    game.classList.add('playing');
    panel.hidden = true;
    document.activeElement instanceof HTMLElement && document.activeElement.blur();
    cameraGestures.cancelCalibration();
    cameraGestures.resetSequence();
    if (fallback) announce('Gunakan tombol panah untuk membidik', performance.now(), 2500);
  }

  function pause() {
    playing = false;
    keyboardLook = false;
    pressed.clear();
    jumpQueued = false;
    accumulator = 0;
    setAimLock(false);
    cancelWindup();
    game.classList.remove('playing');
    panel.hidden = false;
    const defeated = character.hp <= 0;
    title.textContent = defeated ? 'Tenaga habis' : everPlayed ? 'Dijeda' : 'Arena Latihan';
    description.textContent = defeated ? 'Pulihkan arena untuk mengisi HP dan mana.' : 'Tekan lanjutkan untuk kembali membidik dan menggunakan jurus.';
    play.textContent = defeated ? 'Pulihkan arena' : 'Lanjutkan';
  }

  function cancelWindup() {
    windup.cancel();
    castAim = undefined;
    handAnimation = undefined;
    castStage.hidden = true;
  }

  function cast(spell: Spell, now: number, slashDirection: SlashDirection = 1, input: CastSource['source'] = 'keyboard') {
    const result = windup.begin(character, spell, now, slashDirection);
    if (result !== 'winding') {
      if (result !== 'busy') {
        announce(result === 'mana' ? 'Mana belum cukup' : result === 'cooldown' ? 'Jurus masih cooldown' : 'Pulihkan arena', now);
      }
      return;
    }
    const aim = {
      origin: view.position.clone(),
      forward: view.getWorldDirection(new THREE.Vector3()),
      right: new THREE.Vector3(1, 0, 0).applyQuaternion(view.quaternion),
      up: new THREE.Vector3(0, 1, 0).applyQuaternion(view.quaternion),
    };
    const source = { source: input, castId: ++castId };
    castAim = { aim, source };
    cameraGestures.recordEvent({ type: 'cast_start', spell, ...source }, now);
    audio.play('charge', spell);
    handAnimation = { ...windup.pending!, side: cameraGestures.hand?.side ?? 'right' };
    castLabel.textContent = spells[spell].name;
    castStage.style.setProperty('--cast-color', '#' + spells[spell].color.toString(16));
    castMeter.value = 0;
    notice.textContent = '';
  }

  function releaseCast(now: number) {
    const released = windup.release(character, now);
    if (!released || !castAim) return;
    const { aim, source } = castAim;
    cameraGestures.recordEvent({ type: 'cast_release', spell: released.spell, ...source }, now);
    trial?.spend(spells[released.spell].cost);
    audio.play('release', released.spell);
    effects.cast(released, aim, character.magicPower, now, source);
    castAim = undefined;
    handAnimation = { ...released, side: handAnimation?.side ?? 'right', releasedAt: now };
    announce(spells[released.spell].name, now, 850);
  }

  function damage(amount: number, now: number) {
    if (now < character.shieldUntil || now - lastDamage < 800) return;
    lastDamage = now;
    character.hp = Math.max(0, character.hp - Math.round(amount));
    damageFlash.classList.add('visible');
    announce('−' + Math.round(amount) + ' HP', now, 900);
    if (character.hp <= 0) {
      if (trial && !trial.result) trial.result = 'defeated';
      if (controls.isLocked) controls.unlock();
      pause();
    }
  }

  function movePlayer(now: number) {
    if (keyboardLook && !aimLocked) {
      const amount = 1.72 * fixedStep;
      view.rotation.y += ((pressed.has('ArrowLeft') ? 1 : 0) - (pressed.has('ArrowRight') ? 1 : 0)) * amount;
      view.rotation.x = THREE.MathUtils.clamp(view.rotation.x +
        ((pressed.has('ArrowUp') ? 1 : 0) - (pressed.has('ArrowDown') ? 1 : 0)) * amount, -1.48, 1.48);
    }
    direction.set(0, 0, -1).applyQuaternion(view.quaternion).setY(0).normalize();
    const forward = Number(pressed.has('KeyW')) - Number(pressed.has('KeyS'));
    const strafe = Number(pressed.has('KeyD')) - Number(pressed.has('KeyA'));
    const speed = (pressed.has('ShiftLeft') || pressed.has('ShiftRight') ? 9 : 5.7) * fixedStep / Math.max(1, Math.hypot(forward, strafe));
    if (jumpQueued && controller.computedGrounded()) velocityY = 6.6;
    jumpQueued = false;
    velocityY -= gravity * fixedStep;
    controller.computeColliderMovement(collider, {
      x: (direction.x * forward - direction.z * strafe) * speed,
      y: velocityY * fixedStep,
      z: (direction.z * forward + direction.x * strafe) * speed,
    });
    const position = player.translation();
    const movement = controller.computedMovement();
    const boundary = arena.terrain.half - 0.55;
    player.setNextKinematicTranslation({
      x: THREE.MathUtils.clamp(position.x + movement.x, -boundary, boundary),
      y: position.y + movement.y,
      z: THREE.MathUtils.clamp(position.z + movement.z, -boundary, boundary),
    });
    if (controller.computedGrounded() && velocityY < 0) {
      if (velocityY < -12) damage((Math.abs(velocityY) - 10) * 1.8, now);
      velocityY = 0;
    } else if (velocityY > 0 && movement.y < velocityY * fixedStep * 0.2) {
      velocityY = 0;
    }
    for (let index = 0; index < controller.numComputedCollisions(); index++) {
      const struck = controller.computedCollision(index)?.collider?.parent();
      if (!struck?.isDynamic()) continue;
      const velocity = struck.linvel();
      const strength = Math.hypot(velocity.x, velocity.y, velocity.z);
      if (strength > 3.8) damage(Math.min(18, strength * 1.9), now);
    }
  }

  function update(now: number) {
    requestAnimationFrame(update);
    const elapsed = Math.max(0, now - lastTime);
    const dt = Math.min(0.06, elapsed / 1000);
    lastTime = now;
    if (cameraGestures.active) {
      try {
        const spell = cameraGestures.tick(now);
        if (spell && playing) cast(spell, performance.now(), cameraGestures.slashDirection, 'webcam');
      } catch (error) {
        console.error(error);
        cameraGestures.stop();
        setCameraUI(false, 'Pemrosesan kamera berhenti. Aktifkan kembali untuk mencoba.');
      }
    }
    if (playing) {
      character.mana = Math.min(character.maxMana, character.mana + dt * 7.5);
      accumulator += dt;
      while (accumulator >= fixedStep && playing) {
        movePlayer(now);
        physics.step();
        accumulator = Math.max(0, accumulator - fixedStep);
      }
      const position = player.translation();
      view.position.set(position.x, position.y + 0.67, position.z);
      releaseCast(now);
      if (arena.tick(now)) renderer.shadowMap.needsUpdate = true;
    }
    effects.tick(dt, now, playing);
    if (playing) trial?.update(elapsed, arena.trialProgress());
    if (trial) renderTrial();
    if (handAnimation?.releasedAt !== undefined && now - handAnimation.releasedAt > 530) handAnimation = undefined;
    hands.update(now, dt, cameraGestures.hand, playing && cameraGestures.primed, handAnimation,
      playing && ['KeyW', 'KeyA', 'KeyS', 'KeyD'].some((code) => pressed.has(code)));
    renderHud(now);
    frames++;
    if (now - fpsStart >= 1000) {
      fpsValue.textContent = String(Math.round(1000 * frames / (now - fpsStart)));
      frames = 0;
      fpsStart = now;
    }
    renderer.clear();
    renderer.render(scene, view);
    renderer.clearDepth();
    renderer.render(hands.scene, hands.lens);
  }

  controls.addEventListener('lock', () => begin(false));
  controls.addEventListener('unlock', pause);
  document.addEventListener('pointerlockerror', () => {
    if (!playing && play.dataset.requested === 'true') begin(true);
  });
  function requestPlay() {
    audio.unlock();
    if (character.hp <= 0) reset();
    play.dataset.requested = 'true';
    if (typeof renderer.domElement.requestPointerLock === 'function') controls.lock();
    else begin(true);
  }
  play.addEventListener('click', requestPlay);
  trialButton.addEventListener('click', () => {
    reset();
    trial = new RuneTrial();
    renderTrial();
    requestPlay();
  });
  resetButton.addEventListener('click', reset);
  document.addEventListener('keydown', (event) => {
    if (!playing || event.ctrlKey || event.altKey || event.metaKey) return;
    const code = event.code;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) event.preventDefault();
    pressed.add(code);
    if (event.repeat) return;
    if (code === 'Escape' && keyboardLook) pause();
    if (code === 'Space') jumpQueued = true;
    if (code === 'KeyT' && cameraGestures.recording) {
      markAttempt();
      announce('Percobaan ditandai', performance.now(), 550);
    }
    if (code === 'KeyF') {
      setAimLock(!aimLocked);
      announce(aimLocked ? 'Bidikan terkunci' : 'Bidikan bebas');
    }
    const spell = spellKeys.get(code);
    if (spell) cast(spell, performance.now());
  });
  document.addEventListener('keyup', ({ code }) => pressed.delete(code));
  window.addEventListener('blur', () => pressed.clear());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden || !playing) return;
    if (controls.isLocked) controls.unlock();
    pause();
  });
  window.addEventListener('pagehide', () => cameraGestures.stop());
  window.addEventListener('resize', resize);
  spawn();
  physics.step();
  resize();
  play.textContent = 'Masuk arena';
  play.disabled = false;
  trialButton.disabled = false;
  requestAnimationFrame(update);
}

function setCameraUI(live: boolean, status: string) {
  cameraPanel.classList.toggle('live', live);
  cameraView.hidden = !live;
  cameraButton.setAttribute('aria-pressed', String(live));
  cameraButton.textContent = live ? 'Matikan kamera' : 'Aktifkan kamera';
  cameraStatus.textContent = live ? 'Kamera aktif' : 'Kamera nonaktif';
  gestureStatus.textContent = status;
  recordButton.disabled = !live;
  calibrateButton.disabled = !live;
  if (!live) calibrationStatus.hidden = true;
}

cameraGestures.onStatus = (status) => { gestureStatus.textContent = status; };
cameraGestures.onEnded = () => setCameraUI(false, 'Koneksi kamera berhenti.');
cameraGestures.onCalibration = (active, message) => {
  calibrateButton.textContent = active ? 'Batalkan kalibrasi' : 'Kalibrasi tebasan';
  recordButton.disabled = !cameraGestures.active || active;
  calibrationStatus.hidden = !message;
  if (calibrationStatus.textContent !== message) calibrationStatus.textContent = message;
};
cameraGestures.onRecording = (recording, count) => {
  recordButton.textContent = recording ? 'Stop' : 'Rekam';
  exportButton.disabled = recording || count === 0;
  calibrateButton.disabled = !cameraGestures.active || recording;
  markButton.disabled = !recording;
  const summary = count && !recording ? Object.values(cameraGestures.summary().attemptsBySpell) : [];
  const attempted = summary.reduce((total, spell) => total + spell.attempts, 0);
  const correct = summary.reduce((total, spell) => total + spell.correct, 0);
  recordStatus.textContent = (recording ? 'Merekam · ' : '') + count + ' frame tersimpan'
    + (attempted ? ' · ' + correct + '/' + attempted + ' percobaan tepat' : '');
};
function markAttempt() { cameraGestures.recordEvent({ type: 'attempt' }, performance.now()); }
markButton.addEventListener('click', markAttempt);
calibrateButton.addEventListener('click', () => {
  if (cameraGestures.calibrating) cameraGestures.cancelCalibration();
  else cameraGestures.startCalibration();
});
soundButton.addEventListener('click', () => {
  audio.muted = !audio.muted;
  soundButton.setAttribute('aria-pressed', String(!audio.muted));
  soundButton.textContent = audio.muted ? 'Suara mati' : 'Suara aktif';
  audio.unlock();
});
recordButton.addEventListener('click', () => {
  if (cameraGestures.recording) cameraGestures.endRecording();
  else cameraGestures.startRecording(performance.now());
});
exportButton.addEventListener('click', () => cameraGestures.download());
cameraButton.addEventListener('click', async () => {
  if (cameraGestures.active) {
    cameraGestures.stop();
    setCameraUI(false, 'Aktifkan kamera untuk memakai gestur.');
    return;
  }
  cameraButton.disabled = true;
  cameraButton.textContent = 'Menyiapkan kamera…';
  gestureStatus.textContent = 'Menunggu izin kamera dan memuat model gestur.';
  try {
    await cameraGestures.start();
    setCameraUI(true, 'Tangan belum terlihat');
  } catch (error) {
    console.error(error);
    const name = error instanceof Error ? error.name : '';
    const status = name === 'NotAllowedError' ? 'Izin kamera ditolak. Izinkan kamera lewat pengaturan situs.' :
      name === 'NotFoundError' ? 'Webcam tidak ditemukan.' :
      name === 'NotReadableError' ? 'Webcam sedang digunakan atau tidak dapat dibuka.' :
      'Kamera atau model gestur gagal dimuat. Coba lagi melalui localhost atau HTTPS.';
    setCameraUI(false, status);
  } finally {
    cameraButton.disabled = false;
  }
});

void launch().catch((error) => {
  console.error(error);
  title.textContent = 'Arena gagal dimuat';
  description.textContent = 'Buka ulang di Chrome atau Edge dengan akselerasi grafis aktif.';
  play.textContent = 'Belum bisa bermain';
});
