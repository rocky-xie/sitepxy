import { proxy } from '../../lib/proxy.mjs'

export const dynamic = 'force-dynamic'

function handle(request) {
  return proxy(request)
}

export { handle as GET, handle as HEAD, handle as POST, handle as OPTIONS }
