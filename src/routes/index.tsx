import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/')({
  component: Home,
})

function Home() {
  return (
    <main>
      <h1>Akuntasi</h1>
      <p>Hubungkan Claude ke endpoint <code>/mcp</code>, lalu masuk dan beri izin melalui Clerk.</p>
      <p>Untuk mengunggah bukti transfer, buka tautan yang dibuat Claude.</p>
    </main>
  )
}
