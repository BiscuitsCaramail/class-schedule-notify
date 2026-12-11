// ตรวจโค้ดด้วย ESLint: npm run lint
// เน้นจับบัคจริง (ตัวแปรที่ไม่ได้ประกาศ/ไม่ได้ใช้, import ขาด) ส่วนรูปแบบการจัดหน้าให้ Prettier ดูแล
const js = require('@eslint/js');
const globals = require('globals');

const sharedRules = {
  'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
  'no-empty': ['error', { allowEmptyCatch: true }],
  eqeqeq: ['error', 'smart'],
  'prefer-const': 'error',
  'no-var': 'error'
};

module.exports = [
  { ignores: ['node_modules/', 'tests/.pgdata/', 'tests/.logs/', 'public/vendor/'] },
  js.configs.recommended,

  // ฝั่ง server + สคริปต์ + ชุดทดสอบ (Node.js, CommonJS)
  {
    files: ['**/*.js'],
    ignores: ['public/**'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'commonjs', globals: { ...globals.node } },
    rules: sharedRules
  },

  // หน้าเว็บ (เบราว์เซอร์, ES modules)
  {
    files: ['public/**/*.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.browser } },
    rules: sharedRules
  }
];
