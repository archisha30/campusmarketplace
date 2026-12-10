import { useState } from 'react'
import Modal from './Modal.jsx'
import Icon from './Icon.jsx'
import { collegesApi } from '../services/api.js'

// "Submit your college" on the Sign up page: goes to Admin → Colleges. It doesn't let them
// sign up yet; that starts once the college's domain is approved.
export default function CollegeRequestModal({ onClose, initialDomain = '' }) {
  const [college, setCollege] = useState('')
  const [domain, setDomain] = useState(initialDomain)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await collegesApi.request({ college, domain })
      setSent(true)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  if (sent) {
    return (
      <Modal open onClose={onClose} title="Thanks, we’ve got it">
        <p role="status" className="flex items-start gap-2.5 text-[15px] text-ink-soft">
          <Icon name="circle-check" size={20} className="mt-0.5 shrink-0 text-leaf" />
          <span>We’ll review <strong className="break-words text-ink">{college.trim()}</strong>. Once it’s approved, you can sign up with your college email, so check back soon.</span>
        </p>
        <button type="button" onClick={onClose} className="btn-primary mt-6 w-full" autoFocus>Done</button>
      </Modal>
    )
  }

  return (
    <Modal open onClose={onClose} title="Submit your college">
      <p className="mb-5 text-sm text-ink-soft">Tell us your college and its email domain, and we’ll look at adding it.</p>
      <form onSubmit={submit}>
        <label className="field-label" htmlFor="college-name">College name</label>
        <input id="college-name" type="text" required minLength={3} maxLength={120} autoFocus className="field-input mb-4"
          value={college} onChange={(e) => setCollege(e.target.value)} placeholder="Full name of your college" />

        <label className="field-label" htmlFor="college-domain">College email domain</label>
        <input id="college-domain" type="text" required maxLength={300} inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false}
          aria-describedby="college-domain-hint" className="field-input"
          value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="college.edu.in" />
        <p id="college-domain-hint" className="mt-1.5 text-[12.5px] text-ink-faint">The part after @ in your college email.</p>

        {error && <p role="alert" className="mt-4 text-[13px] text-coral">{error}</p>}
        <div className="mt-6 flex gap-2.5">
          <button type="button" onClick={onClose} className="btn-ghost flex-1" disabled={busy}>Cancel</button>
          <button className="btn-primary flex-1" disabled={busy}>{busy ? 'Sending…' : 'Submit'}</button>
        </div>
      </form>
    </Modal>
  )
}
