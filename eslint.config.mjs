import { FlatCompat } from '@eslint/eslintrc';
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import existing from './.eslintrc.json' with { type: 'json' };

const { root, ignorePatterns, ...config } = existing;
const compat = new FlatCompat({
  baseDirectory: import.meta.dirname,
  recommendedConfig: js.configs.recommended,
});

export default defineConfig([
  { ignores: [...ignorePatterns.map(pattern => `**/${pattern}`), 'scratch/**'] },
  { files: ['**/*.{ts,tsx}'], extends: compat.config(config) },
]);
