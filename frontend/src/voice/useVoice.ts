import { useCallback, useEffect, useRef, useState } from 'react';
import { transcribe } from '../api';
import { useLanguage } from '../language/LanguageContext';

/**
 * Voice input and read-aloud. Components use these two hooks and nothing else.
 */
interface Recognition {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}
const Ctor = (): (new () => Recognition) | undefined => {
  const w = window as unknown as Record<string, new () => Recognition>;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};

const RECORD_LIMIT_MS = 28_000; // Saaras REST takes up to 30 seconds.
const TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
const canRecord = () => typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

function micProblem(error: unknown): string {
  const name = (error as { name?: string })?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'The microphone is blocked. Allow it in the address bar (and in System Settings → Privacy → Microphone for your browser), or type instead.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone was found. You can type instead.';
  if (name === 'NotReadableError') return 'Another app is using the microphone. Close it, or type instead.';
  return 'The microphone could not start. You can type instead.';
}

/**
 * Speak instead of typing. With the backend connected, audio is recorded here and written down by
 * Sarvam Saaras, which works in any browser and all 23 languages and detects the language itself.
 * Without it, the browser's own recogniser is used where it exists.
 */
export function useDictation(value: string, onChange: (text: string) => void, lang?: string) {
  const { heard, chosen } = useLanguage();
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const rec = useRef<Recognition | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const change = useRef(onChange);
  change.current = onChange;
  const latest = useRef(value);
  latest.current = value;

  const record = useCallback(async () => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (error) { setProblem(micProblem(error)); return; }
    const type = TYPES.find((x) => MediaRecorder.isTypeSupported?.(x));
    const r = type ? new MediaRecorder(stream, { mimeType: type }) : new MediaRecorder(stream);
    const parts: Blob[] = [];
    const limit = setTimeout(() => { if (r.state === 'recording') r.stop(); }, RECORD_LIMIT_MS);
    r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
    r.onstop = async () => {
      clearTimeout(limit);
      stream.getTracks().forEach((t) => t.stop());
      recorder.current = null;
      setListening(false);
      const audio = new Blob(parts, { type: (r.mimeType || type || 'audio/webm') });
      if (audio.size < 1000 || !transcribe) { setProblem('Nothing was heard. Try again, a little closer to the microphone.'); return; }
      setBusy(true);
      try {
        const { transcript, language } = await transcribe(audio, chosen ? lang : undefined);
        if (!transcript.trim()) { setProblem('Nothing was heard. Try again, a little closer to the microphone.'); return; }
        change.current([latest.current.trim(), transcript.trim()].filter(Boolean).join(' '));
        heard(language);
      } catch {
        setProblem('Sarvam could not write that down just now. Try again, or type instead.');
      } finally { setBusy(false); }
    };
    recorder.current = r;
    r.start();
    setListening(true);
  }, [chosen, lang, heard]);

  const browser = useCallback(() => {
    const C = Ctor();
    if (!C) { setProblem('Voice is not available in this browser. You can type instead.'); return; }
    const r = new C();
    const before = value.trim();
    r.lang = lang || navigator.language || 'en-IN';
    r.interimResults = true;
    r.continuous = true;
    r.onresult = (e) => {
      const said = Array.from(e.results).map((x) => x[0].transcript.trim()).join(' ');
      change.current([before, said].filter(Boolean).join(' '));
    };
    r.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      setProblem(e.error === 'not-allowed' ? 'The microphone is blocked here. You can type instead.'
        : e.error === 'language-not-supported' ? 'This browser cannot listen in this language. You can type instead.'
        : 'Voice stopped working. You can type instead.');
    };
    r.onend = () => { rec.current = null; setListening(false); };
    rec.current = r;
    try { r.start(); setListening(true); } catch { rec.current = null; setProblem('Voice could not start. You can type instead.'); }
  }, [value, lang]);

  const toggle = useCallback(() => {
    if (busy) return;
    if (recorder.current) { recorder.current.stop(); return; }
    if (rec.current) { rec.current.stop(); return; }
    window.speechSynthesis?.cancel();
    setProblem('');
    if (transcribe && canRecord()) void record(); else browser();
  }, [busy, record, browser]);

  useEffect(() => () => {
    rec.current?.abort(); rec.current = null;
    const r = recorder.current;
    if (r) { r.onstop = null; if (r.state !== 'inactive') r.stop(); r.stream.getTracks().forEach((t) => t.stop()); }
  }, []);
  return { listening, busy, problem, toggle };
}

export function useReadAloud(text: string, on: boolean, lang: string) {
  useEffect(() => {
    const synth = window.speechSynthesis;
    if (!on || !synth || !text) return;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    u.rate = 0.98;
    synth.speak(u);
    return () => synth.cancel();
  }, [text, on, lang]);
}
