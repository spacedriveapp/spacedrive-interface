import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
	{
		ignores: ['**/node_modules/**', '**/dist/**', '**/generated/**', 'target/**']
	},
	{
		files: [
			'packages/interface/src/**/*.{ts,tsx}',
			'packages/ts-client/src/**/*.{ts,tsx}',
			'apps/tauri/src/**/*.{ts,tsx}',
			'apps/web/src/**/*.{ts,tsx}'
		],
		extends: [tseslint.configs.recommended],
		plugins: {'react-hooks': reactHooks},
		languageOptions: {globals: {...globals.browser}},
		rules: {
			...reactHooks.configs.recommended.rules,
			'react-hooks/rules-of-hooks': 'warn',
			'@typescript-eslint/no-explicit-any': 'off',
			'@typescript-eslint/ban-ts-comment': 'off',
			'@typescript-eslint/no-unsafe-function-type': 'off',
			'@typescript-eslint/no-empty-object-type': 'off',
			'@typescript-eslint/triple-slash-reference': 'off',
			'@typescript-eslint/no-unused-expressions': ['error', {allowShortCircuit: true, allowTernary: true}],
			'@typescript-eslint/no-unused-vars': [
				'error',
				{
					argsIgnorePattern: '^_',
					varsIgnorePattern: '^_',
					destructuredArrayIgnorePattern: '^_',
					caughtErrors: 'none',
					ignoreRestSiblings: true
				}
			]
		}
	}
);
