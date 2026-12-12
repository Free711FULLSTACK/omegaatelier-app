import parser from '@typescript-eslint/parser'
import hooks from 'eslint-plugin-react-hooks'

export default [{
  files: ['**/*.{ts,tsx,mjs}'],
  ignores: ['**/dist/**', '**/node_modules/**'],
  languageOptions: { parser },
  plugins: { 'react-hooks': hooks },
  // Existing dependency exceptions are documented inline next to their effects.
  linterOptions: { reportUnusedDisableDirectives: 'off' },
  rules: {
    'react-hooks/rules-of-hooks': 'error',
    'constructor-super': 'error',
    'no-async-promise-executor': 'error',
    'no-cond-assign': ['error', 'except-parens'],
    'no-constant-binary-expression': 'error',
    'no-debugger': 'error',
    'no-dupe-else-if': 'error',
    'no-duplicate-case': 'error',
    'no-fallthrough': 'error',
    'no-func-assign': 'error',
    'no-invalid-regexp': 'error',
    'no-loss-of-precision': 'error',
    'no-self-assign': 'error',
    'no-unreachable': 'error',
    'no-unsafe-finally': 'error',
    'no-unsafe-optional-chaining': 'error',
    'use-isnan': 'error',
    'valid-typeof': 'error',
  },
}]
