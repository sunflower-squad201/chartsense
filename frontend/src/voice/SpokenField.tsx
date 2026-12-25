import { useLanguage } from '../language/LanguageContext';
import { useDictation } from './useVoice';

interface Props {
  id: string; label: string; value: string; placeholder?: string; rows?: number;
  onChange(v: string): void; onSubmit?(): void;
}

/** One field for typing and speaking. Speech lands as editable text, never sent automatically. */
export function SpokenField({ id, label, value, placeholder, rows = 2, onChange, onSubmit }: Props) {
  const { t, language } = useLanguage();
  // The browser needs to be told the language. Sarvam will detect it instead.
  const { listening, busy, problem, toggle } = useDictation(value, onChange, language.code);
  return (
    <div className={`field${listening ? ' listening' : ''}`}>
      <label htmlFor={id}>{t(label)}</label>
      <div className="field-box">
        <textarea
          id={id} rows={rows} value={value} dir="auto" placeholder={t(busy ? 'Writing down what you said…' : listening ? 'Listening… press Stop when done' : placeholder ?? '')}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && onSubmit) { e.preventDefault(); onSubmit(); } }}
        />
        <button type="button" className="mic" aria-pressed={listening} aria-label={listening ? 'Stop listening' : 'Speak instead of typing'} onClick={toggle}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="7.2" y="2" width="5.6" height="9.6" rx="2.8" /><path d="M4 9.5a6 6 0 0 0 12 0M10 15.5V18" /></svg>
          <span>{t(listening ? 'Stop' : 'Speak')}</span>
        </button>
      </div>
      {problem && <p className="field-problem" role="status">{problem}</p>}
    </div>
  );
}
