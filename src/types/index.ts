import type { PROJECT_STAGES } from '@/lib/applicationSchema';
export type { ApplicationStatus } from '@/lib/applicationSchema';
export type ProjectStage = (typeof PROJECT_STAGES)[number];

import type { JsonObject, PromotionDocumentPayload } from '../lib/promoEditor/types.ts';
export type { JsonObject, PromotionDocumentPayload };

export type PromotionDocumentScreen = PromotionDocumentPayload['screens'][number];

export interface Promotion {
  id: number;
  type: string;
  name: string;
  description: string;
  active: boolean;
  duration: number | null;
  start_datetime: string | null;
  end_datetime: string | null;
  channel: string;
  /** Настройки экранов, JSON-строка */
  settings: string;
  priority: number;
  campaign: string | null;
  class: string;
  technical_description: string | null;
  join_start_datetime: string | null;
  join_end_datetime: string | null;
  extended_description: string | null;
  auto_consent: boolean;
  update_datetime: string | null;
  version: number;
  /** Структура экранов документа из `promotion_documents` (для `getPromotion`/`POST`/`PATCH`; в `listPromotions` отсутствует). */
  document?: PromotionDocumentPayload | null;
}
