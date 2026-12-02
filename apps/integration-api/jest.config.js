/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  rootDir: 'src',
  testMatch: ['**/*.spec.ts'],
  testTimeout: 120000,
  moduleNameMapper: {
    '^@hl7-fhir/hl7-parser$': '<rootDir>/../../../packages/hl7-parser/src/index.ts',
    '^@hl7-fhir/fhir-mapper$': '<rootDir>/../../../packages/fhir-mapper/src/index.ts',
    '^@hl7-fhir/shared-types$': '<rootDir>/../../../packages/shared-types/src/index.ts',
  },
};
