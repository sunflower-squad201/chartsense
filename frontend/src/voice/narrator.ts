import { speak } from '../api';
import { languages } from '../language/languages';

/** What to say, written the way it should be pronounced. */
export interface Spoken { text: string; lang: string }

const KEY = 'chartsense.voice';
/** On unless the learner turned it off. One choice for the whole app. */
export const voiceOn = () => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } };
export const rememberVoice = (on: boolean) => { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* not remembered */ } };

const synth = typeof window === 'undefined' ? undefined : window.speechSynthesis;
const player = typeof Audio === 'undefined' ? undefined : new Audio();

/** Phones only let a player make sound later if a tap started it once. */
if (speak && player && typeof document !== 'undefined') {
  const unlock = () => { if (!player.src) { player.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='; void player.play().catch(() => {}); } };
  document.addEventListener('pointerup', unlock, { once: true, capture: true });
  document.addEventListener('keydown', unlock, { once: true, capture: true });
}

const sounds = new Map<string, Promise<Blob>>();
/** Unsupported narration locales should go directly to the device voice, not poison other languages. */
const failedLanguages = new Set<string>();
const canUseSarvam = (lang: string) => Boolean(speak && languages.some(l => l.code === lang && l.voice) && !failedLanguages.has(lang));
function sound(s: Spoken): Promise<Blob> {
  const key = `${s.lang}|${s.text}`;
  let p = sounds.get(key);
  if (!p) {
    p = speak!(s.text, s.lang);
    sounds.set(key, p);
    p.catch(() => sounds.delete(key));
    if (sounds.size > 80) sounds.delete(sounds.keys().next().value!);
  }
  return p;
}

const wait = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
async function deviceVoice(lang: string) {
  if (!synth) return;
  if (!synth.getVoices().length) await Promise.race([new Promise<void>((ok) => synth.addEventListener?.('voiceschanged', () => ok(), { once: true })), wait(1200)]);
  const all = synth.getVoices(), code = (v: SpeechSynthesisVoice) => v.lang.replace('_', '-').toLowerCase();
  const exact = all.filter((v) => code(v) === lang.toLowerCase()), near = all.filter((v) => code(v).split('-')[0] === lang.split('-')[0]);
  const from = exact.length ? exact : near;
  return from.find((v) => /female|swara|lekha|kalpana|neerja|heera|veena|google/i.test(v.name) && !/\bmale/i.test(v.name)) ?? from[0];
}

let turn = 0;
let finish: (() => void) | null = null;
let keep: SpeechSynthesisUtterance | null = null; // Chrome forgets to call onend if nothing holds this.

export function hush() {
  turn++;
  player?.pause();
  synth?.cancel();
  finish?.();
  finish = null;
  keep = null;
}

/** Says one line and settles when she has finished, or was interrupted. False means nothing could be heard. */
export async function say(s: Spoken): Promise<boolean> {
  hush();
  const mine = turn;
  const over = (longest: number) => new Promise<void>((ok) => { const t = setTimeout(ok, longest); finish = () => { clearTimeout(t); ok(); }; });
  if (canUseSarvam(s.lang) && player) {
    let blob: Blob | void = undefined;
    try { blob = await Promise.race([sound(s), wait(7000)]); } catch { failedLanguages.add(s.lang); }
    if (mine !== turn) return true;
    if (blob) {
      const url = URL.createObjectURL(blob);
      try {
        const done = over(40_000);
        player.onended = () => { if (mine === turn) finish?.(); };
        player.src = url;
        await player.play();
        await done;
        return true;
      } catch { finish?.(); if (mine !== turn) return true; } finally { URL.revokeObjectURL(url); }
    }
    // A slow or unavailable provider must not prevent device narration.
  }
  const voice = await deviceVoice(s.lang);
  if (mine !== turn) return true;
  if (!voice || !synth) return false;
  const u = new SpeechSynthesisUtterance(s.text);
  u.voice = voice; u.lang = voice.lang; u.rate = 0.98;
  let heard = true;
  const done = over(4000 + s.text.length * 160);
  u.onend = () => { if (mine === turn) finish?.(); };
  u.onerror = () => { if (mine === turn) { heard = false; finish?.(); } };
  keep = u;
  synth.speak(keep);
  await done;
  return heard;
}

/** Fetches lines before they are needed, two at a time, so she speaks as the chart moves. */
export function getReady(lines: Spoken[]): () => void {
  let stop = !speak;
  const left = lines.filter(s => canUseSarvam(s.lang));
  const work = async () => { while (!stop && left.length) { const s = left.shift()!; if (!canUseSarvam(s.lang)) continue; try { await sound(s); } catch { failedLanguages.add(s.lang); } } };
  void work(); void work();
  return () => { stop = true; };
}
