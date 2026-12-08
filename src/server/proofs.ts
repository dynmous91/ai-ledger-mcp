import { getResourceUrl } from './oauth'

const uploadLifetime = 10 * 60
const maxFileBytes = 5 * 1024 * 1024
const maxFormBytes = maxFileBytes + 16 * 1024

export function proofKey(transferId: string) {
  return `transfers/${transferId}`
}

export function proofMetadata(object: R2Object) {
  return {
    file_name: object.customMetadata?.fileName,
    content_type: object.httpMetadata?.contentType,
    size_bytes: object.size,
    uploaded_at: object.uploaded.toISOString(),
  }
}

async function hashToken(token: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function createProofUpload(env: Cloudflare.Env, resource: URL, transferId: string) {
  if (await env.TRANSFER_PROOFS.head(proofKey(transferId))) return null

  const token = crypto.randomUUID()
  const now = Math.floor(Date.now() / 1000)
  const expiresAt = now + uploadLifetime
  await env.DB.batch([
    env.DB.prepare('DELETE FROM proof_uploads WHERE expires_at <= ?').bind(now),
    env.DB.prepare(`
      INSERT INTO proof_uploads (token_hash, transfer_id, expires_at) VALUES (?, ?, ?)
    `).bind(await hashToken(token), transferId, expiresAt),
  ])

  const uploadUrl = new URL('/proof-upload', resource)
  uploadUrl.hash = token
  return { upload_url: uploadUrl.href, expires_at: new Date(expiresAt * 1000).toISOString() }
}

function reply(message: string, status: number) {
  return Response.json({ message }, { status, headers: { 'Cache-Control': 'no-store' } })
}

class UploadTooLarge extends Error {}

async function readForm(request: Request) {
  if (Number(request.headers.get('Content-Length')) > maxFormBytes) throw new UploadTooLarge()
  if (!request.body) throw new Error('Upload body is missing')

  let bytes = 0
  const limited = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      bytes += chunk.byteLength
      if (bytes > maxFormBytes) throw new UploadTooLarge()
      controller.enqueue(chunk)
    },
  }))
  return new Response(limited, {
    headers: { 'Content-Type': request.headers.get('Content-Type') ?? '' },
  }).formData()
}

async function detectContentType(file: File) {
  const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer())
  const startsWith = (signature: number[]) =>
    signature.every((byte, index) => byte === bytes[index])

  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (startsWith([0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (startsWith([0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf'
  return null
}

export async function uploadProof(request: Request, env: Cloudflare.Env) {
  const origin = getResourceUrl(env).origin
  if (new URL(request.url).origin !== origin || request.headers.get('Origin') !== origin) {
    return reply('Buka tautan unggah dari Claude di browser.', 403)
  }

  let form: FormData
  try {
    form = await readForm(request)
  } catch (error) {
    if (error instanceof UploadTooLarge) return reply('Ukuran maksimal file 5 MiB.', 413)
    return reply('Formulir unggahan tidak valid.', 400)
  }

  const token = form.get('token')
  const file = form.get('file')
  if (typeof token !== 'string' || !/^[0-9a-f-]{36}$/.test(token)) {
    return reply('Tautan unggah tidak valid.', 400)
  }
  if (!(file instanceof File) || file.size === 0) return reply('Pilih file bukti transfer.', 400)
  if (file.size > maxFileBytes) return reply('Ukuran maksimal file 5 MiB.', 413)
  const contentType = await detectContentType(file)
  if (!contentType) return reply('Gunakan file PNG, JPEG, atau PDF.', 415)

  const upload = await env.DB.prepare(`
    SELECT transfer_id FROM proof_uploads WHERE token_hash = ? AND expires_at > ?
  `).bind(await hashToken(token), Math.floor(Date.now() / 1000)).first<{ transfer_id: string }>()
  if (!upload) return reply('Tautan tidak valid atau kedaluwarsa. Minta tautan baru dari Claude.', 404)

  const fileName = file.name.replace(/[/\\\u0000-\u001f\u007f]/g, '').trim().slice(0, 160) || 'bukti-transfer'
  const object = await env.TRANSFER_PROOFS.put(proofKey(upload.transfer_id), await file.arrayBuffer(), {
    onlyIf: { etagDoesNotMatch: '*' },
    httpMetadata: { contentType },
    customMetadata: { fileName },
  })
  if (!object) return reply('Bukti transfer sudah tersimpan.', 409)

  return reply('Bukti transfer berhasil disimpan.', 201)
}
