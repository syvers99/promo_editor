'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Menu, X } from 'lucide-react';
import Logo from './Logo';

type Props = {
  onApply: () => void;
  /** Всегда сплошная шапка (для светлых оверлеев) */
  alwaysSolid?: boolean;
  /** Вызывается при клике по логотипу и ссылкам навигации */
  onNavigate?: () => void;
  /** Позиционировать внутри родителя (absolute), а не по окну (fixed) */
  contained?: boolean;
};

const links = [
  { href: '#about', label: 'О нас' },
  { href: '#audience', label: 'Для кого' },
  { href: '#faq', label: 'Вопросы' },
];

const internalLinks = [{ href: '/promo-editor', label: 'Редактор JSON' }];

export default function Header({ onApply, alwaysSolid = false, onNavigate, contained = false }: Props) {
  const [sticky, setSticky] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setSticky(window.scrollY > 40);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const solid = sticky || menuOpen || alwaysSolid;
  const compact = sticky || alwaysSolid;

  return (
    <header
      className={`${contained ? 'absolute' : 'fixed'} left-0 right-0 top-0 z-40 text-white transition-all duration-500 ${
        solid ? 'bg-brand-800/95 shadow-lg shadow-brand-900/20 backdrop-blur-xl' : 'bg-transparent'
      }`}
    >
      <div
        className={`shell flex items-center justify-between px-5 transition-all duration-500 lg:px-8 ${
          compact ? 'h-[60px]' : 'h-[84px]'
        }`}
      >
        <a href="#top" onClick={onNavigate} aria-label="TOPGEAR — главная">
          <Logo tone="light" />
        </a>

        <nav className="hidden items-center gap-9 md:flex 2xl:gap-12" aria-label="Основная навигация">
          {links.map((l) => (
            <a key={l.href} href={l.href} onClick={onNavigate} className="nav-link">
              {l.label}
            </a>
          ))}
          {internalLinks.map((l) => (
            <Link key={l.href} href={l.href} className="nav-link">
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-3">
          <button
            onClick={onApply}
            className="btn-lilac hidden sm:inline-flex"
          >
            Хочу к ангелам
            <ArrowRight className="h-4 w-4" />
          </button>
          <button
            onClick={() => setMenuOpen((v) => !v)}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-white/40 text-white md:hidden"
            aria-label={menuOpen ? 'Закрыть меню' : 'Открыть меню'}
            aria-expanded={menuOpen}
          >
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {menuOpen && (
        <nav className="border-t border-white/15 px-5 pb-5 pt-3 md:hidden" aria-label="Мобильная навигация">
          {links.map((l) => (
            <a
              key={l.href}
              href={l.href}
              onClick={() => {
                setMenuOpen(false);
                onNavigate?.();
              }}
              className="block py-3 text-lg text-white/90"
            >
              {l.label}
            </a>
          ))}
          {internalLinks.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              onClick={() => setMenuOpen(false)}
              className="block py-3 text-lg text-white/90"
            >
              {l.label}
            </Link>
          ))}
          <button
            onClick={() => {
              setMenuOpen(false);
              onApply();
            }}
            className="btn-lilac mt-3 w-full"
          >
            Хочу к ангелам
            <ArrowRight className="h-4 w-4" />
          </button>
        </nav>
      )}
    </header>
  );
}
