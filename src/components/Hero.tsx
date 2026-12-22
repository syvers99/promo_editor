'use client';

import { Code2, FlaskConical, Building2, ArrowRight } from 'lucide-react';

import PartnersCarousel from '@/components/PartnersCarousel';
import ValueTimeline from '@/components/ValueTimeline';

type Props = {
  onApply: () => void;
  onLearnMore: () => void;
};

const audienceCards = [
  {
    icon: Code2,
    title: 'Pre-seed ИИ-стартап без трекшена',
    desc: 'Есть модель, но нет понимания, как её продать',
    tile: 'tile-violet',
  },
  {
    icon: FlaskConical,
    title: 'Команда из 2–3 технофаундеров',
    desc: 'Пишем код, но не умеем питчить',
    tile: 'tile-blue',
  },
  {
    icon: Building2,
    title: 'Проект с ранними пилотами',
    desc: 'Есть интерес от корпораций, но нет юрлица и оценки',
    tile: 'tile-sky',
  },
];

export default function Hero({ onApply, onLearnMore }: Props) {
  return (
    <section id="top" className="relative overflow-hidden bg-white">
      {/* Hero */}
      <div className="hero-bg relative overflow-hidden">
        {/* капли не должны обрезаться краем hero: `drop-float` уносит их на −10…+14px по X и на 0…26px по Y,
            а острый носик выступает за нижнюю грань бокса ещё на ~0,2 его размера — запас по краям с учётом этого */}
        <div className="drop h-[220px] w-[220px] right-[6%] top-[120px] hidden sm:block" aria-hidden="true" />
        <div
          className="drop drop-accent h-[90px] w-[90px] left-[12px] top-[200px]"
          style={{ animationDelay: '-5s' }}
          aria-hidden="true"
        />
        <div
          className="drop h-[140px] w-[140px] right-[26%] top-[360px] hidden sm:block"
          style={{ animationDelay: '-3s' }}
          aria-hidden="true"
        />
        <div
          className="drop h-[60px] w-[60px] left-[44%] bottom-[60px]"
          style={{ animationDelay: '-7s' }}
          aria-hidden="true"
        />

        <div className="shell relative z-10 flex min-h-[min(100vh,820px)] flex-col justify-center px-5 pb-20 pt-32 lg:px-8">
          <div className="hero-copy">
            <p className="animate-fade-in text-sm font-medium text-white/75 sm:text-[15px]">
              От идеи до первого чека: <span className="text-accent-500">быстрее и точнее</span>
            </p>

            <h1 className="animate-fade-in-up delay-100 mt-6 max-w-[980px] text-[clamp(2.4rem,6.2vw,5.5rem)] font-medium uppercase leading-[1.02] tracking-[-0.03em] text-white 2xl:text-[6rem]">
              Упаковываем <span className="text-accent-500">ИИ-стартапы</span> для встречи с ангелами.
            </h1>

            <p className="animate-fade-in-up delay-200 mt-8 max-w-[630px] text-lg leading-[1.5] text-white/80 sm:text-xl">
              Структурируем продукт, усиливаем историю и помогаем командам выйти на первый инвестиционный раунд без лишнего шума.
            </p>

            <div className="animate-fade-in-up delay-300 mt-10 flex flex-col gap-4 sm:flex-row sm:items-center">
              <button onClick={onApply} className="btn-pill group">
                Получить разбор проекта
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </button>
              <button onClick={onLearnMore} className="btn-pill-ghost">
                Как мы работаем
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Партнёры */}
      <PartnersCarousel />

      {/* О нас */}
      <div id="about" className="scroll-mt-20 bg-white">
        <div className="shell px-5 py-20 lg:px-8 lg:py-24">
          <p className="section-eyebrow !text-brand-500">Для ИИ-основателей на pre-seed</p>
          <h2 className="section-title !mb-5">Не даём деньги. Даём путь к ним.</h2>
          <p className="mx-auto max-w-[640px] text-lg leading-8 text-muted-600 md:max-w-[760px]">
            Превращаем ИИ-продукт в историю, за которую ангелы готовы платить: с питчем, цифрами и списком инвесторов, которым это интересно.
          </p>
          <ValueTimeline />
          <div className="mt-4 flex flex-col items-center gap-4 md:mt-2">
            <button onClick={onApply} className="btn-pill group">
              Получить разбор проекта <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </button>
            <button
              onClick={onLearnMore}
              className="text-base font-medium text-brand-500 underline-offset-4 transition-colors hover:text-brand-600 hover:underline"
            >
              Как мы работаем
            </button>
          </div>
        </div>
      </div>

      {/* Кому мы полезны */}
      <div id="audience" className="scroll-mt-20 bg-surface-100">
        <div className="shell px-5 py-20 lg:px-8 lg:py-24">
          <h2 className="section-title">Кому мы полезны</h2>
          <div className="grid gap-6 md:grid-cols-3 2xl:mx-auto 2xl:max-w-[1240px] 2xl:gap-8">
            {audienceCards.map((card) => (
              <div key={card.title} className={`tile ${card.tile} rounded-2xl`}>
                <card.icon className="mb-5 h-14 w-14 opacity-70" strokeWidth={1.25} />
                <h3 className="text-xl font-medium leading-snug !text-white">{card.title}</h3>
                <p className="mt-3 text-base leading-6 text-white/85">{card.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
