import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Browser speech, used as a stand-in. The production voice service sits behind the
 * backend, so replace the bodies of these two hooks and leave the components alone.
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

export function useDictation(value: string, onChange: (text: string) => void, lang?: string) {
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState('');
  const rec = useRef<Recognition | null>(null);
  const change = useRef(onChange);
  change.current = onChange;

  const toggle = useCallback(() => {
    if (rec.current) { rec.current.stop(); return; }
    const C = Ctor();
    if (!C) { setProblem('Voice is not available in this browser. You can type instead.'); return; }
    window.speechSynthesis?.cancel();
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
      setProblem(e.error === 'not-allowed' ? 'The microphone is blocked here. You can type instead.' : 'Voice stopped working. You can type instead.');
    };
    r.onend = () => { rec.current = null; setListening(false); };
    rec.current = r;
    setProblem('');
    try { r.start(); setListening(true); } catch { rec.current = null; setProblem('Voice could not start. You can type instead.'); }
  }, [value, lang]);

  useEffect(() => () => { rec.current?.abort(); rec.current = null; }, []);
  return { listening, problem, toggle };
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
