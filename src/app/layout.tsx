import type { Metadata } from 'next';
import localFont from 'next/font/local';
// основной шрифт самохостится через CSS @fontsource: unicode-range корректно делит latin/cyrillic
// (в next/font/local два файла одного веса без unicode-range — второй затеняет первый)
import '@fontsource/rubik/400.css';
import '@fontsource/rubik/500.css';
import '@fontsource/rubik/700.css';
import './globals.css';
import { THEME_INIT_SCRIPT } from '@/lib/theme';

// Шрифты самохостятся из @fontsource (npm): сборка не зависит от доступа к fonts.googleapis.com
// (в корпоративной сети Google Fonts блокируется — SELF_SIGNED_CERT_IN_CHAIN).
// Названия компаний в карусели (только латиница, по одному весу)
const playfair = localFont({
  src: '../../node_modules/@fontsource/playfair-display/files/playfair-display-latin-700-normal.woff2',
  weight: '700',
  variable: '--font-playfair',
  display: 'swap',
});
const poppins = localFont({
  src: '../../node_modules/@fontsource/poppins/files/poppins-latin-600-normal.woff2',
  weight: '600',
  variable: '--font-poppins',
  display: 'swap',
});
const grotesk = localFont({
  src: '../../node_modules/@fontsource/space-grotesk/files/space-grotesk-latin-700-normal.woff2',
  weight: '700',
  variable: '--font-grotesk',
  display: 'swap',
});
const mono = localFont({
  src: '../../node_modules/@fontsource/space-mono/files/space-mono-latin-700-normal.woff2',
  weight: '700',
  variable: '--font-mono',
  display: 'swap',
});
const sora = localFont({
  src: '../../node_modules/@fontsource/sora/files/sora-latin-600-normal.woff2',
  weight: '600',
  variable: '--font-sora',
  display: 'swap',
});
const nunito = localFont({
  src: '../../node_modules/@fontsource/nunito/files/nunito-latin-800-normal.woff2',
  weight: '800',
  variable: '--font-nunito',
  display: 'swap',
});
const outfit = localFont({
  src: '../../node_modules/@fontsource/outfit/files/outfit-latin-500-normal.woff2',
  weight: '500',
  variable: '--font-outfit',
  display: 'swap',
});

const partnerFonts = [playfair, poppins, grotesk, mono, sora, nunito, outfit].map((f) => f.variable).join(' ');

export const metadata: Metadata = {
  title: 'TOPGEAR — упаковываем ИИ-стартапы для встречи с ангелами',
  description:
    'Структурируем продукт, усиливаем историю и помогаем ИИ-командам выйти на первый инвестиционный раунд.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning — штатный обходной путь Next.js: в dev-режиме на
    // несуществующих адресах fallback-механизм Next даёт расхождение классов
    // next/font на <html> (в production ошибки нет). Подавляет только атрибуты
    // самого <html>, предупреждения о содержимом страницы сохраняются.
    <html lang="ru" suppressHydrationWarning className={partnerFonts}>
      <head>
        {/* тему ставим инлайн-скриптом до first paint — иначе вспышка светлой темы
            у пользователей с сохранённой тёмной (suppressHydrationWarning на <html>
            гасит ожидаемое расхождение классов SSR/клиента) */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
