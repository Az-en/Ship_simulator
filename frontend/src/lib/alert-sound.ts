// Generated with Web Audio, so there are no sound files to load.

interface Tone {
  frequency: number;
  start: number; // seconds
  duration: number;
}

const ALARM: Tone[] = [0, 0.4, 0.8].flatMap((start) => [
  { frequency: 880, start, duration: 0.18 },
  { frequency: 660, start: start + 0.2, duration: 0.18 },
]);
const CHIME: Tone[] = [
  { frequency: 587, start: 0, duration: 0.15 },
  { frequency: 440, start: 0.18, duration: 0.25 },
];

let context: AudioContext | null = null;
let alarmEndsAt = 0;
let chimeEndsAt = 0;

/** Schedules the tones and returns the time at which they end. */
function play(audio: AudioContext, tones: Tone[], volume: number): number {
  let end = 0;
  for (const { frequency, start, duration } of tones) {
    const from = audio.currentTime + start;
    const to = from + duration;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = "triangle";
    oscillator.frequency.value = frequency;
    // Short fades avoid clicks
    gain.gain.setValueAtTime(0, from);
    gain.gain.linearRampToValueAtTime(volume, from + 0.02);
    gain.gain.setValueAtTime(volume, to - 0.03);
    gain.gain.linearRampToValueAtTime(0, to);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(from);
    oscillator.stop(to);
    end = Math.max(end, to);
  }
  return end;
}

/** Browsers allow sound only after a click, which choosing a role provides. */
async function getContext(): Promise<AudioContext> {
  context ??= new AudioContext();
  if (context.state !== "running") await context.resume();
  return context;
}

/** For critical alerts. Simultaneous alerts share one alarm. */
export async function playAlarm() {
  const audio = await getContext();
  if (audio.currentTime < alarmEndsAt) return;
  alarmEndsAt = play(audio, ALARM, 0.25);
}

/** For warnings. Stays silent while another sound is playing. */
export async function playChime() {
  const audio = await getContext();
  if (audio.currentTime < Math.max(alarmEndsAt, chimeEndsAt)) return;
  chimeEndsAt = play(audio, CHIME, 0.15);
}
