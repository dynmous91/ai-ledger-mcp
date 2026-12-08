import { env } from 'cloudflare:workers'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import type { SubmitEvent } from 'react'
import { uploadProof } from '../server/proofs'

export const Route = createFileRoute('/proof-upload')({
  head: () => ({ meta: [{ title: 'Unggah bukti transfer | Akuntasi' }] }),
  server: {
    handlers: {
      POST: ({ request }) => uploadProof(request, env),
    },
  },
  component: ProofUpload,
})

function ProofUpload() {
  const [pending, setPending] = useState(false)
  const [saved, setSaved] = useState(false)
  const [message, setMessage] = useState('')

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const token = window.location.hash.slice(1)
    if (!token) {
      setMessage('Buka tautan unggah yang diberikan Claude.')
      return
    }

    const body = new FormData(event.currentTarget)
    body.set('token', token)
    setPending(true)
    setMessage('')
    try {
      const response = await fetch('/proof-upload', { method: 'POST', body })
      const result = await response.json() as { message: string }
      setMessage(result.message)
      if (response.ok) {
        setSaved(true)
        window.history.replaceState(window.history.state, '', window.location.pathname)
      }
    } catch {
      setMessage('Unggahan gagal. Silakan coba lagi.')
    } finally {
      setPending(false)
    }
  }

  return (
    <main>
      <h1>Unggah bukti transfer</h1>
      {!saved && (
        <form onSubmit={submit} method="post" encType="multipart/form-data">
          <p><label htmlFor="file">Pilih file PNG, JPEG, atau PDF (maksimal 5 MiB)</label></p>
          <p><input id="file" name="file" type="file" accept="image/png,image/jpeg,application/pdf" required /></p>
          <button type="submit" disabled={pending}>{pending ? 'Mengunggah…' : 'Unggah bukti'}</button>
        </form>
      )}
      <p role="status">{message}</p>
    </main>
  )
}
