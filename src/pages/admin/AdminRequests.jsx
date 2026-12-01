import { useState } from 'react'
import { adminApi, requestsApi } from '../../services/api.js'
import { useApi, useDebounced } from '../../hooks/useApi.js'
import SearchBar from '../../components/SearchBar.jsx'
import { SkeletonRows } from '../../components/SkeletonCard.jsx'
import { Stat, Table, Td, formatDate } from './AdminLayout.jsx'
import Pagination from '../../components/Pagination.jsx'
import { usePage } from '../../hooks/usePage.js'
import { useToast } from '../../hooks/useToast.jsx'
import ConfirmModal from '../../components/ConfirmModal.jsx'

const FILTERS = [
  { value: '', label: 'All' },
  { value: 'open', label: 'Open' },
  { value: 'found', label: 'Found' },
  { value: 'expired', label: 'Expired' },
]

const SORTS = [
  { value: 'newest', label: 'Newest first' },
  { value: 'contacts', label: 'Most contacted' },
]

const STATUS = {
  open: { label: 'Open', tone: 'bg-leaf/10 text-leaf', hint: 'Sellers can see it' },
  found: { label: 'Found', tone: 'bg-brand-tint text-brand', hint: 'The student marked it found' },
  expired: { label: 'Expired', tone: 'bg-line/60 text-ink-faint', hint: 'Older than 30 days: sellers no longer see it' },
}

// Every "Looking for" request: what students want, who asked, and how many sellers replied.
export default function AdminRequests() {
  const toast = useToast()
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('')
  const [sort, setSort] = useState('newest')
  const debouncedQ = useDebounced(q)
  const [page, setPage] = usePage(`${debouncedQ}|${status}|${sort}`) // any change starts from page 1
  const { data, loading, error, refetch } = useApi(
    () => adminApi.requests(debouncedQ, page, status || undefined, sort),
    [debouncedQ, page, status, sort],
  )
  const items = data?.items || []

  function goToPage(p) {
    setPage(p)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const [deleting, setDeleting] = useState(null) // request waiting for "Delete" in the confirm box
  const [busy, setBusy] = useState(false)

  async function confirmDelete() {
    setBusy(true)
    try {
      await requestsApi.remove(deleting.id)
      toast('Request deleted')
      setDeleting(null)
      refetch()
    } catch (err) {
      toast(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {data && (
        <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Requests" value={data.all} />
          <Stat label="Open" value={data.open} />
          <Stat label="Found" value={data.found} />
          <Stat label="Got a reply" value={data.replied} />
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2.5">
        <div className="flex rounded-pill border border-line bg-paper p-1">
          {FILTERS.map((f) => (
            <button
              key={f.label}
              onClick={() => setStatus(f.value)}
              aria-pressed={status === f.value}
              className={`rounded-pill px-4 py-2 text-[13.5px] font-semibold transition ${status === f.value ? 'bg-ink text-white' : 'text-ink-soft'}`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <SearchBar value={q} onChange={setQ} placeholder="Search what students asked for…" />
        <select
          aria-label="Sort requests"
          className="field-input w-auto py-2 text-[13.5px]"
          value={sort}
          onChange={(e) => setSort(e.target.value)}
        >
          {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
      </div>

      {loading && <SkeletonRows />}
      {error && <p className="text-[14px] text-coral">{error.message}</p>}

      {!loading && !error && (
        <Table head={['Looking for', 'Requested by', 'Status', 'Contacted', 'Posted', '']}>
          {items.map((r) => {
            const s = STATUS[r.status] || STATUS.open
            return (
              <tr key={r.id}>
                <Td>
                  <p className="font-semibold">{r.product}</p>
                  {r.description && <p className="mt-0.5 max-w-[340px] break-words text-[12.5px] text-ink-soft">{r.description}</p>}
                </Td>
                <Td>
                  <p className="font-medium">
                    {r.requester.name}
                    {r.requester.suspended && <span className="badge ml-1.5 bg-coral/12 text-coral">Suspended</span>}
                  </p>
                  <p className="break-all text-[12.5px] text-ink-soft">{r.requester.email}</p>
                </Td>
                <Td><span className={`badge ${s.tone}`} title={s.hint}>{s.label}</span></Td>
                <Td className="whitespace-nowrap tabular-nums">
                  <span title="Different sellers who tapped Reply">
                    {r.contacts} {r.contacts === 1 ? 'seller' : 'sellers'}
                  </span>
                </Td>
                <Td className="whitespace-nowrap text-ink-soft">{formatDate(r.created_at)}</Td>
                <Td><button className="btn-danger btn-sm" onClick={() => setDeleting(r)}>Delete</button></Td>
              </tr>
            )
          })}
          {items.length === 0 && (
            <tr><Td className="text-ink-soft">No requests{debouncedQ ? ` match “${debouncedQ}”` : ' here yet'}.</Td></tr>
          )}
        </Table>
      )}

      {!loading && !error && data?.pages > 1 && (
        <Pagination page={data.page} pages={data.pages} total={data.total} pageSize={data.page_size} onChange={goToPage} noun="requests" />
      )}

      <ConfirmModal
        open={Boolean(deleting)}
        busy={busy}
        danger
        title="Delete this request?"
        confirmLabel="Delete"
        busyLabel="Deleting…"
        onConfirm={confirmDelete}
        onClose={() => setDeleting(null)}
      >
        {deleting && (
          <p>
            <strong className="break-words text-ink">{deleting.product}</strong>, posted by {deleting.requester.name}, will be
            deleted for good. Sellers stop seeing it straight away. The student isn't notified.
          </p>
        )}
      </ConfirmModal>
    </>
  )
}
