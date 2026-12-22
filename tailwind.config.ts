import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx}'],
  // тёмная тема АРМ промо-редактора: класс `dark` на <html> (см. src/lib/theme.ts);
  // светлая — default, лендинг под `.dark` не стилизуется и всегда остаётся светлым
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-rubik)', 'Rubik', 'system-ui', '-apple-system', 'sans-serif'],
      },
      colors: {
        // Основной цвет: фиолетовый #5144f5 (brand-500)
        brand: {
          50: '#f0efff',
          100: '#e3e0ff',
          200: '#c9c4ff',
          300: '#a9a2ff',
          400: '#7b6cff',
          500: '#5144f5',
          600: '#4034df',
          700: '#3329b8',
          800: '#261e8a',
          900: '#1a1550',
        },
        // Акцент (оранжевый из образца)
        accent: {
          400: '#ffb73d',
          500: '#fea20f',
        },
        // Голубые тона образца
        sky: {
          400: '#33a1e4',
          500: '#085eab',
        },
        surface: {
          50: '#ffffff',
          100: '#f0f3f5',
          200: '#eff3f6',
          300: '#dbe7f1',
        },
        muted: {
          400: '#a5b0b8',
          500: '#70767a',
          600: '#737373',
        },
        // семантика состояний — только для НОВЫХ компонентов (тост, список /promotions);
        // существующие .pe-* правила через них не переписываются
        state: {
          error: '#ff0000',
          'error-bg': '#fff1f1',
          warning: '#fea20f',
          'warning-bg': '#fff7e8',
          success: '#12b76a',
          'success-bg': '#eafaf1',
        },
      },
    },
  },
  plugins: [],
};

export default config;
