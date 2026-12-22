import { z } from 'zod';

export const PROJECT_STAGES = ['idea', 'mvp', 'pilots', 'revenue'] as const;
export const APPLICATION_STATUSES = ['created', 'in_progress', 'done', 'cancelled'] as const;

export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const applicationSchema = z.object({
  full_name: z.string({ message: 'Введите имя и фамилию' }).trim().min(1, 'Введите имя и фамилию').max(200, 'Слишком длинное имя'),
  email: z
    .string({ message: 'Введите email' })
    .trim()
    .min(1, 'Введите email')
    .max(320, 'Слишком длинный email')
    .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Некорректный email'),
  telegram: z.string().trim().max(100, 'Слишком длинный Telegram').optional().default(''),
  pitch_deck_url: z
    .string({ message: 'Вставьте ссылку на Pitch Deck' })
    .trim()
    .min(1, 'Вставьте ссылку на Pitch Deck')
    .max(2000, 'Слишком длинная ссылка')
    .regex(/^https?:\/\/.+/, 'Ссылка должна начинаться с http:// или https://'),
  project_stage: z.enum(PROJECT_STAGES, { message: 'Выберите стадию проекта' }),
  consent: z.literal(true, { message: 'Необходимо согласие на обработку персональных данных' }),
});

export type ApplicationInput = z.infer<typeof applicationSchema>;
export type ApplicationFieldErrors = Partial<Record<keyof ApplicationInput, string>>;

export function toFieldErrors(error: z.ZodError): ApplicationFieldErrors {
  const result: ApplicationFieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path[0] as keyof ApplicationInput | undefined;
    if (key && !result[key]) result[key] = issue.message;
  }
  return result;
}
