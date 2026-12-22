'use client';

import { Send } from 'lucide-react';
import Logo from './Logo';

export default function Footer({ id = 'contact' }: { id?: string }) {
  return (
    <footer id={id} className="mt-auto scroll-mt-20 bg-brand-900 text-white">
      <div className="shell px-6 py-10 lg:px-8">
        <div className="flex flex-col items-center justify-between gap-6 sm:flex-row">
          <Logo tone="light" size="sm" />
          <div className="flex items-center gap-6 text-sm text-white">
            <a
              href="https://t.me/vibe_help"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 transition-colors hover:text-accent-500"
            >
              <Send className="h-4 w-4" />
              @vibe_help
            </a>
            <span>© 2026 TOPGEAR</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
