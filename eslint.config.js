import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/', 'node_modules/'] },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // The rewrite's DAG rule (docs/architecture/04-rewrite-plan.md §5):
    // production code never imports the frozen oracle — oracle imports are
    // sanctioned in tests only, where the acceptance harness compares
    // against it.
    files: ['src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/oracle/*'],
              message:
                'src/ never imports the oracle (doc 04 §5); oracle comparisons live in tests/.',
            },
          ],
        },
      ],
    },
  },
);
