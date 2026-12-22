import type { JsonObject } from "./types";

/** Пресет документа settings, перенесён из прототипа JFS 3 (DEFAULT_FORM). */
export const DEFAULT_PROMO_SETTINGS: JsonObject = {
    "siWebEnabled": true,
    "name": "7 акций Сбера",
    "startedVersion": {
      "android": "2.16",
      "ios": "3.7"
    },
    "defaultSettings": {
      "segment": "mas",
      "availableSegments": [
        "mas",
        "mvs",
        "vip"
      ],
      "gifts": {
        "mas": [
          {
            "@type": "Convert",
            "ticker": "SBER",
            "secCode": "RU0009029540",
            "isin": "RU0009029540",
            "counterparty": "АО Сбербанк КИБ",
            "count": 7
          }
        ],
        "mvs": [
          {
            "@type": "Convert",
            "ticker": "SBER",
            "secCode": "RU0009029540",
            "isin": "RU0009029540",
            "counterparty": "АО Сбербанк КИБ",
            "count": 7
          }
        ],
        "vip": [
          {
            "@type": "Convert",
            "ticker": "SBER",
            "secCode": "RU0009029540",
            "isin": "RU0009029540",
            "counterparty": "АО Сбербанк КИБ",
            "count": 7
          }
        ]
      }
    },
    "pushNotifications": [
      {
        "eventType": "SELLING"
      },
      {
        "eventType": "BURNING",
        "daysBeforePromoEnd": [
          14,
          7,
          3
        ]
      },
      {
        "eventType": "REGISTERED"
      }
    ],
    "checkReward": {
      "secondDescription": "Обмен бонуса",
      "isTaxAccounting": false,
      "completed": {
        "title": "Обмен бонуса",
        "description": "Для обмена бонусы мы (описание не отображается для операций по конвертации)",
        "dealRules": {
          "title": "Условия сделки",
          "subtitle": "Для обмена бонуса мы зачислим на ваш брокерский счёт сумму, эквивалентную текущей стоимости реальных акций, а затем купим их.\n\nВы совершаете сделку на условиях, предложенных нашей дочерней компанией АО «Сбербанк КИБ». Это сделка на внебиржевом рынке."
        },
        "button": {
          "title": "Подать заявку",
          "action": "WITHDRAWAL"
        },
        "disclaimerDetail": {
          "title": "Нажимая \"Подать заявку\", вы соглашаетесь с условиями сделки"
        }
      },
      "notCompleted": {
        "title": "Пока вы не можете обменять бонус",
        "imgUrl": "/images/promo/gift/warning.png",
        "button": {
          "title": "Понятно",
          "action": "CLOSE"
        }
      },
      "nonTrading": {
        "title": "Пока вы не можете обменять бонус",
        "subtitle": "Обмен доступен с 10:00 до 23:00 по торговым (рабочим) дням ПАО Московская биржа",
        "imgUrl": "/images/promo/gift/warning.png",
        "button": {
          "title": "Понятно",
          "action": "CLOSE"
        }
      }
    },
    "promotion": {
      "imgUrlWeb": "/images/promo/gift/07SBPR_Progress.png",
      "buttonTitlesByClientPromotionState": {
        "CREATED": "Активировать",
        "IN_PROGRESS": "Подробнее",
        "CONDITIONS_COMPLETED": "Подробнее"
      },
      "hintWithdrawal": "Заявка на продажу обрабатывается",
      "single": {
        "disappearToday": "Исчезнет сегодня",
        "disappearInDays": "Исчезнет через days"
      },
      "plural": {
        "disappearToday": "Исчезнут сегодня",
        "disappearInDays": "Исчезнут через days"
      },
      "daysLeft": 14,
      "imgUrl": "/images/promo/gift/gift.png"
    },
    "connection": {
      "imgUrl": "/images/promo/gift/05SBPR_02.png",
      "visibility": {
        "INPUT": true,
        "BANNER": true,
        "PROFILE": true
      },
      "requiredAttributes": [
        "ticker",
        "count"
      ],
      "created": {
        "title": "Вам акции СберБанка",
        "subtitle": "Бонус за открытие вклада",
        "disclaimer": "Нажимая «Участвовать», вы соглашаетесь",
        "disclaimerDetail": {
          "title": "Нажимая «Участвовать», вы соглашаетесь ",
          "asLink": "с правилами акции",
          "key": "promotion_alrs",
          "link": "/documents/Pravila_07SBPR.pdf"
        },
        "button": {
          "title": "Участвовать",
          "action": "CONSENT"
        }
      },
      "accepted": {
        "title": "Бонус уже у вас!",
        "subtitle": "Вы увидите его в Портфеле",
        "button": {
          "title": "Понятно",
          "action": "CLOSE"
        }
      }
    },
    "progress": {
      "imgUrlWeb": "/images/promo/gift/07SBPR_Progress.png",
      "title": "Как воспользоваться бонусом",
      "imgUrl": "/images/promo/gift/07SBPR_Progress.png",
      "conditions": {
        "OPENBA": {
          "order": 1,
          "titles": {
            "NO_PROGRESS": "Откройте брокерский счет",
            "IN_PROGRESS": "Откройте брокерский счет",
            "COMPLETED": "Откройте брокерский счет",
            "COMPLETION_FAILED": "Условие не выполнено"
          },
          "subtitles": {
            "NO_PROGRESS": null,
            "IN_PROGRESS": null,
            "COMPLETED": null
          },
          "link": {
            "title": "Открыть",
            "key": "openba"
          },
          "required": true,
          "trackingToPC": true
        },
        "DEPOSIT": {
          "order": 2,
          "titles": {
            "NO_PROGRESS": "Пополните брокерский счёт на сумму от amount ₽ до date",
            "IN_PROGRESS": "Пополните брокерский счёт на сумму от amount ₽ до date",
            "COMPLETED": "Пополните брокерский счёт на сумму от amount ₽ до date",
            "COMPLETION_FAILED": "Условие не выполнено"
          },
          "subtitles": {
            "NO_PROGRESS": null,
            "IN_PROGRESS": "Пополните ещё на amount ₽",
            "COMPLETED": null
          },
          "required": true,
          "trackingToPC": true,
          "value": {
            "mas": "50000",
            "vip": "50000",
            "mvs": "50000"
          }
        },
        "BUY": {
          "order": 3,
          "titles": {
            "NO_PROGRESS": "Купите акции, облигации или фонды на общую сумму от amount ₽",
            "IN_PROGRESS": "Купите акции, облигации или фонды на общую сумму от amount ₽",
            "COMPLETED": "Купите акции, облигации или фонды на общую сумму от amount ₽",
            "COMPLETION_FAILED": "Условие не выполнено"
          },
          "subtitles": {
            "NO_PROGRESS": null,
            "IN_PROGRESS": "Купите ещё на amount ₽",
            "COMPLETED": null
          },
          "required": true,
          "trackingToPC": true,
          "value": {
            "mas": "50000",
            "mvs": "50000",
            "vip": "50000"
          },
          "link": {
            "title": "На Рынок",
            "key": "market"
          }
        },
        "NO_MONEY_OUT": {
          "order": 4,
          "title": "После пополнения не выводите деньги ни с одного из своих брокерских счетов 50 дней, иначе бонус исчезнет",
          "subtitles": {
            "NO_PROGRESS": "Отсчёт начнётся после выполнения условия по пополнению",
            "DEPENDS_ON_IS_NOT_COMPLETED": "Отсчёт начнётся после выполнения условия по пополнению",
            "IN_PROGRESS": "Не выводите деньги до date включительно",
            "COMPLETED": null
          },
          "required": true,
          "trackingToPC": true,
          "dependsOn": "DEPOSIT",
          "value": {
            "mas": "49",
            "mvs": "49",
            "vip": "49"
          }
        },
        "SELL": {
          "order": 5,
          "title": "Обменяйте 7 бонусных акций на реальные акции СберБанка до date включительно, иначе они исчезнут",
          "subtitles": {
            "NO_PROGRESS": null,
            "IN_PROGRESS": null,
            "COMPLETED": null
          },
          "required": false,
          "trackingToPC": false
        }
      },
      "disclaimerDetail": {
        "asLink": "Правила акции",
        "key": "promotion_alrs",
        "link": "/documents/Pravila_05SBPR_07.pdf"
      },
      "button": {
        "title": "Понятно",
        "action": "CLOSE"
      },
      "openBaButton": {
        "title": "Открыть брокерский счёт",
        "action": "OPENBA"
      },
      "convertButton": {
        "title": "Обменять бонус",
        "action": "CHECKREWARD"
      }
    },
    "limits": {
      "maxAmount": {
        "mas": 150000000,
        "mvs": 150000000,
        "vip": 150000000
      },
      "title": "Выплата будет ограничена  — amount ₽",
      "subtitleLimit": "По условиям акции общая сумма выплат не может превышать amount ₽. ",
      "subtitleSold": "Уже выплачено amount ₽",
      "disclaimerDetail": {
        "asLink": "Правила акции",
        "key": "promotion_alrs",
        "link": "/documents/Pravila_05SBPR_07.pdf"
      }
    }
  };

/** Клон пресета — стартовая точка редактора (документ мутируется только immutable-операциями). */
export const defaultDoc = (): JsonObject => structuredClone(DEFAULT_PROMO_SETTINGS);
