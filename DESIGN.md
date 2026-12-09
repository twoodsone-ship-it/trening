# IronForge — Cobalt Mobile UI

## Направление дизайна

Чёткий инструментальный дневник тренировок для работы в зале одной рукой: светлый высококонтрастный кобальтово-белый интерфейс с чёткими границами `1–2 px`, скруглениями `9 / 12 / 17 px`, табличными цифрами (`tabular-nums`), линейными SVG-иконками (`lucide-react`) без эмодзи, градиентов, блюра и неоновых свечений.

## Токены (единый источник: `src/index.css`)

- Схема: `color-scheme: light` (используется только светлая тема)
- Фон: `--bg-base: #F2F5FB`
- Поверхности: `--bg-surface: #FFFFFF`, `--bg-surface-elevated: #FFFFFF`, `--bg-surface-inset: #EDF2F9`
- Текст: `--text-primary: #13213B`, `--text-secondary: #394C6B`, `--text-muted: #526581`
- Границы: `--border-subtle: #DDE5F1`, `--border-strong: #7586A1`
- Акцент: `--accent: #2454D9` (наведение `#1D43B5`, поверхность `#E6EEFF`, текст на акценте `#FFFFFF`)
- Радиусы: `--radius-sm: 9px`, `--radius-md: 12px`, `--radius-lg: 17px`
- Основной текст и заголовки: `IBM Plex Sans` (`--font-sans`, локально через `@fontsource/ibm-plex-sans`)
- Моноширинный шрифт и таймеры: `JetBrains Mono` (`--font-mono`, локально через `@fontsource/jetbrains-mono`)
