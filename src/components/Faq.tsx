'use client';

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { faqBlocks } from '@/components/faqData';

export default function Faq() {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [openBlocks, setOpenBlocks] = useState<Record<string, boolean>>({
    [faqBlocks[1].title]: true,
  });

  const toggleBlock = (title: string) =>
    setOpenBlocks((prev) => ({ ...prev, [title]: !prev[title] }));

  return (
    <section id="faq" className="scroll-mt-20 bg-surface-100">
      <div className="shell-narrow px-6 pb-24 pt-[58px] lg:px-8">
        <p className="section-eyebrow !text-brand-500">TOPGEAR / FAQ</p>
        <h2 className="section-title !mb-4">Ответы на частые вопросы</h2>

        {faqBlocks.map((block) => {
          const blockOpen = !!openBlocks[block.title];
          return (
            <div key={block.title} className="mt-12">
              <button
                type="button"
                aria-expanded={blockOpen}
                onClick={() => toggleBlock(block.title)}
                className="group mb-5 flex items-center gap-3 text-left"
              >
                <h3 className="text-xl font-semibold text-slate-950 transition-all duration-300 group-hover:translate-x-1 group-hover:text-brand-500">
                  {block.title}
                </h3>
                <ChevronDown
                  className={`h-5 w-5 shrink-0 text-brand-500 transition-transform duration-300 group-hover:translate-y-0.5 ${blockOpen ? 'rotate-180' : ''}`}
                />
              </button>

              {/* Свёрнутый вид: только иконки подраздела в ряд */}
              {!blockOpen && (
                <div className="flex flex-wrap gap-4">
                  {block.items.map((item) => (
                    <button
                      key={item.q}
                      type="button"
                      aria-label={`Развернуть подраздел «${block.title}»`}
                      onClick={() => toggleBlock(block.title)}
                      className="process-icon hover:scale-110"
                    >
                      <item.icon
                        className="h-6 w-6 text-brand-500 drop-shadow-[0_4px_6px_rgba(81,68,245,0.35)]"
                        strokeWidth={1.75}
                      />
                    </button>
                  ))}
                </div>
              )}

              {/* Развёрнутый вид: список вопросов */}
              {blockOpen && (
                <div className="animate-fade-in space-y-4">
                  {block.items.map((item) => {
                    const isOpen = openKey === item.q;
                    return (
                      <div key={item.q} className="process-step relative flex items-start gap-5">
                        <div className="process-icon">
                          <item.icon
                            className="h-6 w-6 text-brand-500 drop-shadow-[0_4px_6px_rgba(81,68,245,0.35)]"
                            strokeWidth={1.75}
                          />
                        </div>
                        <div className="process-card !p-0">
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            onClick={() => setOpenKey(isOpen ? null : item.q)}
                            className="relative flex min-h-14 w-full items-center justify-between gap-4 p-5 text-left lg:px-6"
                          >
                            <span className="text-lg font-semibold text-slate-950">{item.q}</span>
                            <ChevronDown
                              className={`h-5 w-5 shrink-0 text-brand-500 transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`}
                            />
                          </button>
                          <div
                            className={`relative grid transition-all duration-300 ease-in-out ${isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}
                          >
                            <div className="overflow-hidden">
                              <p className="px-5 pb-5 text-sm leading-6 text-slate-600 lg:px-6">{item.a}</p>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
