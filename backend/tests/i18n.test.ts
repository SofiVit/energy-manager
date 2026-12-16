import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app';
import { EN } from '../src/utils/i18n';
import { createSourceSchema } from '../src/schemas/source.schemas';
import { createDeviceSchema } from '../src/schemas/device.schemas';

test('кожне повідомлення API має англійський переклад', () => {
  const missing: string[] = [];
  for (const file of readdirSync('src', { recursive: true, encoding: 'utf8' })) {
    const path = file.replaceAll('\\', '/');
    // env.ts пише лише в консоль під час запуску, i18n.ts — сам словник
    if (!path.endsWith('.ts') || path === 'config/env.ts' || path === 'utils/i18n.ts') continue;
    for (const line of readFileSync(`src/${path}`, 'utf8').split('\n')) {
      if (line.includes('console.')) continue;
      for (const [, text] of line.matchAll(/'([^'\n]*[А-ЯІЇЄа-яіїє][^'\n]*)'/g)) {
        if (!(text! in EN)) missing.push(`${path}: ${text}`);
      }
    }
  }
  assert.deepEqual(missing, []);
});

test('помилки валідації не повертають англійські тексти zod', () => {
  const results = [
    createSourceSchema.safeParse({ type: 'x' }),
    createSourceSchema.safeParse(undefined),
    createDeviceSchema.safeParse({ title: 'a', power_watts: 5, category_id: '1', preset_id: 1.5 }),
  ];
  for (const r of results) {
    assert.equal(r.success, false);
    for (const issue of r.error!.issues) assert.ok(issue.message in EN, issue.message);
  }
});

test('мова повідомлень: ?lang, Accept-Language, за замовчуванням uk', async () => {
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/nope`;
  const message = async (query = '', headers: Record<string, string> = {}) =>
    ((await (await fetch(base + query, { headers })).json()) as { message: string }).message;
  try {
    assert.equal(await message(), 'Маршрут не знайдено');
    assert.equal(await message('?lang=en'), 'Route not found');
    assert.equal(await message('', { 'Accept-Language': 'en-US' }), 'Route not found');
    assert.equal(await message('?lang=uk', { 'Accept-Language': 'en-US' }), 'Маршрут не знайдено');
  } finally {
    server.close();
  }
});
