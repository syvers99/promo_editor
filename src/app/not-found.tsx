import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import Logo from '@/components/Logo';
import Footer from '@/components/Footer';

export const metadata: Metadata = {
  title: 'Страница не найдена — TOPGEAR',
};

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <section className="hero-bg relative flex flex-1 flex-col overflow-hidden text-white">
        <div
          className="ball ball-blue absolute -right-16 top-24 hidden h-[200px] w-[200px] opacity-80 sm:block"
          aria-hidden="true"
        />
        <div
          className="ball ball-yellow ball-yellow-a absolute bottom-24 left-[8%] hidden h-[64px] w-[64px] sm:block"
          aria-hidden="true"
        />

        <header className="shell relative z-10 flex h-[84px] items-center px-5 lg:px-8">
          <Link href="/" aria-label="TOPGEAR — главная">
            <Logo tone="light" />
          </Link>
        </header>

        <main className="relative z-10 mx-auto flex w-full max-w-[900px] flex-1 flex-col items-center justify-center px-6 py-16 text-center lg:px-8">
          <p className="section-eyebrow !text-white/70">TOPGEAR / ошибка</p>
          <h1 className="text-[clamp(6rem,16vw,14rem)] font-medium leading-none tracking-[-0.04em] text-white">
            <span className="bg-[linear-gradient(180deg,#f08cc4_0%,#c97bc0_40%,#8f78c8_75%,#5b8be0_100%)] bg-clip-text text-transparent">4</span>
            <span className="text-accent-500">0</span>
            <span className="bg-[linear-gradient(180deg,#f08cc4_0%,#c97bc0_40%,#8f78c8_75%,#5b8be0_100%)] bg-clip-text text-transparent">4</span>
          </h1>
          <h2 className="mt-4 text-2xl font-medium text-white sm:text-3xl">Страница не найдена</h2>
          <p className="mt-4 max-w-[480px] text-lg leading-[1.5] text-white/80">
            Возможно, ссылка устарела или адрес введён с ошибкой. Вернитесь на главную — там всё самое важное.
          </p>
          <Link href="/" className="btn-pill group mt-10">
            <ArrowLeft className="h-5 w-5" />
            На главную
          </Link>
        </main>
      </section>
      <Footer />
    </div>
  );
}
