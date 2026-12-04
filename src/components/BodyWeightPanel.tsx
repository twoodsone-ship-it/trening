import { useState } from 'react';
import type { BodyWeightEntry, BodyWeightGoal } from '../types';
import { BODY_WEIGHT_GOALS, bodyWeightTrend, normalizeBodyWeights, parseBodyWeight } from '../utils/bodyWeight';

function todayInput(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

interface BodyWeightPanelProps {
  entries: BodyWeightEntry[];
  goal?: BodyWeightGoal;
  onChange: (entries: BodyWeightEntry[], goal?: BodyWeightGoal) => boolean;
}

export function BodyWeightPanel({ entries, goal, onChange }: BodyWeightPanelProps) {
  const [date, setDate] = useState(todayInput);
  const [kg, setKg] = useState('');
  const [error, setError] = useState('');
  const trend = bodyWeightTrend(entries);
  const range = trend.reduce((range, point) => ({
    min: Math.min(range.min, point.kg, point.averageKg), max: Math.max(range.max, point.kg, point.averageKg)
  }), { min: Infinity, max: -Infinity });
  const start = Date.parse(trend[0]?.date);
  const timeRange = Math.max(1, Date.parse(trend.at(-1)?.date ?? '') - start);
  const x = (point: BodyWeightEntry) => trend.length === 1 ? 160 : 10 + 300 * (Date.parse(point.date) - start) / timeRange;
  const y = (weight: number) => range.min === range.max ? 45 : 78 - 68 * (weight - range.min) / (range.max - range.min);
  const inputStyle = 'min-w-0 w-full min-h-[44px] bg-[var(--bg-surface-inset)] border border-[var(--border-strong)] rounded p-2 text-base';

  const save = (next: BodyWeightEntry[], nextGoal?: BodyWeightGoal) => {
    const saved = onChange(next, nextGoal);
    setError(saved ? '' : 'Не удалось сохранить запись на этом устройстве.');
    return saved;
  };

  return (
    <section className="surface-panel p-4 space-y-3" aria-labelledby="body-weight-title">
      <h2 id="body-weight-title" className="font-bold text-lg text-forge-text">Вес тела</h2>
      <form className="space-y-2" onSubmit={event => {
        event.preventDefault();
        const entry = parseBodyWeight(date, kg);
        if (!entry || date > todayInput()) {
          setError('Введи действительную дату и вес от 20 до 400 кг.');
          return;
        }
        if (save(normalizeBodyWeights([...entries, entry]), goal)) setKg('');
      }}>
        <div className="grid grid-cols-2 gap-2">
          <label className="min-w-0 text-xs text-forge-secondary">Дата
            <input type="date" aria-label="Дата взвешивания" className={inputStyle} value={date} max={todayInput()} onChange={event => setDate(event.target.value)} />
          </label>
          <label className="min-w-0 text-xs text-forge-secondary">Вес, кг
            <input type="text" inputMode="decimal" aria-label="Вес тела, кг" placeholder="Например, 72,5" value={kg} className={inputStyle} onChange={event => setKg(event.target.value)} />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-2 items-end">
          <label className="min-w-0 text-xs text-forge-secondary">Цель
            <select className={inputStyle} value={goal ?? ''} onChange={event => save(entries, (event.target.value || undefined) as BodyWeightGoal | undefined)}>
              <option value="">Не выбрана</option>
              {Object.entries(BODY_WEIGHT_GOALS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <button type="submit" className="btn-accent min-h-[44px] px-2 text-sm font-bold">Записать вес</button>
        </div>
        {error && <p role="alert" className="text-sm text-[var(--danger-text)]">{error}</p>}
      </form>

      {trend.length === 0 ? <p className="text-sm text-muted">Записей пока нет.</p> : (
        <>
          <figure className="surface-inset p-2.5 space-y-1">
            <figcaption className="text-xs text-forge-secondary">Вес, кг · <span className="text-accent">среднее за 7 дней</span></figcaption>
            <svg viewBox="0 0 320 88" role="img" aria-label="График веса тела и среднего за 7 дней" className="w-full">
              <line x1="10" x2="310" y1="78" y2="78" className="stroke-[var(--border-subtle)]" />
              <polyline fill="none" stroke="var(--text-secondary)" strokeWidth="1.5" points={trend.map(p => `${x(p)},${y(p.kg)}`).join(' ')} />
              <polyline fill="none" stroke="var(--accent)" strokeWidth="2" points={trend.map(p => `${x(p)},${y(p.averageKg)}`).join(' ')} />
              {trend.length === 1 && <circle cx="160" cy={y(trend[0].kg)} r="3" className="fill-accent" />}
            </svg>
            <div className="flex justify-between gap-2 text-xs text-muted font-mono">
              <span>{trend[0].date}</span><span>{trend.at(-1)!.averageKg.toLocaleString('ru-RU')} кг</span>
            </div>
          </figure>
          <ul className="divide-y divide-[var(--border-subtle)] max-h-56 overflow-y-auto">
            {[...trend].reverse().map(entry => (
              <li key={entry.date} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-sm">
                <span className="font-mono"><time dateTime={entry.date}>{entry.date}</time> · {entry.kg.toLocaleString('ru-RU')} кг</span>
                <button type="button" className="btn-secondary min-h-[44px] px-2 text-xs" aria-label={`Удалить вес за ${entry.date}`} onClick={() => save(entries.filter(row => row.date !== entry.date), goal)}>Удалить</button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
