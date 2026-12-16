import js from '@eslint/js';
import ts from 'typescript-eslint';
import globals from 'globals';
import prettier from 'eslint-config-prettier';
import hooks from 'eslint-plugin-react-hooks';

export default [
  {
    ignores: [
      '**/generated/**',
      '**/bin/**',
      '**/obj/**',
      '**/dist/**',
      '**/node_modules/**',
      '**/.*',
      'apps/infrastructure/**',
      'services/**',
      'output/**',
    ],
  },
  js.configs.recommended,
  {
    languageOptions: { globals: globals.node },
    rules: {
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
    },
  },
  {
    files: ['apps/web/{src,public}/**/*.{js,tsx,ts}', 'tests/e2e/*.cjs'],
    languageOptions: { globals: globals.browser },
  },
  ...ts.configs.recommendedTypeChecked.map((config) => ({ ...config, files: ['**/src/**/*.{ts,tsx}'] })),
  { files: ['**/src/**/*.{ts,tsx}'], languageOptions: { parserOptions: { projectService: true } } },
  {
    files: ['**/*.tsx'],
    plugins: { 'react-hooks': hooks },
    rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'error' },
  },
  prettier,
];
