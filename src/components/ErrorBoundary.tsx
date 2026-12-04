import React, { Component, ErrorInfo, ReactNode } from 'react';
import { storageService, buildRawStorageDump } from '../services/storageService';

interface ErrorBoundaryProps {
  children?: ReactNode;
  fallbackError?: Error | null;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  confirmReset: boolean;
  actionError: string | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: !!this.props.fallbackError,
    error: this.props.fallbackError || null,
    confirmReset: false,
    actionError: null
  };

  public static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('ErrorBoundary caught error:', error, errorInfo);
  }

  private handleReload = (): void => {
    if (typeof window !== 'undefined' && window.location) {
      window.location.reload();
    }
  };

  private handleDownloadBackup = (): void => {
    let jsonString = '';
    try {
      jsonString = storageService.exportBackupJson();
    } catch {
      if (typeof localStorage !== 'undefined') {
        jsonString = buildRawStorageDump(localStorage);
      }
    }

    if (!jsonString) return;

    try {
      const blob = new Blob([jsonString], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `ironforge_backup_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.setState({ actionError: null });
    } catch (e) {
      console.error('Failed to trigger backup download:', e);
      this.setState({ actionError: 'Не удалось скачать резервную копию. Проверьте доступ к памяти устройства.' });
    }
  };

  private handleResetConfirm = (): void => {
    try {
      storageService.resetAllData();
      if (typeof window !== 'undefined' && window.location) {
        window.location.reload();
      }
    } catch (e) {
      console.error('Failed to reset data:', e);
      this.setState({ actionError: 'Не удалось сбросить данные приложения.' });
    }
  };

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen min-h-[100dvh] bg-forge-base text-forge-text flex flex-col items-center justify-center p-4">
          <div className="max-w-md w-full surface-panel p-6 space-y-4 text-center border-2 border-[var(--border-strong)]">
            <h1 className="font-display text-2xl font-bold uppercase text-forge-text">
              Что-то пошло не так
            </h1>
            <p className="text-sm text-muted">
              Все данные тренировок сохранены на этом устройстве в безопасности. Перезагрузите страницу или скачайте резервную копию.
            </p>

            {this.state.actionError && (
              <div
                role="alert"
                className="p-3 rounded bg-[var(--danger-bg)] border border-[var(--danger-border)] text-xs text-[var(--danger-text)] text-left"
              >
                {this.state.actionError}
              </div>
            )}

            <div className="space-y-3 pt-2">
              <button
                type="button"
                onClick={this.handleReload}
                className="w-full min-h-[48px] btn-accent font-bold text-sm px-4"
              >
                Перезагрузить
              </button>

              <button
                type="button"
                onClick={this.handleDownloadBackup}
                className="w-full min-h-[48px] rounded bg-[var(--bg-surface-elevated)] hover:border-[var(--border-strong)] text-forge-text font-bold text-sm px-4 border border-[var(--border-subtle)]"
              >
                Скачать резервную копию
              </button>

              {!this.state.confirmReset ? (
                <button
                  type="button"
                  onClick={() => this.setState({ confirmReset: true })}
                  className="w-full min-h-[48px] rounded bg-[var(--danger-bg)] text-[var(--danger-text)] font-bold text-sm px-4 border border-[var(--danger-border)]"
                >
                  Сбросить данные
                </button>
              ) : (
                <div className="p-3 rounded border border-[var(--danger-border)] bg-[var(--danger-bg)] space-y-2">
                  <p className="text-xs text-[var(--danger-text)]">
                    Вы уверены? Это действие удалит все данные тренировок на этом устройстве.
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={this.handleResetConfirm}
                      className="flex-1 min-h-[44px] rounded bg-[var(--danger-border)] text-forge-text font-bold text-xs"
                    >
                      Подтвердить сброс
                    </button>
                    <button
                      type="button"
                      onClick={() => this.setState({ confirmReset: false })}
                      className="flex-1 min-h-[44px] rounded bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] text-forge-text font-bold text-xs"
                    >
                      Отмена
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
