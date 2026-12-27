import type { Drawing } from '../chart/CandleChart';

export interface MarketTurn { role: 'learner' | 'sense'; text: string }
export interface MarketNotes {
  /** Incremented at every context boundary. Async replies and edits belong to one scope. */
  scope: number;
  saved: Drawing[];
  /** null means exploration; [] means a new replay, without the saved market annotations. */
  practice: Drawing[] | null;
  question: string;
  turns: MarketTurn[];
  asking: boolean;
}

type Scoped = { scope: number };
type MarketNotesAction =
  | { type: 'market'; saved: Drawing[] }
  | { type: 'practice' }
  | { type: 'finish' }
  | { type: 'timeframe' }
  | ({ type: 'drawings'; update: Drawing[] | ((items: Drawing[]) => Drawing[]) } & Scoped)
  | ({ type: 'question'; text: string } & Scoped)
  | ({ type: 'ask'; text: string } & Scoped)
  | ({ type: 'reply'; text: string } & Scoped);

export function initialMarketNotes(saved: Drawing[]): MarketNotes {
  return { scope: 0, saved, practice: null, question: '', turns: [], asking: false };
}

export const activeDrawings = (state: MarketNotes) => state.practice ?? state.saved;

function boundary(state: MarketNotes, changes: Partial<Pick<MarketNotes, 'saved' | 'practice'>> = {}): MarketNotes {
  return { ...state, ...changes, scope: state.scope + 1, question: '', turns: [], asking: false };
}

export function marketNotesReducer(state: MarketNotes, action: MarketNotesAction): MarketNotes {
  switch (action.type) {
    case 'market': return boundary(state, { saved: action.saved, practice: null });
    case 'practice': return boundary(state, { practice: [] });
    case 'finish': return boundary(state, { practice: null });
    case 'timeframe': return boundary(state);
    default: break;
  }
  // Ignore work initiated in an old context, including pending Sarita answers and speech dictation.
  if (action.scope !== state.scope) return state;
  switch (action.type) {
    case 'drawings': {
      const drawings = typeof action.update === 'function' ? action.update(activeDrawings(state)) : action.update;
      return state.practice === null ? { ...state, saved: drawings } : { ...state, practice: drawings };
    }
    case 'question': return { ...state, question: action.text };
    case 'ask':
      if (state.asking) return state;
      return { ...state, question: '', asking: true, turns: [...state.turns, { role: 'learner', text: action.text }, { role: 'sense', text: '' }] };
    case 'reply':
      if (!state.asking) return state;
      return { ...state, asking: false, turns: [...state.turns.slice(0, -1), { role: 'sense', text: action.text }] };
  }
}
