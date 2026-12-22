'use client';

import { useEffect, useState } from 'react';
import RejectCriteria from '@/components/RejectCriteria';
import TeamCard from '@/components/TeamCard';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { ArrowLeft, Phone, Calculator, CheckCircle2, ClipboardCheck, ExternalLink } from 'lucide-react';

type Props = {
  open: boolean;
  onClose: () => void;
  onApply: () => void;
};

const timeline = [
  {
    icon: Phone,
    duration: '15 минут',
    title: 'Скрининг',
    desc: 'Короткий созвон: понимаем, что за проект и на какой стадии команда.',
  },
  {
    icon: ClipboardCheck,
    duration: '45 минут',
    title: 'Созвон с трекером',
    desc: 'Глубокий разбор продукта, рынка и команды с одним из наших трекеров.',
  },
  {
    icon: Calculator,
    duration: '~1 неделя',
    title: 'Проверка юнит-экономики',
    desc: 'Анализируем бизнес-модель, рынок и экономику проекта.',
  },
  {
    icon: CheckCircle2,
    duration: 'Финал',
    title: 'Решение',
    desc: 'Принимаем решение и, если всё сходится — знакомим с ангелами.',
  },
];

const team = [
  {
    name: 'Алексей Морозов',
    role: 'Managing Partner',
    bio: '10 лет в deep tech. Запустил 3 ИИ-продукта с выручкой $1M+.',
    photo: '/team/alexey.jpg',
  },
  {
    name: 'Дарья Власова',
    role: 'Lead Tracker',
    bio: 'Ex-product lead. Провела 20+ стартапов через pre-seed.',
    photo: '/team/daria.jpg',
  },
  {
    name: 'Игорь Лебедев',
    role: 'Venture Partner',
    bio: 'Ангел-инвестор. Портфель из 15 ИИ-проектов на seed-стадии.',
    photo: '/team/igor.jpg',
  },
];

export default function DetailOverlay({ open, onClose, onApply }: Props) {
  const [bounce, setBounce] = useState(false);

  useEffect(() => {
    if (open) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => { document.body.style.overflow = ''; };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50">
      <div
        className="animate-overlay-in absolute inset-0 bg-surface-100"
        onClick={onClose}
      />
      <div className="ball ball-blue absolute -right-10 top-24 hidden h-[220px] w-[220px] sm:block" aria-hidden="true" />

      <Header onApply={onApply} onNavigate={onClose} alwaysSolid contained />

      <button
        onClick={onClose}
        className="back-btn group absolute left-6 top-[76px] z-20 origin-top-left scale-[0.85] inline-flex items-center gap-3 rounded-full bg-white/70 py-1.5 pl-1.5 pr-5 text-sm font-semibold text-brand-600 shadow-[0_8px_24px_rgba(18,30,64,0.08)] backdrop-blur transition-colors hover:text-brand-700"
      >
        <span className="back-circle">
          <ArrowLeft className="h-6 w-6 text-brand-500 drop-shadow-[0_4px_6px_rgba(81,68,245,0.35)]" strokeWidth={2} />
        </span>
        Назад
      </button>

      <div className="absolute inset-x-0 bottom-0 top-[60px] z-10 overflow-y-auto">
      <div className="relative flex min-h-full animate-fade-in flex-col">

        <div className="shell-narrow px-6 pb-24 pt-24 lg:px-8">
          <p className="section-eyebrow !text-brand-500">TOPGEAR / процесс</p>
          <h2 className="section-title !mb-4">Как устроен наш отбор</h2>
          <p className="mx-auto max-w-2xl text-center text-lg leading-7 text-muted-600">
            Четыре шага от первого созвона до решения. Прозрачно на каждом этапе.
          </p>

          {/* Timeline */}
          <div className="mt-12">
            <div className="space-y-5">
              {timeline.map((step, i) => (
                <div key={step.title} className="process-step relative flex items-start gap-5">
                  {i < timeline.length - 1 && (
                    <div className="absolute left-[27px] top-16 h-[calc(100%-36px)] w-0 border-l-2 border-dashed border-brand-500/30" />
                  )}
                  <div className="process-icon">
                    <step.icon className="h-6 w-6 text-brand-500 drop-shadow-[0_4px_6px_rgba(81,68,245,0.35)]" strokeWidth={1.75} />
                    <span
                      className="absolute -right-1 -top-0.5 h-3.5 w-3.5 rounded-full bg-gradient-to-br from-accent-400 to-accent-500 shadow-md shadow-accent-500/40 ring-2 ring-white"
                      aria-hidden="true"
                    />
                  </div>
                  <div className="process-card">
                    <div className="relative flex flex-wrap items-center gap-3">
                      <span className="text-xs font-semibold uppercase tracking-wider text-brand-500">
                        Шаг {i + 1}
                      </span>
                      <span className="rounded-full bg-white/90 px-2.5 py-0.5 text-xs font-medium text-brand-600 shadow-sm">
                        {step.duration}
                      </span>
                    </div>
                    <h3 className="relative mt-2 text-lg font-semibold text-slate-950">{step.title}</h3>
                    <p className="relative mt-1 text-sm leading-6 text-slate-600">{step.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Reject criteria */}
          <RejectCriteria />

          {/* Team */}
          <div className="mt-12">
            <h3 className="text-center text-3xl font-medium text-black">Команда</h3>
            <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:mx-auto xl:max-w-[1000px] 2xl:max-w-[1120px]">
              {team.map((member) => (
                <TeamCard key={member.name} {...member} />
              ))}
            </div>
          </div>

          {/* CTA */}
          <div className="relative mt-12 flex flex-col items-center overflow-hidden rounded-3xl bg-[linear-gradient(135deg,#ffffff_0%,#f1efff_55%,#e3e0ff_100%)] p-8 text-center shadow-[inset_0_-8px_20px_rgba(81,68,245,0.08),0_14px_35px_rgba(18,30,64,0.06)]">
            <div className="ball-yellow-a absolute left-[6%] top-[40%] hidden h-[56px] w-[56px] sm:block">
              <div
                className={`ball ball-yellow ball-clickable h-full w-full ${bounce ? 'ball-bounce' : ''}`}
                onClick={() => setBounce(true)}
                onAnimationEnd={() => setBounce(false)}
                aria-hidden="true"
              />
            </div>
            <p className="relative z-10 text-lg font-semibold text-slate-950">Готовы начать?</p>
            <p className="relative z-10 mt-1 text-sm text-slate-600">Заполните заявку — мы свяжемся в течение 48 часов.</p>
            <button
              onClick={onApply}
              className="group btn-pill relative z-10 mt-6"
            >
              Получить разбор проекта
              <ExternalLink className="h-5 w-5" />
            </button>
          </div>
        </div>
        <Footer id="detail-contact" />
      </div>
      </div>
    </div>
  );
}
