import { createClerkClient } from '@clerk/backend'
import { decodeJwt } from '@clerk/backend/jwt'
import { parsePublishableKey } from '@clerk/shared/keys'

export const transfersScope = 'transfers:manage'
export const metadataPath = '/.well-known/oauth-protected-resource/mcp'

type OAuthEnv = Pick<Cloudflare.Env, 'MCP_RESOURCE_URL' | 'CLERK_PUBLISHABLE_KEY' | 'CLERK_SECRET_KEY'>

export function getResourceUrl(env: Pick<OAuthEnv, 'MCP_RESOURCE_URL'>) {
  const resource = URL.parse(env.MCP_RESOURCE_URL)
  const isLoopback = resource?.hostname === 'localhost' || resource?.hostname === '127.0.0.1'
  if (
    !resource ||
    (resource.protocol !== 'https:' && !(isLoopback && resource.protocol === 'http:')) ||
    resource.pathname !== '/mcp' ||
    resource.search || resource.hash || resource.username || resource.password ||
    resource.href !== env.MCP_RESOURCE_URL
  ) {
    throw new Error('MCP_RESOURCE_URL must be the exact HTTPS /mcp URL, or a local HTTP /mcp URL.')
  }
  return resource
}

export function protectedResourceMetadata(env: OAuthEnv) {
  const resource = getResourceUrl(env)
  const clerk = parsePublishableKey(env.CLERK_PUBLISHABLE_KEY)
  if (!clerk) {
    return Response.json({ error: 'Clerk is not configured.' }, { status: 503 })
  }
  return Response.json({
    resource: resource.href,
    resource_name: 'Akuntasi',
    authorization_servers: [`https://${clerk.frontendApi}`],
    bearer_methods_supported: ['header'],
    scopes_supported: [transfersScope],
  })
}

function authorizationRequired(
  resource: URL,
  error?: 'invalid_token' | 'insufficient_scope',
) {
  const metadata = new URL(metadataPath, resource)
  const challenge = [
    `resource_metadata="${metadata.href}"`,
    `scope="${transfersScope}"`,
  ]
  if (error) challenge.push(`error="${error}"`)

  return Response.json(
    { error: error ?? 'authentication_required' },
    {
      status: error === 'insufficient_scope' ? 403 : 401,
      headers: {
        'WWW-Authenticate': `Bearer ${challenge.join(', ')}`,
        'Cache-Control': 'no-store',
      },
    },
  )
}

export async function authenticateMcp(request: Request, env: OAuthEnv, resource: URL) {
  const authorization = request.headers.get('Authorization')
  if (!authorization) return authorizationRequired(resource)
  if (!/^Bearer [A-Za-z0-9._~+\/-]+=*$/i.test(authorization)) {
    return authorizationRequired(resource, 'invalid_token')
  }
  const clerkKey = parsePublishableKey(env.CLERK_PUBLISHABLE_KEY)
  if (!env.CLERK_SECRET_KEY || !clerkKey) {
    return Response.json({ error: 'Clerk is not configured.' }, { status: 503 })
  }

  const clerk = createClerkClient({
    secretKey: env.CLERK_SECRET_KEY,
    publishableKey: env.CLERK_PUBLISHABLE_KEY,
    telemetry: { disabled: true },
  })
  const state = await clerk.authenticateRequest(
    new Request(resource, { headers: { authorization } }),
    { acceptsToken: 'oauth_token', audience: resource.href },
  )
  const auth = state.toAuth()
  if (!auth?.isAuthenticated || !auth.userId) {
    return authorizationRequired(resource, 'invalid_token')
  }
  const token = authorization.slice(7)
  if (token.split('.').length === 3 && decodeJwt(token).payload.iss !== `https://${clerkKey.frontendApi}`) {
    return authorizationRequired(resource, 'invalid_token')
  }
  if (!auth.scopes.includes(transfersScope)) {
    return authorizationRequired(resource, 'insufficient_scope')
  }
  return { userId: auth.userId }
}
