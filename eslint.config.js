import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

export default tseslint.config(
  {
    ignores: ['**/dist/**', '**/coverage/**', '**/src/generated/**', '**/dev-dist/**', 'tmp/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // UI text must come from the translation files (src/i18n), never be written in a component.
      // Flags any JSX text containing a letter; punctuation/whitespace-only text is allowed.
      'no-restricted-syntax': [
        'error',
        {
          selector: 'JSXText[value=/\\p{L}/u]',
          message:
            'Hard-coded UI text: use t("...") from react-i18next and add the key to src/i18n.',
        },
        {
          selector:
            'JSXAttribute[name.name=/^(placeholder|title|alt|aria-label)$/] > Literal[value=/\\p{L}/u]',
          message: 'Hard-coded UI text in an attribute: use t("...").',
        },
      ],
    },
  },
  {
    files: ['**/test/**', '**/*.test.ts'],
    rules: { '@typescript-eslint/no-non-null-assertion': 'off' },
  },
);
