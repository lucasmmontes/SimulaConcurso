import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'public/**/*', 'node_modules/**/*', 'tests/**/*', 'scripts/**/*', 'app.js', 'services.js']
  },
  firebaseRulesPlugin.configs['flat/recommended']
];
