import { useState } from 'react'
import { adminApi } from '../../services/api.js'
import { useApi } from '../../hooks/useApi.js'
import { usePage } from '../../hooks/usePage.js'
import { useToast } from '../../hooks/useToast.jsx'
import { SkeletonRows } from '../../components/SkeletonCard.jsx'
import Pagination from '../../components/Pagination.jsx'
import ConfirmModal from '../../components/ConfirmModal.jsx'
import { Stat, Table, Td, formatDate } from './AdminLayout.jsx'

// Colleges submitted from the Sign up page. "Added" is read from the API's ALLOWED_EMAIL_DOMAINS
// setting, so a college turns Added by itself once its domain is put there.
export default function AdminColleges() {
  const toast = useToast()
  const [page, setPage] = usePage('')
  const { data, loading, error, refetch } = useApi(() => adminApi.colleges(page), [page])
  const items = data?.items || []
  const [deleting, setDeleting] = useState(null)
  const [busy, setBusy] = useState(false)

  async function confirmDelete() {
    setBusy(true)
    try {
      await adminApi.removeCollege(deleting.id)
      toast('Removed from the list')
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
          <Stat label="Submitted" value={data.total} />
          <Stat label="Waiting" value={data.waiting} />
        </div>
      )}
      <p className="mb-4 text-[13.5px] text-ink-soft">
        Submitted from the Sign up page by people who aren’t verified, so check the domain is really the college’s before adding it.
      </p>

      {loading && <SkeletonRows />}
      {error && <p className="text-[14px] text-coral">{error.message}</p>}

      {!loading && !error && (
        <Table head={['College', 'Email domain', 'Status', 'Times asked', 'Last asked', '']}>
          {items.map((c) => (
            <tr key={c.id}>
              <Td><p className="max-w-[320px] break-words font-semibold">{c.college}</p></Td>
              <Td className="break-all">{c.domain}</Td>
              <Td>
                {c.added
                  ? <span className="badge bg-leaf/10 text-leaf" title="Its students can sign up">Added</span>
                  : <span className="badge bg-brand-tint text-brand" title="Its students can't sign up yet">Waiting</span>}
              </Td>
              <Td className="tabular-nums">{c.times_asked}</Td>
              <Td className="whitespace-nowrap text-ink-soft">{formatDate(c.last_asked_at)}</Td>
              <Td><button className="btn-danger btn-sm" onClick={() => setDeleting(c)}>Delete</button></Td>
            </tr>
          ))}
          {items.length === 0 && <tr><Td className="text-ink-soft">No colleges submitted yet.</Td></tr>}
        </Table>
      )}

      {!loading && !error && data?.pages > 1 && (
        <Pagination page={data.page} pages={data.pages} total={data.total} pageSize={data.page_size} onChange={setPage} noun="colleges" />
      )}

      <ConfirmModal
        open={Boolean(deleting)}
        busy={busy}
        danger
        title="Remove from the list?"
        confirmLabel="Delete"
        busyLabel="Deleting…"
        onConfirm={confirmDelete}
        onClose={() => setDeleting(null)}
      >
        {deleting && (
          <p>
            <strong className="break-words text-ink">{deleting.college}</strong> ({deleting.domain}) will be removed from this list.
            This doesn’t change who can sign up.
          </p>
        )}
      </ConfirmModal>
    </>
  )
}
