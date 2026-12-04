/** @type {import('jest').Config} */
module.exports = {
  rootDir: '.',
  testEnvironment: 'node',
  moduleFileExtensions: ['js', 'json', 'ts'],
  testRegex: 'test/.*\\.(spec|e2e-spec)\\.ts$',
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.json', diagnostics: true }] },
  globalSetup: '<rootDir>/test/global-setup.ts',
  globalTeardown: '<rootDir>/test/global-teardown.ts',
  testTimeout: 30000,
  // Встроенный PostgreSQL на Windows иногда оставляет открытыми каналы дочернего процесса, и Jest не завершается
  // (--detectOpenHandles при этом ничего не находит). В CI с внешней БД принудительный выход не включается.
  forceExit: !process.env.TEST_DATABASE_URL,
};
