'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

type Partner = {
  name: string;
  font: string;
  className: string;
  render?: () => React.ReactNode;
};

const googleLetters = [
  { ch: 'G', color: '#4285f4' },
  { ch: 'o', color: '#ea4335' },
  { ch: 'o', color: '#fbbc05' },
  { ch: 'g', color: '#4285f4' },
  { ch: 'l', color: '#34a853' },
  { ch: 'e', color: '#ea4335' },
];

const partners: Partner[] = [
  {
    name: 'ANTHROPIC',
    font: 'var(--font-playfair)',
    className: 'text-[22px] font-bold uppercase tracking-[0.22em] text-[#d97757]',
  },
  {
    name: 'Figma',
    font: 'var(--font-poppins)',
    className: 'text-[34px] font-semibold tracking-[-0.04em] text-slate-900',
    render: () => (
      <span className="inline-flex items-center gap-2.5">
        <span className="grid grid-cols-2 grid-rows-3 gap-0.5" aria-hidden="true">
          <i className="h-2.5 w-2.5 rounded-l-full rounded-tr-none bg-[#f24e1e]" />
          <i className="h-2.5 w-2.5 rounded-r-full bg-[#ff7262]" />
          <i className="h-2.5 w-2.5 rounded-l-full bg-[#a259ff]" />
          <i className="h-2.5 w-2.5 rounded-full bg-[#1abcfe]" />
          <i className="h-2.5 w-2.5 rounded-l-full rounded-br-full bg-[#0acf83]" />
        </span>
        Figma
      </span>
    ),
  },
  {
    name: '▲ Vercel',
    font: 'var(--font-grotesk)',
    className: 'text-[28px] font-bold tracking-[-0.05em] text-black',
  },
  {
    name: '▦ Mistral AI',
    font: 'var(--font-mono)',
    className: 'text-[22px] font-bold tracking-[-0.04em] text-[#fa520f]',
  },
  {
    name: 'OpenAI',
    font: 'var(--font-sora)',
    className: 'text-[30px] font-semibold tracking-[-0.05em] text-[#10a37f]',
  },
  {
    name: 'amazon',
    font: 'var(--font-nunito)',
    className: 'relative pb-3 text-[34px] font-extrabold lowercase tracking-[-0.04em] text-[#232f3e]',
    render: () => (
      <span className="relative inline-block">
        amazon
        <span
          className="absolute -bottom-2 left-2 right-2 h-[5px] rounded-b-full border-b-[4px] border-[#ff9900]"
          aria-hidden="true"
        />
      </span>
    ),
  },
  {
    name: 'Google',
    font: 'var(--font-outfit)',
    className: 'text-[36px] font-medium tracking-[-0.03em]',
    render: () => (
      <span aria-label="Google">
        {googleLetters.map((l, i) => (
          <span key={i} style={{ color: l.color }} aria-hidden="true">
            {l.ch}
          </span>
        ))}
      </span>
    ),
  },
];

const AUTOPLAY_MS = 3200;

export default function PartnersCarousel() {
  const trackRef = useRef<HTMLUListElement>(null);
  const [paused, setPaused] = useState(false);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(true);

  const updateEdges = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    setCanPrev(el.scrollLeft > 4);
    setCanNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  const step = useCallback((dir: 1 | -1) => {
    const el = trackRef.current;
    if (!el) return;
    const card = el.querySelector('li');
    const w = card ? card.getBoundingClientRect().width : el.clientWidth / 2;
    const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4;
    if (dir === 1 && atEnd) {
      el.scrollTo({ left: 0, behavior: 'smooth' });
    } else if (dir === -1 && el.scrollLeft <= 4) {
      el.scrollTo({ left: el.scrollWidth, behavior: 'smooth' });
    } else {
      el.scrollBy({ left: dir * w, behavior: 'smooth' });
    }
  }, []);

  useEffect(() => {
    updateEdges();
    window.addEventListener('resize', updateEdges);
    return () => window.removeEventListener('resize', updateEdges);
  }, [updateEdges]);

  useEffect(() => {
    if (paused) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = setInterval(() => step(1), AUTOPLAY_MS);
    return () => clearInterval(id);
  }, [paused, step]);

  return (
    <div
      className="relative bg-white"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      role="region"
      aria-roledescription="carousel"
      aria-label="Партнёры"
    >
      <div className="shell flex items-center gap-3 px-3 py-10 sm:gap-5 sm:px-5 lg:px-8 lg:py-14">
        <button
          type="button"
          onClick={() => step(-1)}
          aria-label="Назад"
          className="carousel-arrow"
          data-dim={!canPrev}
        >
          <ChevronLeft className="h-5 w-5" strokeWidth={2.5} />
        </button>

        <ul
          ref={trackRef}
          onScroll={updateEdges}
          className="partners-track flex flex-1 snap-x snap-mandatory overflow-x-auto scroll-smooth"
        >
          {partners.map((p) => (
            <li
              key={p.name}
              className="basis-1/2 shrink-0 snap-start px-2 sm:basis-1/3 lg:basis-1/5 2xl:basis-1/6"
              aria-label={p.name}
            >
              <div className="partner-card" style={{ fontFamily: p.font }}>
                <span className={`partner-name ${p.className}`}>{p.render ? p.render() : p.name}</span>
              </div>
            </li>
          ))}
        </ul>

        <button
          type="button"
          onClick={() => step(1)}
          aria-label="Вперёд"
          className="carousel-arrow"
          data-dim={!canNext}
        >
          <ChevronRight className="h-5 w-5" strokeWidth={2.5} />
        </button>
      </div>

      <div className="shell h-px bg-gradient-to-r from-transparent via-brand-200 to-transparent" />
    </div>
  );
}
