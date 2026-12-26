/** Jest runs pure lib tests in a plain node environment (no RN preset needed). */
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  transform: {
    '^.+\\.(ts|tsx)$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.test.json' }],
  },
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    // M4: run the REAL installed expo fetch converter against our form shape
    '^expo/src/winter/fetch/convertFormData$': '<rootDir>/node_modules/expo/src/winter/fetch/convertFormData.ts',
  },
  // M4: the installed expo fetch converter ships as TypeScript source — let ts-jest transform it
  transformIgnorePatterns: ['node_modules/(?!(expo/src)/)'],
  // N1: screen tests draw the real screens with react-test-renderer — .tsx too.
  testMatch: ['**/*.test.ts', '**/*.test.tsx'],
  clearMocks: true,
};
