/** Original line drawings. Ink outline, flat colour, colours from the gallery look. All decorative. */
const Up = ({ x, top, h, hi, lo, w = 26 }: { x: number; top: number; h: number; hi: number; lo: number; w?: number }) => <><path d={`M${x} ${hi}V${top}M${x} ${top + h}V${lo}`} /><rect x={x - w / 2} y={top} width={w} height={h} rx="2" className="p" /></>;
const Down = ({ x, top, h, hi, lo, w = 26 }: { x: number; top: number; h: number; hi: number; lo: number; w?: number }) => <><path d={`M${x} ${hi}V${lo}`} /><rect x={x - w / 2} y={top} width={w} height={h} rx="2" className="k" /></>;

/** One day opens into the two halves it is made of. */
export const LearnPicture = () => (
  <svg viewBox="0 0 320 170" className="ink" aria-hidden="true">
    <path className="thin" d="M30 30h260M30 140h260" strokeDasharray="2 9" />
    <Up x={78} top={54} h={44} hi={30} lo={140} w={34} />
    <path d="M124 85h52M164 73l13 12-13 12" />
    <Down x={214} top={48} h={66} hi={30} lo={140} />
    <Up x={262} top={52} h={62} hi={44} lo={122} />
  </svg>
);

/** A question, an answer, and tea. */
export const AskPicture = () => (
  <svg viewBox="0 0 320 170" className="ink" aria-hidden="true">
    <path className="p" d="M40 26h118a14 14 0 0 1 14 14v36a14 14 0 0 1-14 14H76l-22 18 4-18H40a14 14 0 0 1-14-14V40a14 14 0 0 1 14-14z" />
    <path d="M89 49c1-13 21-13 21 0 0 9-11 8-11 17M99 76v.5" />
    <path className="a" d="M196 60h84a14 14 0 0 1 14 14v26a14 14 0 0 1-14 14h-8l3 16-20-16h-59a14 14 0 0 1-14-14V74a14 14 0 0 1 14-14z" />
    <path className="on-a" d="M204 80h68M204 95h42" />
    <g className="steam"><path d="M112 122c-6-8 6-10 0-19M128 122c-6-8 6-10 0-19" /></g>
    <path className="p" d="M94 128h52l-5 25a7 7 0 0 1-7 6h-28a7 7 0 0 1-7-6z" /><path d="M145 134c16-2 15 16-2 15" />
  </svg>
);

/** A chart with a zone marked under the two places price turned. */
export const PractisePicture = () => (
  <svg viewBox="0 0 320 170" className="ink" aria-hidden="true">
    <rect className="zone" x="26" y="112" width="268" height="28" rx="3" />
    <Down x={52} top={40} h={38} hi={26} lo={92} /><Down x={90} top={76} h={42} hi={62} lo={132} /><Up x={128} top={64} h={50} hi={50} lo={126} />
    <Down x={166} top={66} h={48} hi={54} lo={134} /><Up x={204} top={58} h={52} hi={46} lo={124} /><Up x={242} top={34} h={32} hi={22} lo={78} />
    <g className="pencil"><path className="a" d="m262 118 30-34 14 12-30 34-18 7z" /><path d="m285 92 14 12" /></g>
  </svg>
);

/** The floor of the gallery: a sofa, a table, a jug and a cup. */
export const Room = () => (
  <svg viewBox="0 0 1440 210" className="room ink" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <path className="floor" d="M-400 176h2240v60H-400z" /><path d="M-400 176h2240" />
    <path className="t" d="M452 176c-8-66 6-116 62-118 60-3 366-5 426 0 56 5 66 56 58 118z" />
    <path d="M640 60c-7 26-7 46-3 66M812 60c7 26 7 46 3 66" />
    <path className="t" d="M424 188c-26-2-34-24-31-52 3-27 22-42 46-39 26 3 32 24 32 49l-1 42zM1022 188c26-2 34-24 31-52-3-27-22-42-46-39-26 3-32 24-32 49l1 42z" />
    <path className="t" d="M470 128h506v60H470z" /><path d="M723 128v60" />
    <path className="p" d="m556 72 58 8-7 50-60-6z" /><path d="m565 90 38 5M562 106l37 5" className="thin" />
    <path d="M440 188v12M1006 188v12" />
    <path className="p" d="M1118 138h208a10 10 0 0 1 0 20h-208a10 10 0 0 1 0-20z" /><path d="M1146 158v44M1300 158v44" />
    <path className="b" d="M1166 138c-20-12-20-44 4-52l2-16h26l2 16c24 8 24 40 4 52z" /><path d="M1185 70c0-22-4-32-16-44M1185 58c4-14 12-20 24-24" />
    <path className="b" d="M1168 26c-12-1-16-9-14-18 10 0 16 7 14 18zM1210 34c1-11 9-16 18-14 0 10-7 16-18 14z" />
    <g className="steam"><path d="M1256 102c-6-8 6-10 0-19M1270 102c-6-8 6-10 0-19" /></g>
    <path className="p" d="M1240 108h46l-4 24a7 7 0 0 1-7 6h-24a7 7 0 0 1-7-6z" /><path d="M1285 114c14-2 13 14-2 13" />
    <path d="M250 200v-88M250 200h-34M250 200h34" /><path className="p" d="M212 112 226 56h48l14 56z" />
  </svg>
);
