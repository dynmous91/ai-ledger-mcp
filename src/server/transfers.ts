export interface TransferInput {
  request_id: string
  amount_idr: number
  recipient: string
  transferred_on: string
  note?: string
}

interface Transfer extends Omit<TransferInput, 'request_id' | 'note'> {
  id: string
  note: string | null
  created_at: string
}

const transferFields = 'id, amount_idr, recipient, transferred_on, note, created_at'

export async function recordTransfer(db: D1Database, owner: string, input: TransferInput) {
  const [, result] = await db.batch<Transfer>([
    db.prepare(`
      INSERT INTO transfers (id, owner_id, request_id, amount_idr, recipient, transferred_on, note)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (owner_id, request_id) DO NOTHING
    `).bind(
      crypto.randomUUID(), owner, input.request_id, input.amount_idr,
      input.recipient, input.transferred_on, input.note ?? null,
    ),
    db.prepare(`
      SELECT ${transferFields} FROM transfers WHERE owner_id = ? AND request_id = ?
    `).bind(owner, input.request_id),
  ])
  const [transfer] = result.results
  if (
    transfer.amount_idr !== input.amount_idr ||
    transfer.recipient !== input.recipient ||
    transfer.transferred_on !== input.transferred_on ||
    transfer.note !== (input.note ?? null)
  ) {
    return null
  }
  return transfer
}

export async function listTransfers(db: D1Database, owner: string, limit: number) {
  const { results } = await db.prepare(`
    SELECT ${transferFields} FROM transfers
    WHERE owner_id = ? ORDER BY transferred_on DESC, id DESC LIMIT ?
  `).bind(owner, limit).all<Transfer>()
  return results
}

export function findTransfer(db: D1Database, owner: string, id: string) {
  return db.prepare(`
    SELECT ${transferFields} FROM transfers WHERE owner_id = ? AND id = ?
  `).bind(owner, id).first<Transfer>()
}
