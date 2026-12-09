import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { preview } from 'vite';

async function eventually(check, reason, maxAttempts = 120) {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const result = await check();
      if (result) return result;
    } catch (error) {
      if (!/execution context|target navigated/i.test(error.message)) throw error;
    }
    await delay(50);
  }
  throw new Error(typeof reason === 'function' ? reason() : reason);
}

async function startBrowserOnce() {
  const tempRoot = await realpath(tmpdir());
  const profile = await mkdtemp(join(tempRoot, 'ironforge-audit-chrome-'));
  const executable = process.env.IRONFORGE_CHROME ||
    (process.platform === 'win32' ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' : 'google-chrome');
  const chromeArgs = [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check',
    ...(process.env.CI ? ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--disable-background-networking'] : []),
    'about:blank'
  ];
  const chrome = spawn(executable, chromeArgs, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  let spawnError;
  let exitInfo = '';
  const stderrChunks = [];
  chrome.stderr?.on('data', chunk => {
    if (stderrChunks.length < 32) stderrChunks.push(String(chunk));
  });
  chrome.on('error', error => { spawnError = error; });
  chrome.on('exit', (code, signal) => {
    exitInfo = `code=${code} signal=${signal ?? 'none'}`;
  });

  const cleanup = async () => {
    if (chrome.exitCode === null && chrome.pid) {
      const exited = new Promise(resolve => chrome.once('exit', resolve));
      chrome.kill();
      await Promise.race([exited, delay(1000)]);
    }
    const resolved = await realpath(profile);
    if (dirname(resolved) === tempRoot && basename(resolved).startsWith('ironforge-audit-chrome-')) {
      await rm(resolved, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
    }
  };
  try {
    const endpoint = await eventually(async () => {
      if (spawnError) throw spawnError;
      if (exitInfo) {
        const stderrText = stderrChunks.join('').trim();
        throw new Error(`Chrome exited before DevToolsActivePort (${exitInfo})${stderrText ? `: ${stderrText}` : ''}`);
      }
      return readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => undefined);
    }, () => {
      const stderrText = stderrChunks.join('').trim();
      return `Chrome did not start${stderrText ? `: ${stderrText}` : ''}`;
    }, 600);
    const [port, path] = endpoint.split(/\r?\n/);
    const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', reject, { once: true });
    });
    let id = 0;
    const pending = new Map();
    const errors = [];
    socket.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
      if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
        errors.push(message.params.args.map(arg => arg.value ?? arg.description).join(' '));
      }
      if (pending.has(message.id)) {
        const { resolve, reject, timeout } = pending.get(message.id);
        clearTimeout(timeout);
        pending.delete(message.id);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result);
      }
    });
    const request = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
      const key = ++id;
      const timeout = setTimeout(() => {
        pending.delete(key);
        reject(new Error(`Chrome timed out: ${method}`));
      }, 12000);
      pending.set(key, { resolve, reject, timeout });
      socket.send(JSON.stringify({ id: key, method, params, sessionId }));
    });
    const createPage = async (width, height) => {
      const { targetId } = await request('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await request('Target.attachToTarget', { targetId, flatten: true });
      const command = (method, params) => request(method, params, sessionId);
      await command('Page.enable');
      await command('Runtime.enable');
      await command('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
      const run = async (fn, ...args) => {
        const result = await command('Runtime.evaluate', {
          expression: `(${fn.toString()})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true
        });
        if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
        return result.result.value;
      };
      return {
        command, run, errors,
        navigate: url => command('Page.navigate', { url }),
        waitFor: (fn, ...args) => eventually(() => run(fn, ...args), `Page condition did not match: ${fn}`),
        async click(label, selector = 'button') {
          const point = await eventually(() => run((label, selector) => {
            const dialog = [...document.querySelectorAll('[role="dialog"]')].at(-1);
            const button = Array.from((dialog ?? document).querySelectorAll(selector)).find(node =>
              !node.disabled && node.getClientRects().length &&
              (node.getAttribute('aria-label') === label || node.textContent.trim() === label));
            if (!button) return null;
            button.scrollIntoView({ block: 'center', behavior: 'instant' });
            const { x, y, width, height } = button.getBoundingClientRect();
            const point = { x: x + width / 2, y: y + height / 2 };
            const hit = document.elementFromPoint(point.x, point.y);
            return hit && button.contains(hit) ? point : null;
          }, label, selector), `Control unavailable: ${label}`);
          await command('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
          await command('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
        }
      };
    };
    return { createPage, close: async () => { socket.close(); await cleanup(); } };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

async function startBrowser() {
  try {
    return await startBrowserOnce();
  } catch {
    return await startBrowserOnce();
  }
}

function seedStageOne() {
  if (localStorage.getItem('audit-seeded')) return;
  const now = Date.now();
  const day = 86400000;
  const bench = { id: 'bench-press', name: 'Жим', category: 'Chest', equipment: 'barbell', targetSets: 3,
    minReps: 8, maxReps: 12, currentWeight: 60, weightStep: 2.5, restSeconds: 90, history: [] };
  const plank = { ...bench, id: 'plank', name: 'Планка', category: 'Core', equipment: 'bodyweight', minReps: 0,
    maxReps: 0, weightStep: 0, currentWeight: 0, trackingMode: 'duration', defaultDurationSeconds: 45 };
  const program = { title: 'Проверка цикла', goal: 'strength', daysPerWeek: 5, gymProfile: 'full',
    startedAt: new Date(now - 60 * day).toISOString(), templateIds: ['a', 'b'] };
  const completed = Array.from({ length: 5 }, (_, i) => ({
    id: 'audit-' + i, templateId: i === 4 ? 'a' : 'b', templateName: i === 4 ? 'День A' : 'День B',
    startTime: now - (i + 1) * day - 120000, endTime: now - (i + 1) * day, durationMinutes: 2, totalVolumeKg: 320, totalSets: 4,
    exercises: [
      { exerciseId: bench.id, name: bench.name, category: 'Chest', targetSets: 3, minReps: 4, maxReps: 6, workingWeight: i === 4 ? 60 : 80,
        discomfort: i < 3, discomfortNote: 'Плечо',
        sets: [{ setNumber: 1, weight: i === 4 ? 60 : 80, reps: 4 }] },
      { exerciseId: plank.id, name: plank.name, category: 'Core', targetSets: 3, minReps: 0, maxReps: 0, workingWeight: 0,
        trackingMode: 'duration', sets: [1, 2, 3].map(setNumber => ({ setNumber, weight: 0, reps: 0, rpe: 8, durationSeconds: 45 })) }
    ]
  }));
  localStorage.setItem('ironforge_templates_v1', JSON.stringify([
    { id: 'a', name: 'День A', description: '', exercises: [bench, plank] },
    { id: 'b', name: 'День B', description: '', exercises: [{ ...bench, minReps: 4, maxReps: 6 }] }
  ]));
  localStorage.setItem('ironforge_active_program_v1', JSON.stringify(program));
  localStorage.setItem('ironforge_settings_v1', JSON.stringify({ activeProgram: program, soundEnabled: false, voiceEnabled: false }));
  localStorage.setItem('ironforge_history_v1', JSON.stringify(completed));
  localStorage.setItem('audit-seeded', '1');
}

async function auditScreen(page, width, name) {
  const issues = await page.run(width => {
    const issues = [];
    if (document.documentElement.scrollWidth > width) issues.push('horizontal overflow: ' + document.documentElement.scrollWidth);
    for (const element of document.body.querySelectorAll('*')) {
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const styles = getComputedStyle(element);
      if (styles.visibility === 'hidden' || styles.display === 'none') continue;
      const label = element.getAttribute('aria-label') || element.textContent.trim().slice(0, 60) || element.tagName;
      if (element.tagName === 'BUTTON' && (rect.width < 43.98 || rect.height < 43.98)) {
        issues.push(label + ': ' + rect.width.toFixed(1) + '×' + rect.height.toFixed(1));
      }
      if (styles.backgroundImage.includes('gradient') || /blur\((?!0px\))/.test(styles.filter + ' ' + styles.backdropFilter)) {
        issues.push(label + ': gradient or blur');
      }
    }
    return issues;
  }, width);
  assert.deepEqual(issues, [], `Layout issues in ${name} at ${width}px:\n${issues.join('\n')}`);
}

async function checkStageOne(page, url, width) {
  await page.command('Page.addScriptToEvaluateOnNewDocument', { source: `(${seedStageOne.toString()})()` });
  await page.navigate(url);
  await page.waitFor(() => document.body?.textContent.includes('Следующая тренировка'));
  await auditScreen(page, width, 'home');
  await page.command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await page.command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  assert.equal(await page.run(() =>
    document.activeElement?.getAttribute('aria-label') === 'Настройки' &&
    document.activeElement.matches(':focus-visible') &&
    getComputedStyle(document.activeElement).outlineStyle !== 'none'
  ), true);
  await page.run(() => {
    window.dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: async () => { sessionStorage.setItem('test-install-prompt', 'shown'); },
      userChoice: Promise.resolve({ outcome: 'accepted' })
    }));
  });
  assert.equal(await page.run(() => document.body.textContent.includes('Установка приложения')), false);
  await page.click('Настройки');
  await page.click('Установить');
  assert.equal(await page.run(() => sessionStorage.getItem('test-install-prompt')), 'shown');
  await page.click('Раздельные веса по дням');
  await page.waitFor(() => JSON.parse(localStorage.getItem('ironforge_settings_v1')).separateTemplateWeights === true);
  const dimensions = await page.run(() => {
    const button = document.querySelector('[aria-label="Раздельные веса по дням"]');
    const box = button.getBoundingClientRect();
    return [box.width, box.height];
  });
  assert(dimensions.every(value => value >= 44), String(dimensions));
  await auditScreen(page, width, 'settings');
  await page.click('Закрыть');
  await page.run(() => {
    const select = document.querySelector('[aria-label="День программы"]');
    select.value = 'b';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitFor(() => [...document.querySelectorAll('h2')].some(node => node.textContent === 'День B'));
  await page.run(() => {
    const select = document.querySelector('[aria-label="День программы"]');
    select.value = 'a';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.click('Разминка');
  await page.waitFor(() => Boolean(document.getElementById('mobility-player-title')));
  await page.waitFor(() => {
    const root = document.querySelector('[aria-labelledby="mobility-player-title"]');
    if (!root) return false;
    const img = root.querySelector('img');
    if (img) return img.complete && img.naturalWidth > 0;
    return Boolean(root.querySelector('svg'));
  });
  await auditScreen(page, width, 'mobility player');
  await page.click('Пауза');
  await page.waitFor(() => [...document.querySelectorAll('button')].some(button => button.textContent.trim() === 'Старт'));
  await page.click('Пропустить');
  await page.waitFor(() => document.getElementById('mobility-player-title')?.textContent?.startsWith('2 из '));
  await page.click('Закончить');
  await page.waitFor(() => !document.getElementById('mobility-player-title'));
  await page.click('Начать тренировку');
  assert.equal(await page.run(() => Boolean(document.getElementById('readiness-title'))), false);
  const active = await page.waitFor(() => JSON.parse(localStorage.getItem('ironforge_active_session_v1')));
  assert.equal(active.cycleWeek, 2);
  assert.equal(active.exercises.find(exercise => exercise.exerciseId === 'bench-press').targetWeight, 60);
  assert.equal(active.exercises.find(exercise => exercise.exerciseId === 'plank').defaultDurationSeconds, 50);
  await page.waitFor(() => Boolean(document.querySelector('.session-header .session-finish')));
  await auditScreen(page, width, 'workout');
  await page.click('Завершить', '.session-header .session-finish');
  await page.waitFor(() => Boolean(document.getElementById('empty-workout-title')));
  await auditScreen(page, width, 'empty workout confirmation');
  await page.click('Назад');
  assert.equal(await page.run(() => JSON.parse(localStorage.getItem('ironforge_active_session_v1')).startTime), active.startTime);
  assert.deepEqual(page.errors, []);
}

async function checkStageTwo(page, url, width) {
  await page.run(() => localStorage.removeItem('ironforge_active_session_v1'));
  await page.navigate(url);
  const summary = await page.waitFor(() => [...document.querySelectorAll('summary')]
    .find(node => node.textContent.includes('План, инструменты и журнал'))?.textContent.trim());
  await page.click(summary, 'summary');
  await page.click('Вставить JSON');
  await page.waitFor(() => Boolean(document.querySelector('textarea[aria-label="Ответ ИИ-тренера или JSON-блок"]')));
  const body = JSON.stringify({
    programNote: 'Сохраняй ровный темп',
    exercises: [
      { exerciseId: 'bench-press', heavyWeight: 62.5 },
      { action: 'add', exerciseId: 'db-bench-press', templateId: 'a', sets: 3, reps: '8-10' },
      { action: 'remove', exerciseId: 'plank', templateId: 'a' }
    ]
  });
  await page.run(value => {
    const box = document.querySelector('textarea[aria-label="Ответ ИИ-тренера или JSON-блок"]');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, value);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  }, body);
  await page.waitFor(() => document.body.textContent.includes('Превью изменений (5/5)'));
  await auditScreen(page, width, 'AI preview');
  const readPlan = () => page.run(() => JSON.parse(localStorage.getItem('ironforge_templates_v1')));
  assert.deepEqual((await readPlan())[0].exercises.map(ex => ex.id), ['bench-press', 'plank']);
  await page.click('Применить (5)');
  await page.waitFor(() => document.body.textContent.includes('добавлено: 1'));
  const [updated] = await readPlan();
  assert.deepEqual(updated.exercises.map(ex => ex.id), ['bench-press', 'db-bench-press']);
  assert.equal(updated.exercises[0].heavyWeight, 62.5);
  await page.click('Промт ИИ');
  await page.waitFor(() => [...document.querySelectorAll('textarea')].some(node => node.value.includes('Сохраняй ровный темп')));
  await page.click('Вставить ответ');
  await page.run(() => {
    const settings = JSON.parse(localStorage.getItem('ironforge_settings_v1'));
    localStorage.setItem('ironforge_settings_v1', JSON.stringify({
      ...settings, bodyWeightEntries: [{ date: '2026-12-01', kg: 73 }]
    }));
  });
  await page.click('Отменить применение');
  await page.waitFor(() => document.body.textContent.includes('программа восстановлена'));
  assert.deepEqual((await readPlan())[0].exercises.map(ex => ex.id), ['bench-press', 'plank']);
  assert.equal(await page.run(() => JSON.parse(localStorage.getItem('ironforge_settings_v1')).aiCoachAdvice.length), 0);
  assert.deepEqual(await page.run(() => JSON.parse(localStorage.getItem('ironforge_settings_v1')).bodyWeightEntries), [
    { date: '2026-12-01', kg: 73 }
  ]);
  assert.deepEqual(page.errors, []);
}

async function checkStageThree(page, width) {
  await page.click('Закрыть');
  await page.click('Прогресс');
  await page.waitFor(() => document.getElementById('body-weight-title')?.textContent === 'Вес тела');
  await page.click('Удалить вес за 2026-12-01');
  await page.run(() => {
    const input = document.querySelector('input[aria-label="Вес тела, кг"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '72,5');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.click('Записать вес');
  await page.waitFor(() => Boolean(document.querySelector('[aria-label="График веса тела и среднего за 7 дней"]')));
  await auditScreen(page, width, 'analytics and body weight chart');
  assert.equal(await page.run(() => {
    const chart = document.querySelector('.progress-report [role="img"] path[stroke]');
    if (!chart) return false;
    const swatch = document.createElement('span');
    swatch.style.color = 'var(--accent)';
    document.body.appendChild(swatch);
    const matchesAccent = getComputedStyle(chart).stroke === getComputedStyle(swatch).color;
    swatch.remove();
    return matchesAccent;
  }), true);
  const record = await page.run(() => JSON.parse(localStorage.getItem('ironforge_settings_v1')).bodyWeightEntries[0]);
  assert.equal(record.kg, 72.5);
  assert.equal(await page.run(() => document.getElementById('discomfort-journal-title').parentElement.textContent.includes('Вариант замены')), true);
  await page.click('Удалить вес за ' + record.date);
  await page.waitFor(() => JSON.parse(localStorage.getItem('ironforge_settings_v1')).bodyWeightEntries.length === 0);
  await page.click('Сегодня');
  const summary = await page.waitFor(() => [...document.querySelectorAll('summary')]
    .find(node => node.textContent.includes('План, инструменты и журнал'))?.textContent.trim());
  await page.click(summary, 'summary');
  await page.click('Изменить');
  await page.click('Настройки тяжёлых и лёгких дней');
  await page.waitFor(() => Boolean(document.getElementById('settings-dialog-title')));
  await page.click('Закрыть');
  await page.waitFor(() => !document.getElementById('settings-dialog-title'));
  await page.click('Закрыть');
  await page.waitFor(() => !document.getElementById('program-editor-title'));
  await page.click('Сменить');
  await page.waitFor(() => Boolean(document.getElementById('program-setup-title')));
  const setupSummary = await page.run(() => document.querySelector('[aria-labelledby="program-setup-title"] summary').textContent.trim());
  await page.click(setupSummary, 'summary');
  await page.click('Настройки тяжёлых и лёгких дней');
  await page.waitFor(() => Boolean(document.getElementById('settings-dialog-title')));
  await page.click('Закрыть');
  await page.waitFor(() => !document.getElementById('settings-dialog-title'));
  await page.click('Закрыть');
  await page.waitFor(() => !document.getElementById('program-setup-title'));
  await page.click('Учесть самочувствие');
  const choice = await page.waitFor(() => [...document.querySelectorAll('button')].find(button => button.textContent.includes('В ресурсе'))?.textContent.trim());
  await page.click(choice);
  await page.waitFor(() => document.body.textContent.includes('Цель RPE 8 · RIR 2'));
  assert.deepEqual(page.errors, []);
}

async function checkStageFour(page, width) {
  const active = () => page.run(() => JSON.parse(localStorage.getItem('ironforge_active_session_v1')));
  const initial = await active();
  await page.click('Отметить пробный подход');
  await page.waitFor(() => Boolean(document.querySelector('.rest-timer-compact')));
  assert.equal(await page.run(() => Boolean(document.getElementById('focus-set-title'))), false);
  await auditScreen(page, width, 'compact rest timer');
  const deadline = await page.run(() => Number(sessionStorage.getItem('ironforge_rest_ends_at')));
  assert(deadline > Date.now());

  await page.click('Вес, подход 1', 'input');
  await page.command('Input.insertText', { text: '61,25' });
  await page.click('Развернуть таймер отдыха');
  await page.waitFor(() => Boolean(document.getElementById('rest-timer-title')));
  assert.equal((await active()).exercises[0].sets.find(set => set.type === 'working').weight, 61.25);
  assert.equal(await page.run(() => Number(sessionStorage.getItem('ironforge_rest_ends_at'))), deadline);
  await auditScreen(page, width, 'expanded rest timer');
  await page.click('Свернуть таймер отдыха');
  await page.click('Пропустить отдых');
  assert.equal(await page.run(() => Boolean(document.getElementById('focus-set-title'))), false);

  await page.click('Повторения, подход 1', 'input');
  await page.command('Input.insertText', { text: '9' });
  await page.click('Отметить подход 1');
  await page.waitFor(() => {
    const set = JSON.parse(localStorage.getItem('ironforge_active_session_v1')).exercises[0].sets.find(item => item.type === 'working');
    return set.completed && set.weight === 61.25 && set.reps === 9;
  });
  await page.click('Пропустить отдых');
  await page.click('Снять отметку с подхода 1');
  await page.click('Включить фокус-режим');
  await page.waitFor(() => Boolean(document.getElementById('focus-set-title')));
  await auditScreen(page, width, 'focus');
  const footerIsReachable = await page.run(() =>
    [...document.querySelectorAll('.focus-workout-footer button')].every(button => {
      const {x, y, width, height} = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    }));
  assert.equal(footerIsReachable, true);
  await page.click('Как прошлый подход');
  await page.click('RPE 7');
  await page.click('Ввести Вес · кг вручную');
  await page.run(() => {
    const input = document.querySelector('input[aria-label="Точное значение: Вес · кг"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '62,5');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    if (document.activeElement !== input) throw new Error('Focus input was unexpectedly blurred');
    [...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Подход выполнен').click();
  });
  await page.waitFor(() => {
    const state = JSON.parse(localStorage.getItem('ironforge_active_session_v1'));
    return state.exercises[0].sets.some(set => set.type === 'working' && set.completed && set.weight === 62.5 && set.rpe === 7);
  });
  await page.click('Свернуть тренировку');
  await page.click('История');
  await page.waitFor(() => document.querySelector('.analytics-screen h1')?.textContent === 'История');
  await auditScreen(page, width, 'history with minimized workout');
  await page.click('Прогресс');
  await page.waitFor(() => Boolean(document.getElementById('body-weight-title')));
  await page.run(() => {
    const select = document.querySelector('[aria-label="Упражнение для графика"]');
    select.value = 'plank';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  assert.equal(await page.run(() => document.querySelector('[aria-label="Упражнение для графика"]').value), 'plank');
  await page.click('Настройки');
  await page.click('Вступление в фокус-режиме');
  await page.click('Не спрашивать RPE');
  await page.click('Закрыть');
  await page.click('Активная тренировка · Вернуться');
  await page.click('Пропустить отдых');
  await page.click('Подход выполнен');
  await page.waitFor(() => {
    const state = JSON.parse(localStorage.getItem('ironforge_active_session_v1'));
    return state.exercises[0].sets.filter(set => set.type === 'working' && set.completed).length === 2;
  });
  const resumed = await active();
  assert.equal(resumed.startTime, initial.startTime);
  assert.equal(resumed.exercises[0].sets.filter(set => set.type === 'working' && set.completed)[1].rpe, undefined);
  await page.click('Пропустить отдых');
  await page.click('Закрыть');
  await page.click('Отменить тренировку');
  await page.waitFor(() => Boolean(document.getElementById('confirm-dialog-title')));
  await auditScreen(page, width, 'cancel confirmation');
  await page.click('Продолжить');
  assert.equal((await active()).startTime, initial.startTime);
  assert.deepEqual(page.errors, []);
}

async function checkOfflineAndLegacy(page, width) {
  await page.click('Включить фокус-режим');
  await page.click('Подход выполнен');
  await page.waitFor(() => Boolean(document.querySelector('.rest-timer-compact')));
  const savedWorkout = await page.run(() => JSON.parse(localStorage.getItem('ironforge_active_session_v1')));
  const savedDeadline = await page.run(() => sessionStorage.getItem('ironforge_rest_ends_at'));
  await page.waitFor(async () => Boolean(await navigator.serviceWorker.ready));
  if (!await page.run(() => Boolean(navigator.serviceWorker.controller))) {
    await page.command('Page.reload', {});
    await page.waitFor(() => Boolean(navigator.serviceWorker?.controller));
  }
  await page.command('Network.enable');
  const conditions = { latency: 0, downloadThroughput: -1, uploadThroughput: -1 };
  await page.command('Network.emulateNetworkConditions', { ...conditions, offline: true });
  await page.command('Page.reload', {});
  await page.waitFor(() => !navigator.onLine && Boolean(document.querySelector('.rest-timer-compact')));
  assert.equal(await page.run(async () => (await fetch('./mobility/oLrKqDH.gif')).ok), true);
  assert.deepEqual(await page.run(() => JSON.parse(localStorage.getItem('ironforge_active_session_v1'))), savedWorkout);
  assert.equal(await page.run(() => sessionStorage.getItem('ironforge_rest_ends_at')), savedDeadline);
  await page.click('Пропустить отдых');
  await page.click('Включить фокус-режим');
  await page.waitFor(() => [...document.querySelectorAll('button')].some(button => button.textContent.trim() === 'Интервал выполнен'));
  assert.equal(await page.run(() => document.body.textContent.includes('Готов, начать упражнение')), false);
  await page.click('Свернуть тренировку');
  await page.click('Прогресс');
  await page.waitFor(() => Boolean(document.getElementById('body-weight-title')));
  await auditScreen(page, width, 'offline analytics');
  await page.click('Сегодня');
  await page.waitFor(() => document.querySelector('.home-view-shell h1')?.textContent === 'Сегодня' &&
    Boolean(document.querySelector('.app-navigation [aria-current="page"]')));
  await page.command('Network.emulateNetworkConditions', { ...conditions, offline: false });

  const fixture = await readFile(new URL('../fixtures/pre-audit-v1.2.json', import.meta.url), 'utf8');
  const old = JSON.parse(fixture);
  await page.click('Настройки');
  await page.waitFor(() => Boolean(document.getElementById('settings-dialog-title')));
  await page.run(legacy => {
    const input = [...document.querySelectorAll('[role="dialog"] input[type="file"]')].at(-1);
    const transfer = new DataTransfer();
    transfer.items.add(new File([legacy], 'pre-audit-v1.2.json', { type: 'application/json' }));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, fixture);
  await page.waitFor(() => document.body.textContent.includes('Резервная копия успешно восстановлена'));
  const loads = ({ currentWeight, heavyWeight, lightWeight }) => ({ currentWeight, heavyWeight, lightWeight });
  assert.deepEqual(await page.run(() => JSON.parse(localStorage.getItem('ironforge_history_v1'))), old.history);
  const importedTemplates = await page.run(() => JSON.parse(localStorage.getItem('ironforge_templates_v1')));
  assert.deepEqual(loads(importedTemplates[0].exercises[0]), loads(old.templates[0].exercises[0]));
  await page.click('Закрыть');
  await page.click('Сегодня');
  await page.click('Начать тренировку');
  const started = await page.waitFor(() => JSON.parse(localStorage.getItem('ironforge_active_session_v1')));
  assert.equal(started.dayType, 'heavy');
  assert.equal(started.exercises[0].targetWeight, old.templates[0].exercises[0].heavyWeight);
  const cancelWorkout = async () => {
    await page.click('Закрыть');
    await page.click('Отменить тренировку');
    await page.waitFor(() => Boolean(document.getElementById('confirm-dialog-title')));
    await page.click('Отменить тренировку');
    await page.waitFor(() => !localStorage.getItem('ironforge_active_session_v1'));
  };
  await cancelWorkout();
  await page.click('Лёгкая');
  await page.click('Начать тренировку');
  const light = await page.waitFor(() => JSON.parse(localStorage.getItem('ironforge_active_session_v1')));
  assert.equal(light.dayType, 'light');
  assert.equal(light.exercises[0].targetWeight, old.templates[0].exercises[0].lightWeight);
  await cancelWorkout();
  const summary = await page.waitFor(() => [...document.querySelectorAll('summary')]
    .find(node => node.textContent.includes('План, инструменты и журнал'))?.textContent.trim());
  const expanded = await page.run(() => [...document.querySelectorAll('details')].some(node => node.open && node.firstElementChild.textContent.includes('План, инструменты и журнал')));
  if (!expanded) await page.click(summary, 'summary');
  await page.click('Калибровка в зале');
  await page.waitFor(() => JSON.parse(localStorage.getItem('ironforge_active_session_v1'))?.workoutMode === 'calibration');
  assert.deepEqual(page.errors, []);
}

const server = await preview({ preview: { host: '127.0.0.1', port: 47133, strictPort: true } });
try {
  for (const [width, height] of [[390, 844], [375, 667]]) {
    const label = width + '×' + height;
    const browser = await startBrowser();
    try {
      const page = await browser.createPage(width, height);
      try {
        await checkStageOne(page, 'http://127.0.0.1:47133/', width);
        console.log(`Chrome ${label}: program cycle, separate loads and timed progression passed.`);
        await checkStageTwo(page, 'http://127.0.0.1:47133/', width);
        console.log(`Chrome ${label}: AI preview, add/remove, mode load, note and undo passed.`);
        await checkStageThree(page, width);
        console.log(`Chrome ${label}: weight entry, graph and removal, effort labels, discomfort journal and settings link passed.`);
        await checkStageFour(page, width);
        console.log(`Chrome ${label}: selected day, focus, compact timer, navigation and cancel confirmation passed.`);
        await checkOfflineAndLegacy(page, width);
        console.log(`Chrome ${label}: offline reload with active session and unchanged rest deadline, legacy backup, heavy/light days and calibration passed.`);
      } catch (error) {
        console.error(await page.run(() => document.body?.innerText.slice(0, 1000)), page.errors);
        throw error;
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  await server.close();
}
