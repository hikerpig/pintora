const baseConfig = require('../../jest.config.base')

module.exports = {
  ...baseConfig,
  moduleNameMapper: {
    '^@pintora/core$': '<rootDir>/../../packages/pintora-core/src/index.ts',
    '^@pintora/diagrams$': '<rootDir>/../../packages/pintora-diagrams/src/index.ts',
    '^@pintora/renderer$': '<rootDir>/../../packages/pintora-renderer/src/index.ts',
  },
}
