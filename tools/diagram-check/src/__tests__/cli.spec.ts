import { runCli } from '../cli'

jest.mock('../commands/check', () => ({
  runCheck: jest.fn(async () => ({
    status: 'ok',
    target: 'text',
    total: 2,
    ok: 2,
    suspicious: 0,
    fail: 0,
    cases: [],
    findings: [],
  })),
}))

jest.mock('../commands/compare', () => ({
  runCompare: jest.fn(async () => ({
    status: 'suspicious',
    mode: 'render',
    hasAsciiPreview: true,
    htmlPath: '/tmp/comparison.html',
    artifacts: ['ascii-preview.svg', 'comparison.html'],
  })),
}))

jest.mock('../commands/capture', () => ({
  runCapture: jest.fn(async () => ({
    status: 'ok',
    artifacts: ['browser.png', 'dom.html'],
    renderer: 'svg-preview',
    previewUrl: 'http://localhost:3001/demo/preview/',
  })),
}))

describe('diagram-check CLI', () => {
  const originalExitCode = process.exitCode
  const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {})

  beforeEach(() => {
    process.exitCode = undefined
    logSpy.mockClear()
  })

  afterAll(() => {
    process.exitCode = originalExitCode
    logSpy.mockRestore()
  })

  it('routes check with default zero-DOM text target', async () => {
    const { runCheck } = jest.requireMock('../commands/check') as { runCheck: jest.Mock }
    await runCli(['check', '--suite', 'smoke'])
    expect(runCheck).toHaveBeenCalledWith(expect.objectContaining({ target: 'text', suite: 'smoke' }))
    expect(process.exitCode).toBe(0)
    expect(JSON.parse(logSpy.mock.calls[0][0])).toMatchObject({ status: 'ok', total: 2 })
  })

  it('routes compare and maps suspicious status to exit code 10', async () => {
    const { runCompare } = jest.requireMock('../commands/compare') as { runCompare: jest.Mock }
    await runCli(['compare', '--case', 'er.relationship-spacing-01', '--out-dir', '/tmp/out'])
    expect(runCompare).toHaveBeenCalledWith(
      expect.objectContaining({ caseId: 'er.relationship-spacing-01', outDir: '/tmp/out' }),
    )
    expect(process.exitCode).toBe(10)
  })

  it('routes capture and parses viewport', async () => {
    const { runCapture } = jest.requireMock('../commands/capture') as { runCapture: jest.Mock }
    await runCli(['capture', '--case', 'er.relationship-spacing-01', '--out-dir', '/tmp/cap', '--viewport', '1280x720'])
    expect(runCapture).toHaveBeenCalledWith(
      expect.objectContaining({
        caseId: 'er.relationship-spacing-01',
        outDir: '/tmp/cap',
        viewport: { width: 1280, height: 720 },
      }),
    )
    expect(process.exitCode).toBe(0)
  })
})
