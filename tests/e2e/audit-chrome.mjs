import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { preview } from 'vite';

async function eventually(check, reason) {
  for (let attempt = 0; attempt < 120; attempt++) {
    const result = await check();
    if (result) return result;
    await delay(50);
  }
  throw new Error(reason);
}

async function startBrowser() {
  const tempRoot = await realpath(tmpdir());
  const profile = await mkdtemp(join(tempRoot, 'ironforge-audit-chrome-'));
  const executable = process.env.IRONFORGE_CHROME ||
    (process.platform === 'win32' ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' : 'google-chrome');
  const chrome = spawn(executable, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', 'about:blank'
  ], { windowsHide: true, stdio: 'ignore' });
  let spawnError;
  chrome.on('error', error => { spawnError = error; });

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
      return readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => undefined);
    }, 'Chrome did not start');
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
  localStorage.setItem('ironforge_settings_v1', JSON.stringify({ activeProgram: program, focusModeDefault: false, soundEnabled: false, voiceEnabled: false }));
  localStorage.setItem('ironforge_history_v1', JSON.stringify(completed));
  localStorage.setItem('audit-seeded', '1');
}

async function checkStageOne(page, url) {
  await page.command('Page.addScriptToEvaluateOnNewDocument', { source: `(${seedStageOne.toString()})()` });
  await page.navigate(url);
  await page.waitFor(() => document.body?.textContent.includes('Следующая тренировка'));
  assert.equal(await page.run(() => document.documentElement.scrollWidth), 390);
  await page.click('Ещё');
  await page.click('Раздельные веса по дням');
  await page.waitFor(() => JSON.parse(localStorage.getItem('ironforge_settings_v1')).separateTemplateWeights === true);
  const dimensions = await page.run(() => {
    const button = document.querySelector('[aria-label="Раздельные веса по дням"]');
    const box = button.getBoundingClientRect();
    return [box.width, box.height];
  });
  assert(dimensions.every(value => value >= 44), String(dimensions));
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
  await page.click('Начать тренировку');
  await page.waitFor(() => Boolean(document.getElementById('readiness-title')));
  const choice = await page.run(() => [...document.querySelectorAll('button')].find(button => button.textContent.includes('В ресурсе')).textContent.trim());
  await page.click(choice);
  const active = await page.waitFor(() => JSON.parse(localStorage.getItem('ironforge_active_session_v1')));
  assert.equal(active.cycleWeek, 2);
  assert.equal(active.exercises.find(exercise => exercise.exerciseId === 'bench-press').targetWeight, 60);
  assert.equal(active.exercises.find(exercise => exercise.exerciseId === 'plank').defaultDurationSeconds, 50);
  assert.deepEqual(page.errors, []);
}

async function checkStageTwo(page, url) {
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
  await page.click('Отменить применение');
  await page.waitFor(() => document.body.textContent.includes('программа восстановлена'));
  assert.deepEqual((await readPlan())[0].exercises.map(ex => ex.id), ['bench-press', 'plank']);
  assert.equal(await page.run(() => JSON.parse(localStorage.getItem('ironforge_settings_v1')).aiCoachAdvice.length), 0);
  assert.deepEqual(page.errors, []);
}

async function checkStageThree(page) {
  await page.click('Закрыть');
  await page.click('Аналитика');
  await page.waitFor(() => document.getElementById('body-weight-title')?.textContent === 'Вес тела');
  await page.run(() => {
    const input = document.querySelector('input[aria-label="Вес тела, кг"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '72,5');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.click('Записать вес');
  await page.waitFor(() => Boolean(document.querySelector('[aria-label="График веса тела и среднего за 7 дней"]')));
  const record = await page.run(() => JSON.parse(localStorage.getItem('ironforge_settings_v1')).bodyWeightEntries[0]);
  assert.equal(record.kg, 72.5);
  assert.equal(await page.run(() => document.getElementById('discomfort-journal-title').parentElement.textContent.includes('Вариант замены')), true);
  await page.click('Удалить вес за ' + record.date);
  await page.waitFor(() => JSON.parse(localStorage.getItem('ironforge_settings_v1')).bodyWeightEntries.length === 0);
  await page.click('Главная');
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
  await page.click('Начать тренировку');
  const choice = await page.waitFor(() => [...document.querySelectorAll('button')].find(button => button.textContent.includes('В ресурсе'))?.textContent.trim());
  await page.click(choice);
  await page.waitFor(() => document.body.textContent.includes('Цель RPE 8 · RIR 2'));
  assert.deepEqual(page.errors, []);
}

async function checkStageFour(page) {
  const active = () => page.run(() => JSON.parse(localStorage.getItem('ironforge_active_session_v1')));
  const initial = await active();
  await page.click('Включить фокус-режим');
  await page.click('Пробный подход выполнен');
  await page.click('Свернуть таймер отдыха');
  await page.waitFor(() => Boolean(document.querySelector('[aria-label="Свёрнутый таймер отдыха"]')));
  const deadline = await page.run(() => Number(sessionStorage.getItem('ironforge_rest_ends_at')));
  assert(deadline > Date.now());
  await page.click('Изменить вес и повторения');
  await page.click('Развернуть таймер отдыха');
  assert.equal(await page.run(() => Number(sessionStorage.getItem('ironforge_rest_ends_at'))), deadline);
  await page.click('Пропустить отдых');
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
  await page.click('Свернуть таймер отдыха');
  await page.click('Свернуть тренировку');
  await page.click('Аналитика');
  await page.waitFor(() => Boolean(document.getElementById('body-weight-title')));
  await page.click('Ещё');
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
  await page.click('Продолжить');
  assert.equal((await active()).startTime, initial.startTime);
  assert.deepEqual(page.errors, []);
}

const server = await preview({ preview: { host: '127.0.0.1', port: 47133, strictPort: true } });
try {
  const browser = await startBrowser();
  try {
    const page = await browser.createPage(390, 844);
    try {
      await checkStageOne(page, 'http://127.0.0.1:47133/');
      console.log('Chrome 390×844: program cycle, separate loads and timed progression passed.');
      await checkStageTwo(page, 'http://127.0.0.1:47133/');
      console.log('Chrome 390×844: AI preview, add/remove, mode load, note and undo passed.');
      await checkStageThree(page);
      console.log('Chrome 390×844: weight entry, graph and removal, effort labels, discomfort journal and settings link passed.');
      await checkStageFour(page);
      console.log('Chrome 390×844: selected day, direct focus input, effort choice, compact timer, navigation and cancel confirmation passed.');
    } catch (error) {
      console.error(await page.run(() => document.body?.innerText.slice(0, 1000)), page.errors);
      throw error;
    }
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
