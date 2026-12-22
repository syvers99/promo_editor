'use client';

import { useState } from 'react';

type Props = {
  name: string;
  role: string;
  bio: string;
  photo: string;
};

function initials(name: string) {
  return name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2);
}

export default function TeamCard({ name, role, bio, photo }: Props) {
  const [failed, setFailed] = useState(false);

  return (
    <article className="team-card group">
      <div className="team-photo">
        {/* Светлая подложка с фирменными цветами: видна по краям и при ошибке загрузки */}
        <span className="team-glow" aria-hidden="true" />

        {failed ? (
          <div className="absolute inset-0 flex items-center justify-center text-6xl font-medium text-white/90">
            {initials(name)}
          </div>
        ) : (
          // Фото лежит локально в public/team: блокировщики и CDN не влияют на загрузку.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={photo}
            alt={name}
            onError={() => setFailed(true)}
            className="team-img"
          />
        )}

        {/* Тёплая вуаль: делает тёмные снимки светлее и дружелюбнее */}
        <span className="team-veil" aria-hidden="true" />

        <div className="absolute inset-x-0 bottom-0 p-5">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1 text-xs font-semibold text-brand-600 shadow-md">
            <span className="h-1.5 w-1.5 rounded-full bg-accent-500" aria-hidden="true" />
            {role}
          </span>
          <h4 className="mt-2.5 text-xl font-medium leading-tight text-white drop-shadow-[0_2px_8px_rgba(26,21,80,0.6)]">
            {name}
          </h4>
        </div>
      </div>

      <div className="px-5 pb-6 pt-5">
        <p className="text-[15px] leading-7 text-muted-600">{bio}</p>
      </div>
    </article>
  );
}
