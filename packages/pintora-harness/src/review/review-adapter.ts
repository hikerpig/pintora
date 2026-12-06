import type { HarnessReviewAdapter, HarnessReviewAdapterName } from './review-contracts'
import { manualReviewPackAdapter } from './adapters/manual-review-pack'
import { noopReviewAdapter } from './adapters/noop'
import { sideBySidePackAdapter } from './adapters/side-by-side-pack'

const ADAPTERS: Record<HarnessReviewAdapterName, HarnessReviewAdapter> = {
  'manual-review-pack': manualReviewPackAdapter,
  'side-by-side-pack': sideBySidePackAdapter,
  noop: noopReviewAdapter,
}

export function resolveHarnessReviewAdapter(name: string): HarnessReviewAdapter {
  const adapter = ADAPTERS[name as HarnessReviewAdapterName]
  if (!adapter) {
    throw new Error(`Unknown harness review adapter: ${name}`)
  }
  return adapter
}
