import React, { useState, useMemo, useRef, useEffect } from 'react';
import { X, Copy, Check, Share2, Sparkles, AlertCircle, RotateCcw, ShieldAlert } from 'lucide-react';
import type { CompletedWorkout, AppSettings, WorkoutTemplate } from '../types';
import { buildAiReviewReport, buildWeeklyCoachSummary } from '../utils/aiReview';
import {
  buildAiCoachPreview,
  parseAiCoachInput,
  type AiCoachApplyResult,
  type AiCoachPreviewResult
} from '../utils/aiCoachSync';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { cn } from '../utils/cn';

interface AiReviewModalProps {
  isOpen: boolean;
  history: CompletedWorkout[];
  templates?: WorkoutTemplate[];
  settings: AppSettings;
  onClose: () => void;
  onPreviewAiCoach?: (rawReplyText: string) => { preview: AiCoachPreviewResult | null; error: string | null };
  onApplyAiCoach?: (rawReplyText: string, selectedIds?: Set<string>) => AiCoachApplyResult | null;
  onUndoAiCoach?: () => { restored: boolean; remainingBackups: number; summaryLabel?: string };
  aiCoachBackupCount?: number;
  initialMode?: 'ai' | 'weekly' | 'apply';
}

export const AiReviewModal: React.FC<AiReviewModalProps> = ({
  isOpen,
  history,
  templates = [],
  settings,
  onClose,
  onPreviewAiCoach,
  onApplyAiCoach,
  onUndoAiCoach,
  aiCoachBackupCount = 0,
  initialMode = 'ai'
}) => {
  const [viewMode, setViewMode] = useState<'ai' | 'weekly' | 'apply'>(initialMode);
  const [period, setPeriod] = useState<'2w' | '4w' | 'last8'>('2w');
  const [userNote, setUserNote] = useState('');
  const [aiReplyInput, setAiReplyInput] = useState('');
  const [selectedChangeIds, setSelectedChangeIds] = useState<Set<string>>(new Set());
  const [applyStatus, setApplyStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const touchStartY = useRef<number | null>(null);

  const { containerRef, dialogProps } = useDialogA11y({
    isOpen,
    onClose,
    titleId: 'ai-review-title'
  });

  const reportText = useMemo(() => {
    if (viewMode === 'weekly') {
      return buildWeeklyCoachSummary(history, settings, {
        userNote: userNote.trim() ? userNote.trim() : undefined
      });
    }
    return buildAiReviewReport(history, settings, {
      period,
      templates,
      userNote: userNote.trim() ? userNote.trim() : undefined
    });
  }, [history, settings, period, userNote, viewMode, templates]);

  const previewState = useMemo<{ preview: AiCoachPreviewResult | null; error: string | null }>(() => {
    if (viewMode !== 'apply' || !aiReplyInput.trim()) {
      return { preview: null, error: null };
    }
    if (onPreviewAiCoach) {
      return onPreviewAiCoach(aiReplyInput);
    }
    const parsed = parseAiCoachInput(aiReplyInput);
    if (!parsed.payload) {
      return { preview: null, error: parsed.error };
    }
    const preview = buildAiCoachPreview(templates, settings.activeProgram ?? null, parsed.payload, {
      gymProfile: settings.activeProgram?.gymProfile || settings.gymProfile || 'full'
    });
    return { preview, error: null };
  }, [viewMode, aiReplyInput, onPreviewAiCoach, templates, settings.activeProgram, settings.gymProfile]);

  useEffect(() => {
    if (!previewState.preview) {
      setSelectedChangeIds(new Set());
      return;
    }
    setSelectedChangeIds(
      new Set(previewState.preview.items.filter(item => item.status === 'applicable').map(item => item.id))
    );
  }, [previewState.preview]);

  const applicableItems = useMemo(
    () => (previewState.preview ? previewState.preview.items.filter(i => i.status === 'applicable') : []),
    [previewState.preview]
  );

  const selectedApplicableCount = useMemo(
    () => applicableItems.filter(i => selectedChangeIds.has(i.id)).length,
    [applicableItems, selectedChangeIds]
  );

  const toggleChangeId = (id: string) => {
    setSelectedChangeIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleApplyReply = () => {
    if (!onApplyAiCoach) return;
    if (previewState.error || !previewState.preview) {
      setApplyStatus({
        ok: false,
        text: previewState.error || 'Не найден JSON-блок от ИИ. Вставьте весь ответ ИИ с массивом или объектом правок.'
      });
      return;
    }
    if (selectedApplicableCount === 0) {
      setApplyStatus({
        ok: false,
        text: 'Выберите хотя бы одно изменение галочкой перед применением.'
      });
      return;
    }
    const res = onApplyAiCoach(aiReplyInput, selectedChangeIds);
    if (!res) {
      setApplyStatus({
        ok: false,
        text: 'Не удалось сохранить изменения и бэкап для отката.'
      });
      return;
    }
    const parts: string[] = [];
    if (res.commentsCount > 0) parts.push(`комментариев: ${res.commentsCount}`);
    if (res.weightUpdatesCount > 0) parts.push(`весов: ${res.weightUpdatesCount}`);
    if (res.repOrSetUpdatesCount > 0) parts.push(`сетов/повторов: ${res.repOrSetUpdatesCount}`);
    if (res.swappedCount > 0) parts.push(`замен: ${res.swappedCount}`);
    if (res.addedCount) parts.push(`добавлено: ${res.addedCount}`);
    if (res.removedCount) parts.push(`удалено: ${res.removedCount}`);
    if (res.deloadUpdated) parts.push('обновлена разгрузка');
    const skippedSuffix = res.skippedCount > 0 ? ` · пропущено: ${res.skippedCount}` : '';
    setApplyStatus({
      ok: res.appliedCount > 0,
      text: (res.appliedCount === 0 ? 'Выбранные изменения нельзя применить вместе.' :
        parts.length ? `Применено (${parts.join(', ')})` : 'Рекомендации применены к программе') + skippedSuffix
    });
    setAiReplyInput('');
  };

  const handleCancelPreview = () => {
    setAiReplyInput('');
    setSelectedChangeIds(new Set());
    setApplyStatus(null);
  };

  const handleUndoApply = () => {
    if (!onUndoAiCoach) return;
    const outcome = onUndoAiCoach();
    if (!outcome.restored) {
      setApplyStatus({ ok: false, text: 'Нет сохранённых бэкапов для отката.' });
      return;
    }
    setApplyStatus({
      ok: true,
      text: `Применение отменено — программа восстановлена (осталось бэкапов: ${outcome.remainingBackups}).`
    });
  };

  if (!isOpen) return null;

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartY.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartY.current != null) {
      const deltaY = e.changedTouches[0].clientY - touchStartY.current;
      // Swipe down gesture to dismiss
      if (deltaY > 80) {
        onClose();
      }
      touchStartY.current = null;
    }
  };

  const handleCopy = async () => {
    let success = false;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(reportText);
        success = true;
      } catch (err) {
        console.warn('navigator.clipboard.writeText failed, using fallback', err);
      }
    }

    // Fallback via select + execCommand for iOS Safari PWA limitations
    if (!success && textareaRef.current) {
      try {
        textareaRef.current.focus();
        textareaRef.current.select();
        textareaRef.current.setSelectionRange(0, reportText.length);
        const res = document.execCommand('copy');
        if (res) success = true;
      } catch (err) {
        console.error('execCommand copy fallback failed', err);
      }
    }

    if (success) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    }
  };

  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleShare = async () => {
    if (!canShare) return;
    try {
      await navigator.share({
        title: 'Разбор тренировок IronForge для ИИ',
        text: reportText
      });
    } catch (err) {
      // User cancelled share or dismissed
      console.log('Share dismissed or not completed', err);
    }
  };

  const charCount = reportText.length;
  const isNearLimit = charCount > 11500;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-forge-base/90 animate-fade-in">
      <div
        ref={containerRef}
        {...dialogProps}
        className="w-full max-w-2xl surface-panel border-2 border-[var(--border-strong)] max-h-[92dvh] sm:max-h-[88dvh] flex flex-col text-forge-text shadow-[var(--shadow-hard-md)] animate-slide-up"
      >
        {/* Swipe drag handle for mobile */}
        <div
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className="pt-3 pb-1 cursor-grab active:cursor-grabbing sm:hidden flex justify-center"
        >
          <div className="w-12 h-1 rounded-sm bg-[var(--border-strong)]" />
        </div>

        {/* Header */}
        <div
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className="p-4 sm:p-5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded bg-[var(--accent-surface)] border border-accent flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-accent" strokeWidth={1.75} />
            </div>
            <div className="min-w-0">
              <h2 id="ai-review-title" className="font-display text-lg sm:text-xl font-bold uppercase text-forge-text truncate">
                Разбор тренировок для ИИ
              </h2>
              <p className="text-xs text-muted truncate">
                Скопируйте отчёт и вставьте в любой чат с ИИ (ChatGPT, Claude, Gemini)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] text-muted hover:text-forge-text shrink-0"
          >
            <X className="w-5 h-5" strokeWidth={1.75} />
          </button>
        </div>

        {/* Content body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Mode switcher */}
          <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Режим ИИ-тренера">
            {(
              [
                { id: 'ai', label: 'Промт ИИ' },
                { id: 'weekly', label: 'Итог недели' },
                ...(onApplyAiCoach ? [{ id: 'apply', label: 'Вставить ответ' }] : [])
              ] as const
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                aria-pressed={viewMode === tab.id}
                onClick={() => setViewMode(tab.id as 'ai' | 'weekly' | 'apply')}
                className={cn(
                  'min-h-[44px] px-2 py-2 rounded text-xs font-bold border transition-colors',
                  viewMode === tab.id
                    ? 'btn-accent'
                    : 'bg-[var(--bg-surface-inset)] text-muted border-[var(--border-subtle)] hover:text-forge-text'
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {viewMode === 'apply' && onApplyAiCoach ? (
            <div className="space-y-3">
              <p className="text-xs text-forge-secondary leading-relaxed">
                Вставьте ответ ИИ-тренера целиком (включая блок <code className="font-mono text-forge-text">json</code> в конце). Перед применением появится превью правок — история тренировок и ваши личные заметки не перезаписываются.
              </p>
              <textarea
                rows={6}
                aria-label="Ответ ИИ-тренера или JSON-блок"
                value={aiReplyInput}
                onChange={e => {
                  setAiReplyInput(e.target.value);
                  if (applyStatus) setApplyStatus(null);
                }}
                placeholder={'Вставьте ответ ИИ или JSON-блок:\n[{"exerciseId":"bench-press","suggestedWeightKg":82.5,"comment":"Держи 2 повт. в запасе"}]'}
                className="w-full font-mono text-xs leading-relaxed bg-[var(--bg-surface-inset)] border border-[var(--border-strong)] focus:border-accent rounded p-3 text-forge-text placeholder:text-muted resize-none"
              />

              {previewState.error && (
                <div
                  role="alert"
                  className="p-3 rounded border border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-text)] text-xs font-semibold flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden="true" />
                  <span>{previewState.error}</span>
                </div>
              )}

              {previewState.preview && (
                <div className="space-y-2.5 border border-[var(--border-strong)] rounded bg-[var(--bg-surface-inset)] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border-subtle)]">
                    <span className="text-xs font-bold uppercase tracking-wider text-forge-text font-mono tabular-nums">
                      Превью изменений ({selectedApplicableCount}/{previewState.preview.applicableCount})
                    </span>
                    {previewState.preview.skippedCount > 0 && (
                      <span className="text-[11px] font-semibold text-[var(--warning-text)] font-mono tabular-nums">
                        Пропущено: {previewState.preview.skippedCount}
                      </span>
                    )}
                  </div>

                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {previewState.preview.items.map(item => {
                      const isApplicable = item.status === 'applicable';
                      const checked = isApplicable && selectedChangeIds.has(item.id);
                      if (!isApplicable) {
                        return (
                          <div
                            key={item.id}
                            className="p-2.5 rounded border border-[var(--border-subtle)] rail-warning bg-[var(--bg-surface)] text-xs space-y-1"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="font-bold text-forge-text">
                                {item.exerciseName}: <span className="text-muted font-normal">{item.fieldLabel}</span>
                              </span>
                              <span className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] border border-[var(--warning-border)] bg-[var(--warning-bg)] text-[var(--warning-text)] text-[11px] font-bold uppercase">
                                <ShieldAlert className="w-3 h-3" strokeWidth={2} aria-hidden="true" />
                                Пропущено
                              </span>
                            </div>
                            <p className="font-mono text-[11px] text-muted tabular-nums">
                              {item.beforeLabel} → {item.afterLabel}
                            </p>
                            <p className="text-[11px] text-[var(--warning-text)]">
                              Пропущено: {item.skipReason}
                            </p>
                          </div>
                        );
                      }

                      return (
                        <label
                          key={item.id}
                          className={cn(
                            'min-h-[44px] flex items-start gap-2.5 p-2.5 rounded border cursor-pointer transition-colors text-xs',
                            checked
                              ? 'border-accent rail-accent bg-[var(--bg-surface)]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-surface-inset)]'
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleChangeId(item.id)}
                            className="mt-1 h-4 w-4 accent-[#FF5A1F] shrink-0 cursor-pointer"
                          />
                          <div className="flex-1 min-w-0 space-y-0.5">
                            <div className={cn('font-bold', checked ? 'text-forge-text' : 'text-forge-secondary')}>
                              {item.exerciseName}: <span className="text-muted font-normal">{item.fieldLabel}</span>
                            </div>
                            <div className="font-mono text-[11px] tabular-nums break-words">
                              <span className="text-muted">{item.beforeLabel}</span>
                              <span className="mx-1.5 text-muted">→</span>
                              <span className={cn('font-semibold', checked ? 'text-accent' : 'text-forge-secondary')}>{item.afterLabel}</span>
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      disabled={selectedApplicableCount === 0}
                      onClick={handleApplyReply}
                      className="flex-1 min-h-[48px] px-4 btn-accent font-bold text-sm"
                    >
                      Применить{selectedApplicableCount > 0 ? ` (${selectedApplicableCount})` : ''}
                    </button>
                    <button
                      type="button"
                      onClick={handleCancelPreview}
                      className="min-h-[48px] px-4 btn-secondary text-sm text-forge-secondary"
                    >
                      Отмена
                    </button>
                  </div>
                </div>
              )}

              {applyStatus && (
                <p
                  role="status"
                  className={cn(
                    'p-3 rounded border text-xs font-semibold',
                    applyStatus.ok
                      ? 'bg-[var(--accent-surface)] border-accent text-accent'
                      : 'bg-[var(--danger-bg)] border-[var(--danger-border)] text-[var(--danger-text)]'
                  )}
                >
                  {applyStatus.text}
                </p>
              )}

              {onUndoAiCoach && aiCoachBackupCount > 0 && (
                <div className="flex items-center justify-between gap-2 p-2.5 rounded border border-[var(--border-strong)] bg-[var(--bg-surface-inset)]">
                  <span className="text-[11px] text-muted font-mono tabular-nums">
                    {`Автобэкапов сохранено: ${aiCoachBackupCount}`}
                  </span>
                  <button
                    type="button"
                    onClick={handleUndoApply}
                    className="min-h-[44px] px-3 btn-secondary text-xs inline-flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-accent" strokeWidth={2} aria-hidden="true" />
                    <span>Отменить применение</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
          {/* Period selector */}
          {viewMode === 'ai' && (
          <div className="space-y-1.5">
            <span id="ai-period-label" className="forge-section-label block">
              Период анализа
            </span>
            <div role="group" aria-labelledby="ai-period-label" className="grid grid-cols-3 gap-2">
              <button
                type="button"
                aria-pressed={period === '2w'}
                onClick={() => setPeriod('2w')}
                className={cn(
                  'min-h-[48px] px-3 py-2 rounded text-xs sm:text-sm font-bold border transition-colors flex items-center justify-center text-center',
                  period === '2w'
                    ? 'btn-accent'
                    : 'bg-[var(--bg-surface-inset)] text-muted border-[var(--border-subtle)] hover:text-forge-text'
                )}
              >
                2 недели
              </button>
              <button
                type="button"
                aria-pressed={period === '4w'}
                onClick={() => setPeriod('4w')}
                className={cn(
                  'min-h-[48px] px-3 py-2 rounded text-xs sm:text-sm font-bold border transition-colors flex items-center justify-center text-center',
                  period === '4w'
                    ? 'btn-accent'
                    : 'bg-[var(--bg-surface-inset)] text-muted border-[var(--border-subtle)] hover:text-forge-text'
                )}
              >
                4 недели
              </button>
              <button
                type="button"
                aria-pressed={period === 'last8'}
                onClick={() => setPeriod('last8')}
                className={cn(
                  'min-h-[48px] px-3 py-2 rounded text-xs sm:text-sm font-bold border transition-colors flex items-center justify-center text-center',
                  period === 'last8'
                    ? 'btn-accent'
                    : 'bg-[var(--bg-surface-inset)] text-muted border-[var(--border-subtle)] hover:text-forge-text'
                )}
              >
                Последние 8
              </button>
            </div>
          </div>
          )}

          {/* User note optional input */}
          <div className="space-y-1.5">
            <label htmlFor="ai-review-note" className="text-xs font-bold uppercase tracking-wider text-muted flex items-center justify-between">
              <span>О чём спросить, что беспокоит</span>
              <span className="text-muted font-normal lowercase">(необязательно)</span>
            </label>
            <textarea
              id="ai-review-note"
              rows={2}
              value={userNote}
              onChange={e => setUserNote(e.target.value)}
              placeholder="Например: «Болит правое плечо при жиме лёжа», «Хочу добавить подтягивания», «Чувствую сильную усталость»..."
              className="w-full bg-[var(--bg-surface-inset)] border border-[var(--border-strong)] focus:border-accent rounded p-3 text-xs sm:text-sm text-forge-text placeholder:text-muted resize-none"
            />
          </div>

          {/* Text preview with character counter */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="ai-report-preview" className="font-bold uppercase tracking-wider text-muted">
                {viewMode === 'weekly' ? 'Короткий отчёт за неделю' : 'Превью итогового текста для ИИ'}
              </label>
              <span className={cn('font-mono font-medium tabular-nums', isNearLimit ? 'text-[var(--warning-text)]' : 'text-muted')}>
                {charCount.toLocaleString('ru-RU')} / 12 000 символов
              </span>
            </div>

            <div className="relative">
              <textarea
                id="ai-report-preview"
                ref={textareaRef}
                readOnly
                value={reportText}
                rows={7}
                className="w-full font-mono text-xs leading-relaxed bg-[var(--bg-surface-inset)] border border-[var(--border-subtle)] rounded p-3 text-[var(--text-secondary)] select-all resize-none"
              />
            </div>
          </div>

          {history.length < 2 && viewMode === 'ai' && (
            <div className="p-3 rounded bg-[var(--warning-bg)] border border-[var(--warning-border)] text-xs text-[var(--warning-text)] flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.75} />
              <span>
                В истории пока мало данных. Рекомендуется накопить хотя бы 2–3 тренировки для более точного анализа прогресса.
              </span>
            </div>
          )}
            </>
          )}
        </div>

        {/* Action Footer */}
        <div className="p-4 sm:p-5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-wrap sm:flex-nowrap items-center gap-3">
          {viewMode !== 'apply' && (
            <>
              <button
                type="button"
                onClick={handleCopy}
                className={cn(
                  'min-h-[48px] flex-1 px-4 py-3 font-bold text-sm flex items-center justify-center gap-2',
                  copied
                    ? 'rounded bg-[var(--accent-surface)] text-accent border-2 border-accent'
                    : 'btn-accent'
                )}
              >
                {copied ? (
                  <>
                    <Check className="w-5 h-5" strokeWidth={2} />
                    <span>Скопировано в буфер!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-5 h-5" strokeWidth={1.75} />
                    <span>Скопировать отчёт</span>
                  </>
                )}
              </button>

              {canShare && (
                <button
                  type="button"
                  onClick={handleShare}
                  className="min-h-[48px] px-4 py-3 rounded font-bold text-sm bg-[var(--bg-surface-elevated)] text-forge-text border border-[var(--border-strong)] flex items-center justify-center gap-2"
                >
                  <Share2 className="w-5 h-5 text-muted" strokeWidth={1.75} />
                  <span>Поделиться</span>
                </button>
              )}
            </>
          )}

          <button
            type="button"
            onClick={onClose}
            className={cn(
              'min-h-[48px] px-4 py-3 rounded font-bold text-sm bg-[var(--bg-surface-inset)] border border-[var(--border-subtle)] text-muted hover:text-forge-text',
              viewMode === 'apply' && 'ml-auto'
            )}
          >
            Закрыть
          </button>
        </div>
      </div>
    </div>
  );
};
