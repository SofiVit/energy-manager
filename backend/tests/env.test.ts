import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('production не запускається із секретом із .env.example', () => {
  const run = (secret: string) =>
    spawnSync(process.execPath, ['--import', 'tsx', '-e', "import('./src/config/env.ts')"], {
      env: { ...process.env, NODE_ENV: 'production', CORS_ORIGIN: 'http://localhost:5173', JWT_SECRET: secret },
    }).status;
  assert.notEqual(run('change_this_to_a_secure_32_char_secret_key_in_prod'), 0);
  assert.equal(run('a'.repeat(48)), 0);
});
