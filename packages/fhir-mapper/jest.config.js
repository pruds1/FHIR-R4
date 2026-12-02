/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  rootDir: 'src',
  testMatch: ['**/*.spec.ts'],
  moduleNameMapper: {
    '^@hl7-fhir/hl7-parser$': '<rootDir>/../../hl7-parser/src/index.ts',
  },
};
