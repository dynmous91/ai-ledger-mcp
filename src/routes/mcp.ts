import { env } from 'cloudflare:workers'
import { createFileRoute } from '@tanstack/react-router'
import { handleMcp } from '../server/mcp'

export const Route = createFileRoute('/mcp')({
  server: {
    handlers: {
      GET: ({ request }) => handleMcp(request, env),
      POST: ({ request }) => handleMcp(request, env),
      DELETE: ({ request }) => handleMcp(request, env),
    },
  },
})
