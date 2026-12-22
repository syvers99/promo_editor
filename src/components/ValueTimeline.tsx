import { FileText, Presentation, Users, Wallet } from 'lucide-react';

const steps = [
  { icon: FileText, title: 'Собираем историю', desc: 'Питч-дек, оценка, юрструктура', up: false },
  { icon: Presentation, title: 'Репетируем с ангелами', desc: 'Пробные питчи и разбор вопросов', up: true },
  { icon: Users, title: 'Знакомим с инвесторами', desc: 'Тёплые интро к 50+ ангелам', up: false },
  { icon: Wallet, title: 'Доводим до чека', desc: 'Условия, документы, подпись', up: true },
];

export default function ValueTimeline() {
  return (
    <ol className="relative mx-auto mt-14 flex max-w-[900px] flex-col gap-8 md:block md:mt-16">
      {/* Пунктирная линия между кругами (только на десктопе) */}
      <span
        className="pointer-events-none absolute left-[12.5%] right-[12.5%] top-[250px] hidden border-t-2 border-dashed border-brand-200 md:block"
        aria-hidden="true"
      />

      <div className="contents md:grid md:grid-cols-4">
        {steps.map((step, i) => (
          <li
            key={step.title}
            className="relative flex items-center gap-5 text-left md:block md:h-[500px] md:gap-0 md:text-center"
          >
            {/* Вертикальная черта к тексту */}
            <span
              className={`pointer-events-none absolute left-1/2 hidden h-10 w-px bg-brand-200 md:block ${
                step.up ? 'top-[150px]' : 'top-[310px]'
              }`}
              aria-hidden="true"
            />

            <div className="step-circle shrink-0 md:absolute md:left-1/2 md:top-[190px] md:-translate-x-1/2">
              <step.icon className="h-11 w-11 text-brand-500 drop-shadow-[0_8px_10px_rgba(81,68,245,0.35)]" strokeWidth={1.75} />
              <span
                className="absolute -right-2 -top-1 h-7 w-7 rounded-full bg-gradient-to-br from-accent-400 to-accent-500 shadow-lg shadow-accent-500/40 ring-4 ring-white"
                aria-hidden="true"
              />
            </div>

            <div
              className={`md:absolute md:inset-x-0 md:px-2 ${
                step.up ? 'md:top-0 md:flex md:h-[150px] md:flex-col md:justify-end' : 'md:top-[350px]'
              }`}
            >
              <div className="bg-gradient-to-r from-brand-500 to-sky-400 bg-clip-text text-3xl font-bold text-transparent">
                {String(i + 1).padStart(2, '0')}
              </div>
              <p className="mt-1 text-lg font-medium leading-snug text-slate-800 md:text-xl">{step.title}</p>
              <p className="mt-1 text-sm leading-5 text-muted-600">{step.desc}</p>
            </div>
          </li>
        ))}
      </div>
    </ol>
  );
}
