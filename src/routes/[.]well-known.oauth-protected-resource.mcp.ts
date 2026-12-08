import { env } from 'cloudflare:workers'
import { createFileRoute } from '@tanstack/react-router'
import { protectedResourceMetadata } from '../server/oauth'

export const Route = createFileRoute('/.well-known/oauth-protected-resource/mcp')({
  server: {
    handlers: {
      GET: () => protectedResourceMetadata(env),
    },
  },
})
