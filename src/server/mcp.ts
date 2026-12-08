import { Buffer } from 'node:buffer'
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server'
import type { CallToolResult } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { authenticateMcp, getResourceUrl } from './oauth'
import { createProofUpload, proofKey, proofMetadata } from './proofs'
import { findTransfer, listTransfers, recordTransfer } from './transfers'

const transferIdInput = z.object({ transfer_id: z.uuid() })
const readOnly = { readOnlyHint: true, openWorldHint: false }

function jsonResult(data: object): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(data) }] }
}

function toolError(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true }
}

function createAccountingServer(env: Cloudflare.Env, resource: URL, userId: string) {
  const server = new McpServer({ name: 'akuntasi', version: '0.1.0' })

  server.registerTool('whoami', {
    description: 'Return the ID of the Clerk user who authorized this connection.',
    annotations: readOnly,
  }, () => jsonResult({ user_id: userId }))

  server.registerTool('record_transfer', {
    description: 'Record a bank transfer that already occurred in the signed-in user’s ledger.',
    annotations: { destructiveHint: false, openWorldHint: false, idempotentHint: true },
    inputSchema: z.object({
      request_id: z.string().trim().min(1).max(128).describe(
        'A unique key for this transfer. Reuse the same key when retrying the same record.',
      ),
      amount_idr: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
      recipient: z.string().trim().min(1).max(200),
      transferred_on: z.iso.date().describe('Transfer date in YYYY-MM-DD format.'),
      note: z.string().trim().min(1).max(1000).optional(),
    }),
  }, async input => {
    const transfer = await recordTransfer(env.DB, userId, input)
    return transfer
      ? jsonResult(transfer)
      : toolError('This request_id is already associated with a different transfer.')
  })

  server.registerTool('list_transfers', {
    description: 'List the signed-in user’s most recent transfers by transfer date.',
    annotations: readOnly,
    inputSchema: z.object({ limit: z.number().int().min(1).max(100).optional() }),
  }, async ({ limit }) => {
    return jsonResult({ transfers: await listTransfers(env.DB, userId, limit ?? 20) })
  })

  server.registerTool('get_transfer', {
    description: 'Get a transfer and the status of its proof document.',
    annotations: readOnly,
    inputSchema: transferIdInput,
  }, async ({ transfer_id }) => {
    const transfer = await findTransfer(env.DB, userId, transfer_id)
    if (!transfer) return toolError('Transfer not found.')

    const proof = await env.TRANSFER_PROOFS.head(proofKey(transfer.id))
    return jsonResult({ ...transfer, proof: proof ? proofMetadata(proof) : null })
  })

  server.registerTool('create_proof_upload_link', {
    description: 'Create a 10-minute link to upload one PNG, JPEG, or PDF proof of transfer (up to 5 MiB). Share the returned URL with the user to open in their browser.',
    annotations: { destructiveHint: false, openWorldHint: false },
    inputSchema: transferIdInput,
  }, async ({ transfer_id }) => {
    const transfer = await findTransfer(env.DB, userId, transfer_id)
    if (!transfer) return toolError('Transfer not found.')

    const upload = await createProofUpload(env, resource, transfer.id)
    return upload ? jsonResult(upload) : toolError('A proof document has already been uploaded.')
  })

  server.registerTool('get_transfer_proof', {
    description: 'Read the uploaded proof for a transfer owned by the signed-in user.',
    annotations: readOnly,
    inputSchema: transferIdInput,
  }, async ({ transfer_id }) => {
    const transfer = await findTransfer(env.DB, userId, transfer_id)
    if (!transfer) return toolError('Transfer not found.')

    const proof = await env.TRANSFER_PROOFS.get(proofKey(transfer.id))
    if (!proof) return toolError('No proof document has been uploaded.')
    const mimeType = proof.httpMetadata?.contentType ?? 'application/octet-stream'
    const data = Buffer.from(await proof.arrayBuffer()).toString('base64')
    if (mimeType === 'image/png' || mimeType === 'image/jpeg') {
      return { content: [{ type: 'image', mimeType, data }] }
    }
    return {
      content: [{
        type: 'resource',
        resource: { uri: `akuntasi://transfers/${transfer.id}/proof`, mimeType, blob: data },
      }],
    }
  })

  return server
}

export async function handleMcp(request: Request, env: Cloudflare.Env) {
  const resource = getResourceUrl(env)
  const origin = request.headers.get('Origin')
  if (
    new URL(request.url).origin !== resource.origin ||
    (origin !== null && origin !== resource.origin)
  ) {
    return Response.json({ error: 'Invalid origin.' }, { status: 403 })
  }

  const auth = await authenticateMcp(request, env, resource)
  if (auth instanceof Response) return auth

  const handler = createMcpHandler(
    () => createAccountingServer(env, resource, auth.userId),
    { maxRequestBodySize: 64 * 1024 },
  )
  const response = await handler.fetch(request)
  const headers = new Headers(response.headers)
  headers.set('Cache-Control', 'no-store')
  return new Response(response.body, { status: response.status, headers })
}
