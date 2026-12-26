import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api } from '../api';
import { Menu } from '../workspace/Menu';
import { languages, SOURCE, type Language } from './languages';

interface Value {
  language: Language;
  /** Languages the connected backend can answer in. */
  ready: string[];
  /** True once the learner chose a language by hand. */
  chosen: boolean;
  /** The learner chose a language by hand, which wins over detection from then on. */
  choose(code: string): void;
  enableAuto(): void;
  /** The backend recognised the language of something the learner said or typed. */
  heard(code?: string): void;
  /** English in, the learner's language out. Shows English until the translation arrives. */
  t(text: string): string;
  /** Show the original English under translated lesson text, so a learner (or helper) can check it. */
  showEnglish: boolean;
  setShowEnglish(on: boolean): void;
  /** The English original to show under `t(text)`, or '' when it would only repeat what is on screen. */
  english(text: string): string;
}
const Ctx = createContext<Value | null>(null);
const KEY = 'chartsense.language';
/** Set once the learner picks a language from the menu, so detection stops overriding it, across reloads too. */
const CHOSEN = 'chartsense.language-chosen';
/** On unless the learner turns it off: translations can be wrong, and the English lets them check. */
const SHOW_ENGLISH = 'chartsense.show-english';

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [code, setCode] = useState(() => { try { return localStorage.getItem(KEY) ?? SOURCE; } catch { return SOURCE; } });
  const [ready, setReady] = useState<string[]>([SOURCE]);
  const [done, setDone] = useState<Record<string, Record<string, string>>>({});
  const byHand = useRef((() => { try { return localStorage.getItem(CHOSEN) === '1'; } catch { return false; } })());
  const [chosen, setChosen] = useState(() => byHand.current);
  const [showEnglish, setShowEnglishState] = useState(() => { try { return localStorage.getItem(SHOW_ENGLISH) !== 'off'; } catch { return true; } });
  const setShowEnglish = useCallback((on: boolean) => { setShowEnglishState(on); try { localStorage.setItem(SHOW_ENGLISH, on ? 'on' : 'off'); } catch { /* not remembered */ } }, []);
  const waiting = useRef(new Map<string, Set<string>>());
  const asked = useRef(new Set<string>());

  useEffect(() => { api.replyLanguages().then(setReady, () => {}); }, []);
  const change = useCallback((next: string) => { if (!languages.some(l => l.code === next)) return; setCode(next); try { localStorage.setItem(KEY, next); } catch { /* not remembered */ } }, []);

  /** Any component can ask during render, so gather one tick's worth and send it as a single request. */
  const request = useCallback((text: string, to: string) => {
    asked.current.add(`${to}|${text}`);
    const batch = waiting.current.get(to) ?? new Set<string>();
    batch.add(text);
    waiting.current.set(to, batch);
    if (batch.size > 1) return;
    setTimeout(() => {
      const texts = [...batch];
      waiting.current.delete(to);
      api.translate(texts, to).then(
        (out) => setDone((d) => ({ ...d, [to]: { ...d[to], ...Object.fromEntries(texts.map((x, i) => [x, out[i]])) } })),
        () => texts.forEach((x) => asked.current.delete(`${to}|${x}`)),
      );
    });
  }, []);

  const value = useMemo<Value>(() => ({
    language: languages.find((l) => l.code === code) ?? languages[0],
    ready,
    chosen,
    choose: (c) => { byHand.current = true; setChosen(true); try { localStorage.setItem(CHOSEN, '1'); } catch { /* not remembered */ } change(c); },
    enableAuto: () => { byHand.current = false; setChosen(false); try { localStorage.removeItem(CHOSEN); } catch { /* not remembered */ } },
    heard: (c) => { if (c && !byHand.current && ready.includes(c)) change(c); },
    t: (text) => {
      if (code === SOURCE || !text) return text;
      const hit = done[code]?.[text];
      if (hit === undefined && !asked.current.has(`${code}|${text}`)) request(text, code);
      return hit ?? text;
    },
    showEnglish,
    setShowEnglish,
    english: (text) => {
      if (!showEnglish || code === SOURCE || !text) return '';
      const hit = done[code]?.[text];
      return hit !== undefined && hit !== text ? text : '';
    },
  }), [code, ready, done, change, request, chosen, showEnglish, setShowEnglish]);
  useEffect(() => { document.documentElement.lang = code; }, [code]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useLanguage = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error('LanguageProvider is missing');
  return v;
};

/** Only for overriding: the language is normally picked up from what the learner says. */
export function LanguageMenu() {
  const { language, ready, chosen, choose, enableAuto, t, showEnglish, setShowEnglish } = useLanguage();
  return (
    <Menu label={t('Choose a learning language')} tall
      button={<><svg className="globe" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.5" /><path d="M2.5 10h15M10 2.5c5 5 5 10 0 15M10 2.5c-5 5-5 10 0 15" /></svg><span>{language.own}</span></>}
      items={[{ id: 'auto', label: t('Detect automatically'), checked: !chosen, onPick: enableAuto },
        ...(language.code === SOURCE ? [] : [{ id: 'show-english', label: t('Show English below'), short: 'English below', toggle: true, checked: showEnglish, group: t('Captions'), onPick: () => setShowEnglish(!showEnglish) }]), ...[...languages].sort((a, b) => Number(ready.includes(b.code)) - Number(ready.includes(a.code))).map((l) => ({
        id: l.code, label: l.own, short: l.own === l.name ? undefined : l.name, checked: chosen && l.code === language.code,
        group: ready.includes(l.code) ? t('Available') : t('Translation requires a connection'), onPick: () => choose(l.code),
      }))]} />
  );
}
