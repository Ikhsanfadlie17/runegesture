import type { GestureRecognizer, NormalizedLandmark } from '@mediapipe/tasks-vision';
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';
import { GestureSequence, spells } from './rules.ts';
import type { SlashDirection, Spell } from './rules.ts';
import type { TrackedHand } from './hands.ts';
import { SlashCalibration, slashThresholdRange, summarizePlaytest } from './portfolio.ts';
import type { PlaytestEvent } from './portfolio.ts';

const calibrationKey = 'runegesture:slash-threshold';

const connections = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9],
  [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17],
  [17, 18], [18, 19], [19, 20], [0, 17],
];

const poseNames: Record<string, string> = {
  No_Hand: 'Tangan belum terlihat',
  None: 'Tangan terlihat',
  Closed_Fist: 'Tangan terkepal',
  Open_Palm: 'Telapak terbuka',
  Victory: 'Dua jari V',
  Pointing_Up: 'Telunjuk diangkat',
  Thumb_Up: 'Jempol naik',
  Thumb_Down: 'Jempol turun',
  ILoveYou: 'Jempol, telunjuk, dan kelingking terbuka',
};

type Frame = {
  ms: number;
  expected: string;
  pose: string;
  score: number;
  landmarks: [number, number, number][];
  gesture?: Spell;
  palmRoll?: number;
  slashDirection?: SlashDirection;
};

function readHand(points: NormalizedLandmark[], aspect: number, side: 'left' | 'right'): TrackedHand {
  const wrist = points[0];
  const middle = points[9];
  const roll = Math.atan2((wrist.x - middle.x) * aspect, wrist.y - middle.y);
  function curl(first: number, middleJoint: number, last: number) {
    const a = points[first];
    const b = points[middleJoint];
    const c = points[last];
    const ax = (a.x - b.x) * aspect;
    const ay = a.y - b.y;
    const az = a.z - b.z;
    const cx = (c.x - b.x) * aspect;
    const cy = c.y - b.y;
    const cz = c.z - b.z;
    const length = Math.hypot(ax, ay, az) * Math.hypot(cx, cy, cz);
    return length ? Math.max(0, Math.min(1, ((ax * cx + ay * cy + az * cz) / length + 0.96) / 1.2)) : 0;
  }
  const finger = (base: number) => 0.7 * curl(base, base + 1, base + 2) + 0.3 * curl(base + 1, base + 2, base + 3);
  return { side, roll, x: 0.5 - wrist.x, y: wrist.y - 0.5, curls: [finger(1), finger(5), finger(9), finger(13), finger(17)] };
}

export class CameraGestures {
  private recognizer?: GestureRecognizer;
  private stream?: MediaStream;
  private readonly sequence = new GestureSequence();
  private readonly video: HTMLVideoElement;
  private readonly overlay: HTMLCanvasElement;
  private readonly context: CanvasRenderingContext2D | null;
  private readonly expected: HTMLSelectElement;
  private lastFrame = -Infinity;
  private lastVideo = -1;
  private lastStatus = '';
  private recordingStart?: number;
  private frames: Frame[] = [];
  private events: PlaytestEvent[] = [];
  private calibration?: SlashCalibration;
  private readonly maxFrames = 12000;
  hand?: TrackedHand;
  onStatus: (message: string) => void = () => {};
  onRecording: (recording: boolean, count: number) => void = () => {};
  onCalibration: (active: boolean, message: string) => void = () => {};
  onEnded: () => void = () => {};

  constructor(video: HTMLVideoElement, overlay: HTMLCanvasElement, expected: HTMLSelectElement) {
    this.video = video;
    this.overlay = overlay;
    this.context = overlay.getContext('2d');
    this.expected = expected;
    try {
      const saved = Number(localStorage.getItem(calibrationKey));
      if (saved >= slashThresholdRange[0] && saved <= slashThresholdRange[1]) this.sequence.tiltThreshold = saved;
    } catch {
      // The default threshold remains usable if storage is disabled.
    }
  }

  get active() { return Boolean(this.stream); }
  get recording() { return this.recordingStart !== undefined; }
  get calibrating() { return Boolean(this.calibration); }
  get primed() { return this.sequence.primed; }
  get slashDirection() { return this.sequence.slashDirection; }

  async start() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Gunakan localhost atau HTTPS untuk kamera.');
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
    });
    this.stream = stream;
    try {
      this.video.srcObject = stream;
      await this.video.play();
      if (!this.recognizer) {
        const { GestureRecognizer } = await import('@mediapipe/tasks-vision');
        this.recognizer = await GestureRecognizer.createFromOptions({ wasmLoaderPath, wasmBinaryPath }, {
          baseOptions: {
            modelAssetPath: new URL(import.meta.env.BASE_URL + 'models/gesture_recognizer.task', document.baseURI).href,
          },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          cannedGesturesClassifierOptions: { scoreThreshold: 0.63 },
        });
      }
      if (!stream.getVideoTracks().some((track) => track.readyState === 'live')) {
        throw new Error('Kamera berhenti sebelum model siap.');
      }
      for (const track of stream.getVideoTracks()) {
        track.addEventListener('ended', () => {
          if (this.stream !== stream) return;
          this.stop();
          this.onEnded();
        }, { once: true });
      }
      this.lastFrame = -Infinity;
      this.lastVideo = -1;
      this.setStatus('Tangan belum terlihat');
    } catch (error) {
      this.stop();
      throw error;
    }
  }

  stop() {
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    this.stream = undefined;
    this.video.srcObject = null;
    this.sequence.reset();
    this.cancelCalibration();
    this.hand = undefined;
    this.context?.clearRect(0, 0, this.overlay.width, this.overlay.height);
    if (this.recording) this.endRecording();
  }

  resetSequence() { this.sequence.reset(); }

  startCalibration() {
    if (!this.active || this.recording) return;
    this.sequence.reset();
    this.calibration = new SlashCalibration();
    this.onCalibration(true, '1 dari 3 · Tahan kepalan dengan tangan tegak.');
  }

  cancelCalibration(message = '') {
    if (!this.calibration) return;
    this.calibration = undefined;
    this.sequence.reset();
    this.onCalibration(false, message);
  }

  private tuneSlash(pose: string, now: number) {
    const calibration = this.calibration!;
    const threshold = calibration.update(pose, this.hand?.roll, now);
    if (threshold !== undefined) {
      this.sequence.tiltThreshold = threshold;
      try { localStorage.setItem(calibrationKey, String(threshold)); } catch { /* Current session retains the value. */ }
      this.cancelCalibration('Kalibrasi selesai · Tebasan aktif pada ' + Math.round(threshold * 180 / Math.PI) + '°.');
    } else if (calibration.stage === 'tilt') {
      this.onCalibration(true, '2 dari 3 · Miringkan kepalan ke samping (' + Math.round(calibration.tilt * 180 / Math.PI) + '°).');
    } else if (calibration.stage === 'palm') {
      this.onCalibration(true, '3 dari 3 · Buka telapak dan tahan sebentar.');
    }
  }

  private setStatus(status: string) {
    if (status === this.lastStatus) return;
    this.lastStatus = status;
    this.onStatus(status);
  }

  tick(now: number): Spell | undefined {
    if (!this.stream || !this.recognizer || this.video.readyState < 2 ||
        now - this.lastFrame < 48 || this.lastVideo === this.video.currentTime) return;
    this.lastFrame = now;
    this.lastVideo = this.video.currentTime;
    const result = this.recognizer.recognizeForVideo(this.video, now);
    const landmarks = result.landmarks[0] ?? [];
    const category = result.gestures[0]?.[0];
    const pose = landmarks.length ? category?.categoryName ?? 'None' : 'No_Hand';
    const side = result.handedness[0]?.[0]?.categoryName === 'Left' ? 'left' : 'right';
    this.hand = landmarks.length === 21 ? readHand(landmarks, this.video.videoWidth / this.video.videoHeight, side) : undefined;
    this.drawLandmarks(landmarks);
    if (this.calibrating) {
      this.tuneSlash(pose, now);
      this.setStatus(poseNames[pose] ?? 'Tangan terlihat');
      return;
    }
    const spell = this.sequence.update(pose, now, this.hand?.roll);
    this.setStatus(spell ? 'Terdeteksi · ' + spells[spell].name :
      this.sequence.primed ? 'Miringkan untuk menebas atau buka telapak untuk Bola Bara.' : poseNames[pose] ?? 'Tangan terlihat');
    if (this.recordingStart !== undefined) {
      if (spell) this.recordEvent({ type: 'detected', spell, source: 'webcam' }, now);
      this.frames.push({
        ms: Math.round(now - this.recordingStart),
        expected: this.expected.value,
        pose,
        score: Number((category?.score ?? 0).toFixed(4)),
        landmarks: landmarks.map(({ x, y, z }) => [x, y, z].map((value) => Number(value.toFixed(5))) as [number, number, number]),
        gesture: spell,
        palmRoll: this.hand?.roll,
        slashDirection: spell === 'slash' ? this.sequence.slashDirection : undefined,
      });
      if (this.frames.length >= this.maxFrames) this.endRecording();
      else if (this.frames.length % 10 === 1) this.onRecording(true, this.frames.length);
    }
    return spell;
  }

  private drawLandmarks(landmarks: NormalizedLandmark[]) {
    const context = this.context;
    if (!context) return;
    const width = this.video.videoWidth;
    const height = this.video.videoHeight;
    if (this.overlay.width !== width || this.overlay.height !== height) {
      this.overlay.width = width;
      this.overlay.height = height;
    }
    context.clearRect(0, 0, width, height);
    if (landmarks.length !== 21) return;
    context.strokeStyle = '#f2ce8d';
    context.lineWidth = Math.max(2, width / 220);
    context.beginPath();
    for (const [from, to] of connections) {
      context.moveTo(landmarks[from].x * width, landmarks[from].y * height);
      context.lineTo(landmarks[to].x * width, landmarks[to].y * height);
    }
    context.stroke();
    context.fillStyle = '#e1ffe0';
    for (const landmark of landmarks) {
      context.beginPath();
      context.arc(landmark.x * width, landmark.y * height, width / 190, 0, Math.PI * 2);
      context.fill();
    }
  }

  startRecording(now: number) {
    if (!this.active || this.calibrating) return;
    this.frames = [];
    this.events = [];
    this.recordingStart = now;
    this.onRecording(true, 0);
  }

  endRecording() {
    this.recordingStart = undefined;
    this.onRecording(false, this.frames.length);
  }

  recordEvent(event: Omit<PlaytestEvent, 'ms' | 'expected'>, now: number) {
    if (this.recordingStart === undefined || this.events.length >= this.maxFrames) return;
    this.events.push({ ...event, ms: Math.round(now - this.recordingStart), expected: this.expected.value });
  }

  summary() { return summarizePlaytest(this.events, this.frames); }

  download() {
    if (!this.frames.length) return;
    const data = {
      schema: 3, startedWith: 'MediaPipe Gesture Recognizer', format: 'normalized [x, y, z]',
      frames: this.frames, events: this.events, summary: this.summary(),
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'runegesture-sesi-gestur.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
