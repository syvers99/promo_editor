import { useId } from 'react';

type Tone = 'light' | 'dark';
type Size = 'sm' | 'md';

// Значок — монограмма VV в том же стиле, что и название: тонкий контур и переливающийся градиент внутри.
// light — для тёмного фона (шапка, подвал), dark — для светлого.
const markPx: Record<Size, number> = { sm: 30, md: 40 };

export function LogoMark({ size = 'md' }: { tone?: Tone; size?: Size }) {
  const rawId = useId();
  const gid = `logo-grad-${rawId.replace(/[^a-zA-Z0-9]/g, '')}`;
  const v1 = 'M8 26 L30 82 L52 26';
  const v2 = 'M44 26 L66 82 L88 26';

  return (
    <svg
      className="logo-mark"
      width={markPx[size]}
      height={Math.round(markPx[size] * 0.9)}
      viewBox="0 0 96 100"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={gid} x1="0" y1="20" x2="96" y2="88" gradientUnits="userSpaceOnUse" spreadMethod="reflect">
          <stop offset="0" stopColor="#f08cc4" />
          <stop offset="0.35" stopColor="#c97bc0" />
          <stop offset="0.7" stopColor="#8f78c8" />
          <stop offset="1" stopColor="#5b8be0" />
          <animateTransform
            attributeName="gradientTransform"
            type="translate"
            values="0 0; 40 14; 0 0"
            dur="6s"
            repeatCount="indefinite"
          />
        </linearGradient>
      </defs>
      <g fill="none" strokeLinecap="square" strokeLinejoin="miter" strokeMiterlimit="4">
        {[v1, v2].map((d) => (
          <g key={d}>
            <path d={d} strokeWidth="19" style={{ stroke: 'var(--logo-line)' }} />
            <path d={d} strokeWidth="12" stroke={`url(#${gid})`} />
          </g>
        ))}
      </g>
    </svg>
  );
}
// Тонкие геометрические буквы (высота 28). Каждая рисуется дважды: широким штрихом-контуром
// и поверх узким градиентным, поэтому внутри буквы многоцветная заливка с тонкой обводкой.
const glyphs: Record<string, { d: string; adv: number }> = {
  V: { d: 'M3 3 L10 25 L17 3', adv: 23 },
  I: { d: 'M3 3 V25', adv: 11 },
  B: { d: 'M3 3 H10 A5.5 5.5 0 0 1 10 14 H3 M10 14 A5.5 5.5 0 0 1 10 25 H3 M3 3 V25', adv: 22 },
  E: { d: 'M15 3 H3 V25 H15 M3 14 H13', adv: 21 },
  N: { d: 'M3 25 V3 L16 25 V3', adv: 24 },
  T: { d: 'M1 3 H17 M9 3 V25', adv: 22 },
  U: { d: 'M3 3 V19 A6.5 6.5 0 0 0 16 19 V3', adv: 24 },
  R: { d: 'M3 25 V3 H10 A5.5 5.5 0 0 1 10 14 H3 M9 14 L16 25', adv: 22 },
  O: { d: 'M3 14 A6.5 11 0 1 1 16 14 A6.5 11 0 1 1 3 14', adv: 24 },
  P: { d: 'M3 25 V3 H10 A5.5 5.5 0 0 1 10 14 H3', adv: 22 },
  G: { d: 'M14.5 6 A6.5 11 0 1 0 16 18 V13.5 H10.5', adv: 24 },
  A: { d: 'M3 25 L9.5 3 L16 25 M5.3 18 H13.7', adv: 24 },
};

const WORD_GAP = 12;
const OUTER = 4.4;
const INNER = 2.2;

function layout(words: string[]) {
  let x = 0;
  const items: { ch: string; x: number }[] = [];
  words.forEach((w) => {
    [...w].forEach((ch) => {
      items.push({ ch, x });
      x += glyphs[ch].adv;
    });
    x += WORD_GAP;
  });
  return { items, width: x - WORD_GAP };
}

const { items: letters, width: wordWidth } = layout(['TOPGEAR']);

function Wordmark({ size }: { size: Size }) {
  const rawId = useId();
  const gid = `logo-word-${rawId.replace(/[^a-zA-Z0-9]/g, '')}`;
  const h = size === 'md' ? 23.8 : 17.9;
  const w = Math.round((wordWidth * h) / 28);

  return (
    <svg
      className="logo-wordmark"
      width={w}
      height={h}
      viewBox={`0 0 ${wordWidth} 28`}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#f08cc4" />
          <stop offset="0.4" stopColor="#c97bc0" />
          <stop offset="0.75" stopColor="#8f78c8" />
          <stop offset="1" stopColor="#5b8be0" />
        </linearGradient>
      </defs>
      <g fill="none" strokeLinecap="square" strokeLinejoin="miter" strokeMiterlimit="4">
        {letters.map(({ ch, x }, i) => (
          <g key={i} transform={`translate(${x} 0)`}>
            <path d={glyphs[ch].d} strokeWidth={OUTER} style={{ stroke: 'var(--logo-line)' }} />
            <path d={glyphs[ch].d} strokeWidth={INNER} stroke={`url(#${gid})`} />
          </g>
        ))}
      </g>
    </svg>
  );
}
export default function Logo({
  tone = 'light',
  size = 'md',
  showWord = true,
  className = '',
}: {
  tone?: Tone;
  size?: Size;
  showWord?: boolean;
  className?: string;
}) {
  return (
    <span className={`logo logo-${tone} logo-${size} ${className}`}>
      <LogoMark tone={tone} size={size} />
      {showWord && <Wordmark size={size} />}
    </span>
  );
}