'use client';

import { useEffect, useState } from 'react';
import { X, Loader2, AlertCircle, Check } from 'lucide-react';
import type { ProjectStage } from '@/types';
import { applicationSchema, toFieldErrors } from '@/lib/applicationSchema';

type Props = {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
};

type FieldErrors = {
  full_name?: string;
  email?: string;
  pitch_deck_url?: string;
  consent?: string;
};

const stageOptions: { value: ProjectStage; label: string }[] = [
  { value: 'idea', label: 'Идея' },
  { value: 'mvp', label: 'MVP' },
  { value: 'pilots', label: 'Первые пилоты' },
  { value: 'revenue', label: 'Выручка' },
];

export default function ApplicationForm({ open, onClose, onSuccess }: Props) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [telegram, setTelegram] = useState('');
  const [pitchDeckUrl, setPitchDeckUrl] = useState('');
  const [stage, setStage] = useState<ProjectStage>('idea');
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [showPitchHint, setShowPitchHint] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  useEffect(() => {
    if (open) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => { document.body.style.overflow = ''; };
  }, [open]);

  useEffect(() => {
    if (!open) {
      setFullName('');
      setEmail('');
      setTelegram('');
      setPitchDeckUrl('');
      setStage('idea');
      setConsent(false);
      setErrors({});
      setShowPitchHint(false);
      setSubmitting(false);
      setSubmitError('');
    }
  }, [open]);

  if (!open) return null;

  const payload = () => ({
    full_name: fullName,
    email,
    telegram,
    pitch_deck_url: pitchDeckUrl,
    project_stage: stage,
    consent,
  });

  const validate = (): boolean => {
    const result = applicationSchema.safeParse(payload());
    setErrors(result.success ? {} : toFieldErrors(result.error));
    return result.success;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    setSubmitting(true);
    setSubmitError('');
    try {
      const res = await fetch('/api/applications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload()),
      });
      if (res.status === 201) {
        onSuccess();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (data.fields) {
        setErrors(data.fields);
      } else {
        setSubmitError('Не удалось отправить заявку. Попробуйте ещё раз.');
      }
    } catch {
      setSubmitError('Нет соединения с сервером. Попробуйте ещё раз.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="animate-overlay-in absolute inset-0 bg-brand-900/70 backdrop-blur-sm"
        onClick={onClose}
      />

      <div className="animate-scale-in reg-modal z-10 w-full max-w-[820px] overflow-hidden">
        <span className="reg-circle" style={{ left: -60, top: 340, width: 180, height: 180 }} aria-hidden="true" />
        <span className="reg-circle" style={{ left: 12, top: 340, width: 82, height: 82 }} aria-hidden="true" />
        <span className="reg-circle hidden sm:block" style={{ right: 28, top: 190, width: 48, height: 48 }} aria-hidden="true" />

        <button type="button" onClick={onClose} aria-label="Закрыть" className="reg-close z-20">
          <X className="h-4 w-4" />
        </button>

        <div className="relative max-h-[90vh] overflow-y-auto px-6 pb-12 pt-10 sm:px-[94px]">
          <h2 className="mb-10 text-center text-[2rem] font-medium leading-tight text-black">
            Получить разбор проекта
          </h2>

          <form onSubmit={handleSubmit} noValidate>
            <div className="grid gap-x-[30px] sm:grid-cols-2">
              <div className="form-block">
                <label className="form-label" htmlFor="app-name">Имя и Фамилия*</label>
                <input
                  id="app-name"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Иван Иванов"
                  className={`form-input ${errors.full_name ? 'form-input-invalid' : ''}`}
                />
                {errors.full_name && (
                  <p className="form-input-alert">
                    <AlertCircle className="h-3.5 w-3.5" />
                    {errors.full_name}
                  </p>
                )}
              </div>

              <div className="form-block">
                <label className="form-label" htmlFor="app-email">E-mail*</label>
                <input
                  id="app-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ivan@startup.ai"
                  className={`form-input ${errors.email ? 'form-input-invalid' : ''}`}
                />
                {errors.email && (
                  <p className="form-input-alert">
                    <AlertCircle className="h-3.5 w-3.5" />
                    {errors.email}
                  </p>
                )}
              </div>

              <div className="form-block">
                <label className="form-label" htmlFor="app-telegram">Telegram (опционально)</label>
                <input
                  id="app-telegram"
                  type="text"
                  value={telegram}
                  onChange={(e) => setTelegram(e.target.value)}
                  placeholder="@username"
                  className="form-input"
                />
              </div>

              <div className="form-block">
                <label className="form-label" htmlFor="app-pitch">Ссылка на Pitch Deck*</label>
                <input
                  id="app-pitch"
                  type="url"
                  value={pitchDeckUrl}
                  onChange={(e) => setPitchDeckUrl(e.target.value)}
                  onFocus={() => setShowPitchHint(true)}
                  onBlur={() => setShowPitchHint(false)}
                  placeholder="https://docs.google.com/..."
                  className={`form-input ${errors.pitch_deck_url ? 'form-input-invalid' : ''}`}
                />
                {showPitchHint && !errors.pitch_deck_url && (
                  <p className="form-input-hint">Убедитесь, что доступ по ссылке открыт</p>
                )}
                {errors.pitch_deck_url && (
                  <p className="form-input-alert">
                    <AlertCircle className="h-3.5 w-3.5" />
                    {errors.pitch_deck_url}
                  </p>
                )}
              </div>
            </div>


            <fieldset className="form-block">
              <legend className="form-label">Стадия проекта*</legend>
              <div className="flex flex-wrap gap-2">
                {stageOptions.map((opt) => (
                  <label key={opt.value}>
                    <input
                      type="radio"
                      name="project_stage"
                      value={opt.value}
                      checked={stage === opt.value}
                      onChange={() => setStage(opt.value)}
                      className="form-chip-input sr-only"
                    />
                    <span className="form-chip">{opt.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="mb-6 flex flex-col items-center">
              <label className="flex cursor-pointer items-center gap-3 text-sm text-black">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                  className="form-check-input sr-only"
                />
                <span className="form-check-box">
                  <Check className="h-3.5 w-3.5" strokeWidth={3} />
                </span>
                Я согласен на обработку своих персональных данных
              </label>
              {errors.consent && (
                <p className="form-input-alert !pl-0">
                  <AlertCircle className="h-3.5 w-3.5" />
                  {errors.consent}
                </p>
              )}
            </div>

            {submitError && (
              <p className="form-input-alert mb-4 justify-center !pl-0" role="alert">
                <AlertCircle className="h-3.5 w-3.5" />
                {submitError}
              </p>
            )}

            <div className="flex justify-center">
              <button type="submit" disabled={submitting} className="btn-pill">
                {submitting ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    Отправляем...
                  </>
                ) : (
                  'Отправить заявку'
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

