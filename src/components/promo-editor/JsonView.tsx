'use client';

import { useMemo } from 'react';

function escapeHtml(s: string): string {
  return s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c] as string);
}

/** Подсветка токенов JSON, порт highlight() из прототипа: экранируем, затем размечаем spans. */
export default function JsonView({ text }: { text: string }) {
  const html = useMemo(() => {
    const esc = escapeHtml(text);
    return esc.replace(
      /("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false)\b|\bnull\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g,
      (m) => {
        let cls = 'j-num';
        if (/^"/.test(m)) cls = /:$/.test(m) ? 'j-key' : 'j-str';
        else if (/true|false/.test(m)) cls = 'j-bool';
        else if (/null/.test(m)) cls = 'j-nul';
        return `<span class="${cls}">${m}</span>`;
      },
    );
  }, [text]);

  return <pre className="pe-jsonview" dangerouslySetInnerHTML={{ __html: html }} />;
}
