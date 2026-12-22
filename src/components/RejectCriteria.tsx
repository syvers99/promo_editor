import { Bot, GraduationCap, Trash2 } from 'lucide-react';

const criteria = [
  { icon: GraduationCap, text: 'Академические пет-проекты без коммерческого применения' },
  { icon: Bot, text: 'ИИ ради ИИ без бизнес-модели' },
];

export default function RejectCriteria() {
  return (
    <div className="mt-12 flex items-center gap-5">
    <div className="process-icon">
      <Trash2 className="h-6 w-6 text-brand-500 drop-shadow-[0_4px_6px_rgba(81,68,245,0.35)]" strokeWidth={1.75} />
      <span
        className="absolute -right-1 -top-0.5 h-3.5 w-3.5 rounded-full bg-gradient-to-br from-accent-400 to-accent-500 shadow-md shadow-accent-500/40 ring-2 ring-white"
        aria-hidden="true"
      />
    </div>
    <section
      aria-labelledby="reject-title"
      className="grid min-w-0 flex-1 overflow-hidden rounded-[32px] bg-white shadow-[0_24px_60px_rgba(18,30,64,0.10)] md:grid-cols-[5fr_7fr]"
    >
      {/* Левая панель */}
      <div className="reject-panel relative flex flex-col justify-center overflow-hidden p-8 text-white lg:p-10">
        <span className="reject-ring reject-ring-a -right-24 -top-24 h-64 w-64" aria-hidden="true" />
        <span className="reject-ring reject-ring-blue -bottom-28 -left-16 h-56 w-56" aria-hidden="true" />
        <span className="reject-ring reject-ring-small right-10 bottom-16 h-16 w-16" aria-hidden="true" />

        <span className="reject-glow" aria-hidden="true" />

        <h3
          id="reject-title"
          className="reject-title relative text-3xl font-medium leading-tight !text-accent-500"
        >
          Критерии отказа
        </h3>
        <p className="relative mt-3 max-w-xs text-base leading-7 text-white/80">
          Мы честны — это экономит время обеих сторон.
        </p>
      </div>

      {/* Правая часть: критерии */}
      <ul className="relative flex flex-col justify-center divide-y divide-dashed divide-brand-500/20 p-6 lg:px-10 lg:py-8">
        {criteria.map(({ icon: Icon, text }) => (
          <li key={text} className="reject-row group flex items-center gap-5 py-5 first:pt-0 last:pb-0">
            <span className="reject-icon">
              <Icon className="h-7 w-7 text-brand-500" strokeWidth={1.75} />
              <span className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-accent-500 shadow-md shadow-accent-500/40 ring-2 ring-white">
                <svg viewBox="0 0 14 14" className="h-3.5 w-3.5" aria-hidden="true">
                  <path d="M3 2.5l8 9" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" fill="none" />
                </svg>
              </span>
            </span>
            <span className="text-lg font-medium leading-snug text-slate-900">{text}</span>
          </li>
        ))}
      </ul>
    </section>
    </div>
  );
}
