'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, FilePlus2, FolderDown, History, Loader2, Plus, RefreshCw } from 'lucide-react';
import type { Promotion } from '@/types';
import Logo from '../Logo';
import ThemeToggle from './ThemeToggle';
import LoadRecordModal from './LoadRecordModal';
import { buildSessionUrl, draftKeyFor, type Session } from '@/lib/promoEditor/sessionUrl';
import {
  draftBriefs,
  formatClock,
  isRememberOn,
  readLastPromo,
  REMEMBER_LAST_KEY,
  REMEMBER_OFF,
  relativeTime,
  resumeDraftText,
  resumePlan,
  type LastPromo,
  type PromoBrief,
  type ResumeState,
} from '@/lib/promoEditor/lastPromo';

/**
 * Экран возврата на `/promo-editor` без объекта в адресе (ТЗ §3). Оболочка редактора сохраняется
 * (шапка с логотипом и темой), рельса и формы нет — оператор ещё не выбрал объект, а значит карточки
 * объекта (§2.2) и пилюль статуса показывать нечего: ни документа, ни вида нет.
 *
 * Ничего не рисуется «пока думаем»: шаблонного документа здесь не бывает никогда (§3). Указатель и
 * черновики читаются после монтирования — на сервере `localStorage` нет, а права на выдуманный
 * первый кадр у экрана нет.
 */
export default function ResumeScreen() {
  const router = useRouter();
  /** `null` — хранилище и список ещё читаются */
  const [plan, setPlan] = useState<ResumeState | null>(null);
  const [remember, setRemember] = useState(true);
  const [templateOpen, setTemplateOpen] = useState(false);
  /** «Обновить» при недоступном сервисе: та же сборка плана, список читается заново (§3.4) */
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let alive = true;
    const read = (key: string): string | null => {
      try {
        return window.localStorage.getItem(key);
      } catch {
        return null;
      }
    };
    let keys: string[] = [];
    try {
      keys = Object.keys(window.localStorage);
    } catch {
      /* приватный режим: указателя и черновиков просто нет (§3.3 — пустой браузер) */
    }
    const pointer = readLastPromo(read);
    const drafts = draftBriefs(keys, read);
    setRemember(isRememberOn(read(REMEMBER_LAST_KEY)));
    void (async () => {
      // endpoint сортировки и лимита не умеет (только фильтр `active`), порядок и потолок наводит plan
      let promos: PromoBrief[] | null = null;
      try {
        const res = await fetch('/api/promotions');
        if (res.ok) {
          const list = (await res.json()) as Promotion[];
          promos = list.map((p) => ({ id: p.id, name: p.name, updateDatetime: p.update_datetime }));
        }
      } catch {
        /* сервис недоступен: карточка указателя остаётся, список становится строкой «Обновить» */
      }
      if (alive) setPlan(resumePlan(pointer, drafts, promos, Date.now()));
    })();
    return () => {
      alive = false;
    };
  }, [retry]);

  const go = useCallback(
    (s: Session) => {
      router.push(buildSessionUrl(s), { scroll: false });
    },
    [router],
  );
  /** «Продолжить» = тот же объект и тот же экран (§3.4); черновик поднимет сам редактор по ключу */
  const openPromo = useCallback(
    (promo: number, screen: string | null) => go({ promo, mode: 'edit', from: null, screen, panel: null, tab: null }),
    [go],
  );
  /**
   * «Открыть то, что в базе» (§3.2): локальный снимок снимается — иначе редактор снова откроет его по
   * ключу сеанса, и выбор оператора ничего бы не значил.
   */
  const openBase = useCallback(
    (promo: number, screen: string | null) => {
      try {
        window.localStorage.removeItem(draftKeyFor({ promo, mode: 'edit', from: null, screen: null, panel: null, tab: null }));
      } catch {
        /* приватный режим: снимать нечего, в базе и так актуальный документ */
      }
      openPromo(promo, screen);
    },
    [openPromo],
  );
  /** Переключатель приватности (§3.4): выключенный указатель убирает карточку сразу, без перезагрузки */
  const toggleRemember = useCallback(
    (on: boolean) => {
      setRemember(on);
      try {
        if (on) window.localStorage.removeItem(REMEMBER_LAST_KEY);
        else window.localStorage.setItem(REMEMBER_LAST_KEY, REMEMBER_OFF);
      } catch {
        /* приватный режим: писать некуда, указатель и так не читается */
      }
      setRetry((n) => n + 1);
    },
    [],
  );

  const title = !plan || plan.kind === 'empty' ? 'С чего начать?' : 'Продолжить работу';

  return (
    <div className="pe-root">
      <header className="pe-header">
        <div className="pe-header-in">
          <Link href="/" className="pe-logo" aria-label="TOPGEAR — главная">
            <Logo tone="light" size="sm" />
          </Link>
          {/* пилюль статуса нет намеренно: ни документа, ни настроек вида на этом экране нет (§3) */}
          <div className="pe-header-actions">
            <ThemeToggle />
          </div>
        </div>
      </header>

      <div className="pe-layout">
        <main className="pe-main">
          <div className="pe-resume">
            <h1 className="pe-scr-title">{title}</h1>

            {!plan ? (
              <p className="pe-meta flex items-center gap-2 py-4 text-sm" role="status">
                <Loader2 className="h-4 w-4 animate-spin" />
                Смотрим, на чём вы остановились…
              </p>
            ) : null}

            {plan && plan.kind !== 'empty' ? (
              <section className="pe-resume-card" aria-label="Последняя открытая промоакция">
                <div className="pe-resume-head">
                  <span className="pe-resume-name">{plan.pointer.name || `Промоакция #${plan.pointer.promo}`}</span>
                  <span className="pe-badge pe-badge-plain">#{plan.pointer.promo}</span>
                </div>
                <p className="pe-meta pe-resume-sub">{resumeSubline(plan)}</p>
                {plan.kind === 'draft-newer' ? (
                  <>
                    <p className="pe-resume-draft" role="status">
                      {resumeDraftText(plan.draft, plan.baseAt)}
                    </p>
                    <div className="pe-resume-actions">
                      <button
                        type="button"
                        className="pe-btn pe-btn-primary"
                        onClick={() => openPromo(plan.pointer.promo, plan.pointer.screen)}
                      >
                        <History className="h-4 w-4" />
                        Продолжить с черновиком
                      </button>
                      <button
                        type="button"
                        className="pe-btn pe-btn-secondary"
                        onClick={() => openBase(plan.pointer.promo, plan.pointer.screen)}
                      >
                        Открыть то, что в базе
                      </button>
                    </div>
                  </>
                ) : plan.kind === 'base-newer' ? (
                  <>
                    {/* правки черновика уже в записи: предлагать их вместо базы нельзя, но молчать
                        о локальном снимке — значит оставить оператора без объяснения лишнего файла */}
                    <p className="pe-meta pe-resume-sub">
                      Локальный черновик{formatClock(plan.draft.savedAt) ? ` от ${formatClock(plan.draft.savedAt)}` : ''} старше
                      записи базы{formatClock(plan.baseAt) ? ` (она от ${formatClock(plan.baseAt)})` : ''} — откроется запись.
                    </p>
                    <div className="pe-resume-actions">
                      <button
                        type="button"
                        className="pe-btn pe-btn-primary"
                        onClick={() => openBase(plan.pointer.promo, plan.pointer.screen)}
                      >
                        <History className="h-4 w-4" />
                        Продолжить
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="pe-resume-actions">
                    <button
                      type="button"
                      className="pe-btn pe-btn-primary"
                      onClick={() => openPromo(plan.pointer.promo, plan.pointer.screen)}
                    >
                      <History className="h-4 w-4" />
                      Продолжить
                    </button>
                  </div>
                )}
              </section>
            ) : null}

            {plan ? <RecentList plan={plan} onOpen={openPromo} onRetry={() => setRetry((n) => n + 1)} /> : null}

            <div className="pe-resume-actions">
              <Link href="/promotions" className="pe-btn pe-btn-secondary">
                <FolderDown className="h-4 w-4" />
                Список промоакций
              </Link>
              <button type="button" className="pe-btn pe-btn-secondary" onClick={() => go({ promo: null, mode: 'doc', from: null, screen: null, panel: null, tab: null })}>
                <Plus className="h-4 w-4" />
                Новый документ
              </button>
              <button type="button" className="pe-btn pe-btn-secondary" onClick={() => setTemplateOpen(true)}>
                <FilePlus2 className="h-4 w-4" />
                По шаблону…
              </button>
            </div>

            <label className="pe-resume-privacy">
              <input type="checkbox" checked={remember} onChange={(e) => toggleRemember(e.target.checked)} />
              Запоминать последний документ
            </label>
          </div>
        </main>
      </div>

      {templateOpen && (
        <LoadRecordModal
          mode="template"
          hasChanges={false}
          onClose={() => setTemplateOpen(false)}
          onLoad={(promotion) => {
            setTemplateOpen(false);
            go({ promo: null, mode: 'template', from: promotion.id, screen: null, panel: null, tab: null });
          }}
        />
      )}
    </div>
  );
}

/**
 * «Недавние» (§3.1) и его отказ: при недоступном сервисе список заменяется одной строкой с
 * повтором, карточка указателя при этом остаётся — она собрана из локальных данных (§3.4).
 */
function RecentList({
  plan,
  onOpen,
  onRetry,
}: {
  plan: ResumeState;
  onOpen: (promo: number, screen: string | null) => void;
  onRetry: () => void;
}) {
  if (plan.listUnavailable) {
    return (
      <div className="pe-banner pe-banner-warn my-4 py-3" role="status">
        <AlertTriangle className="h-5 w-5 shrink-0" />
        <span className="min-w-0 flex-1">
          Список недоступен —{' '}
          <button type="button" className="pe-mini-btn" onClick={onRetry}>
            <RefreshCw className="h-3.5 w-3.5" />
            Обновить
          </button>
        </span>
      </div>
    );
  }
  if (plan.recent.length === 0) return null;
  return (
    <section className="pe-resume-recent" aria-label="Недавние промоакции">
      <h2 className="pe-meta pe-resume-recent-title">Недавние промоакции</h2>
      <ul className="pe-resume-list">
        {plan.recent.map((p) => (
          <li key={p.id}>
            <button type="button" className="pe-resume-row" onClick={() => onOpen(p.id, null)} title={`Открыть промоакцию #${p.id}`}>
              <span className="pe-resume-row-name">{p.name}</span>
              <span className="pe-badge pe-badge-plain">#{p.id}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Строка карточки: что за сеанс · какой экран · когда его открывали (§3.1). */
function resumeSubline(plan: Extract<ResumeState, { pointer: LastPromo }>): string {
  // с большой буквы: метка режима (§6 «правка записи базы») стоит здесь первым словом строки
  const parts = ['Правка записи базы'];
  // подпись экрана записана в самом указателе: поднять её из id здесь не из чего — документа нет
  if (plan.pointer.screen) parts.push(`экран «${plan.pointer.screenName ?? plan.pointer.screen}»`);
  parts.push(relativeTime(plan.pointer.at, Date.now()));
  return parts.join(' · ');
}
