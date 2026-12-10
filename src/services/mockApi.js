// In-memory stand-in for the FastAPI backend. Every function returns a promise
// with a small delay so the loading and skeleton states are real, not decorative.
// Delete this file once the backend is live; api.js is the only importer.

import * as seed from '../data/sample.js'
import { DESCRIPTION_MAX, NOTE_MAX, SUBJECTS, canonicalSubject, isAllowedDriveUrl } from '../lib/resources.js'

let listings = structuredClone(seed.listings)
let resources = structuredClone(seed.resources)
let reports = structuredClone(seed.reports)
let users = structuredClone(seed.users)
let campuses = structuredClone(seed.campuses)
let nextId = 100

const delay = (value, ms = 350) => new Promise((r) => setTimeout(() => r(structuredClone(value)), ms))

// Same as the API: only paginates when a page is asked for; pages are clamped.
function paged(all, f, defaultSize) {
  if (!f.page) return { items: all, total: all.length, page: null, page_size: null, pages: null }
  const size = Math.min(Math.max(Number(f.page_size) || defaultSize, 1), 60)
  const pages = Math.max(1, Math.ceil(all.length / size))
  const page = Math.min(Math.max(Number(f.page) || 1, 1), pages)
  return { items: all.slice((page - 1) * size, page * size), total: all.length, page, page_size: size, pages }
}

export function getRecommendations({ excludeId, campusId, categoryScores = {}, onlyCategories = [] } = {}) {
  const hasAffinity = Object.keys(categoryScores).length > 0
  let pool = listings.filter((l) => l.status === 'available' && !l.held && l.id !== Number(excludeId))
  if (onlyCategories.length) pool = pool.filter((l) => onlyCategories.includes(l.category))

  const scored = pool.map((l) => {
    let score = categoryScores[l.category] || 0
    if (campusId && l.campus_id === Number(campusId)) score += 0.5 // mild same-campus boost
    score += l.id / 1000 // tiny recency nudge so ties favor newer listings
    return { listing: l, score }
  })

  scored.sort((a, b) => b.score - a.score)

  const items = scored.slice(0, 8).map((s) => s.listing)
  return delay({ items, personalized: hasAffinity }, 300)
}

// A light version of the API's search (core/search.py): every word must start a word in the
// title, description or category, singular or plural. No related words or typo fixes here.
function mockSearchMatch(l, q) {
  const text = ` ${[l.title, l.description, l.category].join(' ').toLowerCase().replace(/[^a-z0-9]+/g, ' ')}`
  const words = q.toLowerCase().match(/[a-z0-9]+/g) || []
  return words.every((w) => text.includes(` ${w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w}`))
}

export function listListings(f = {}) {
  // Sold listings stay visible (after the rest), like the real API.
  let out = [...listings]
  if (f.category && f.category !== 'All') out = out.filter((l) => f.category.split(',').includes(l.category))
  if (f.q) out = out.filter((l) => mockSearchMatch(l, f.q))
  if (f.condition && f.condition !== 'any') out = out.filter((l) => l.condition === f.condition)
  if (f.listing_type && f.listing_type !== 'any') out = out.filter((l) => l.listing_type === f.listing_type)
  if (f.campus_id) out = out.filter((l) => l.campus_id === Number(f.campus_id))
  // "Your Campus": the sample sellers carry campus_id rather than a college, so match on that.
  if (f.scope === 'campus') out = out.filter((l) => l.seller.campus_id === mockViewer()?.campus_id)
  if (f.max_price) out = out.filter((l) => l.price <= Number(f.max_price))
  if (f.min_price) out = out.filter((l) => l.price >= Number(f.min_price))
  if (f.seller_id) out = out.filter((l) => l.seller.id === Number(f.seller_id))
  // The seller's own list carries view/contact counts, like the API (the mock makes some up).
  const own = f.seller_id && sameId(f.seller_id, seed.currentUser.id)
  if (f.status) out = out.filter((l) => l.status === f.status)
  // Expired food and held items leave the marketplace; the seller's own view still shows them.
  const today = new Date().toISOString().slice(0, 10)
  if (!f.seller_id) out = out.filter((l) => (!l.expiry_date || l.expiry_date >= today) && !l.held)

  if (f.sort === 'price_low' || f.sort === 'price_asc') out.sort((a, b) => a.price - b.price)
  else if (f.sort === 'price_high' || f.sort === 'price_desc') out.sort((a, b) => b.price - a.price)
  else out.sort((a, b) => b.id - a.id)
  out.sort((a, b) => (a.status === 'sold') - (b.status === 'sold')) // stable: keeps the order above

  if (own) out = out.map((l) => ({ ...l, views: l.views ?? (l.id * 7) % 23, contacts: l.contacts ?? (l.id * 3) % 4 }))
  return delay(paged(out, f, 24))
}

// Mirrors GET /api/sellers/:id: a student's public page, built from their items.
export function getSellerProfile(id) {
  const today = new Date().toISOString().slice(0, 10)
  const theirs = listings.filter((l) => sameId(l.seller?.id, id))
  const resourcesUp = resources.filter((r) => sameId(r.owner?.id, id) && r.status === 'available' && !r.held)
  const who = theirs[0]?.seller || resourcesUp[0]?.owner || (sameId(seed.currentUser.id, id) ? seed.currentUser : null)
  if (!who) return Promise.reject(mockError('Student not found', 404))
  return delay({
    id: String(who.id), name: who.name, avatar_url: who.avatar_url || null, college: who.campus || null,
    joined_at: '2026-08-01T00:00:00', sold_count: theirs.filter((l) => l.status === 'sold').length,
    listings: theirs.filter((l) => ['available', 'reserved'].includes(l.status) && !l.held && (!l.expiry_date || l.expiry_date >= today)),
    resources: resourcesUp.map((r) => resourceOut(r)),
  })
}

// The landing page's cards. The mock doesn't count views, so it shows the newest items for
// sale, in the API's trimmed-down shape (no seller details for visitors).
export function popularListings() {
  const today = new Date().toISOString().slice(0, 10)
  const items = listings
    .filter((l) => l.status === 'available' && !l.held && (!l.expiry_date || l.expiry_date >= today))
    .sort((a, b) => b.id - a.id)
    .slice(0, 4)
    .map((l) => ({
      id: l.id, title: l.title, category: l.category, listing_type: l.listing_type, price: l.price,
      mrp: l.mrp ?? null, rent_days: l.rent_days ?? null, image: l.images?.[0] || null, art: l.art,
    }))
  return delay(items)
}

export function getListing(id) {
  const found = listings.find((l) => l.id === Number(id))
  return found && canSeeHeld(found, found.seller) ? delay(found) : Promise.reject(new Error('Listing not found'))
}

// Like core/trash.py: an item held for review only opens for its owner and admins.
function canSeeHeld(item, owner) {
  const u = mockViewer()
  return !item.held || Boolean(u && (sameId(owner?.id, u.id) || u.role === 'admin' || u.is_admin))
}

export function createListing(payload, photos = []) {
  if (!photos.length) return Promise.reject(new Error('Add at least one photo of the item'))
  const art = {
    Textbooks: { emoji: '📘', bg: '#F1EAFF' }, 'Lab Gear': { emoji: '📐', bg: '#EAF0FF' },
    Electronics: { emoji: '🔌', bg: '#EAFBF0' }, 'Dorm Essentials': { emoji: '🛏️', bg: '#FFECEA' },
    'Project Kits': { emoji: '🧰', bg: '#FFF3D6' }, Sports: { emoji: '🏸', bg: '#FFF0F5' },
    'Clothing & Event Wear': { emoji: '🧥', bg: '#FFF6E0' },
    'F&B': { emoji: '🍱', bg: '#FFF1E0' },
  }[payload.category] || { emoji: '📦', bg: '#EFEFEC' }

  const item = {
    ...payload,
    images: photos.slice(0, 3).map((f) => URL.createObjectURL(f)),
    id: nextId++,
    status: 'available',
    created_at: new Date().toISOString().slice(0, 10),
    campus_id: seed.currentUser.campus_id,
    seller: { id: seed.currentUser.id, name: seed.currentUser.name, campus: seed.currentUser.campus, verified: true },
    art,
  }
  listings.unshift(item)
  notifyMatchingRequests(item, 'listing', item)
  return delay(item, 500)
}

// Like the API: students whose request from the last 30 days matches a new listing or
// resource hear about it, once each. `fields` has its title, description and category.
function notifyMatchingRequests(item, targetType, fields) {
  const since = Date.now() - 30 * 86400e3
  const told = new Set()
  for (const r of productRequests) {
    if (told.has(r.requester.id) || r.found || new Date(r.created_at).getTime() < since || !mockSearchMatch(fields, r.product)) continue
    pushNotification({
      user_id: r.requester.id, actor: { ...seed.currentUser, email: '', phone: null }, type: 'request_match',
      target_type: targetType, target_id: item.id, target_title: item.title, note: r.product,
    })
    told.add(r.requester.id)
  }
}

export function updateListing(id, payload, photos = []) {
  const added = photos.map((f) => URL.createObjectURL(f))
  listings = listings.map((l) => {
    if (l.id !== Number(id)) return l
    const kept = payload.images ? (l.images || []).filter((u) => payload.images.includes(u)) : l.images || []
    return { ...l, ...payload, images: [...kept, ...added].slice(0, 3) }
  })
  return getListing(id)
}

// Saved listings, like /api/wishlist (one list per mock user).
let wishlist = [] // listing ids, most recently saved first

export function listWishlist() {
  return delay(wishlist.map((id) => listings.find((l) => l.id === id)).filter((l) => l && !l.held), 150)
}

export function saveToWishlist(id) {
  if (!listings.some((l) => l.id === Number(id))) return Promise.reject(new Error('Listing not found'))
  wishlist = [Number(id), ...wishlist.filter((x) => x !== Number(id))]
  return delay(null, 100)
}

export function removeFromWishlist(id) {
  wishlist = wishlist.filter((x) => x !== Number(id))
  return delay(null, 100)
}

// Saved resources, like /api/wishlist/resources.
let savedResources = [] // resource ids, most recently saved first

export function listSavedResources() {
  return delay(savedResources.map((id) => resources.find((r) => r.id === id)).filter((r) => r && !r.held).map((r) => resourceOut(r)), 150)
}

export function saveResource(id) {
  if (!resources.some((r) => r.id === Number(id))) return Promise.reject(mockError('Resource not found', 404))
  savedResources = [Number(id), ...savedResources.filter((x) => x !== Number(id))]
  return delay(null, 100)
}

export function unsaveResource(id) {
  savedResources = savedResources.filter((x) => x !== Number(id))
  return delay(null, 100)
}

export function importWishlist(ids) {
  ids.forEach((id) => { if (listings.some((l) => l.id === Number(id)) && !wishlist.includes(Number(id))) wishlist.push(Number(id)) })
  return listWishlist()
}

export function setListingStatus(id, status) {
  listings = listings.map((l) => (l.id === Number(id) ? { ...l, status } : l))
  if (status === 'sold') seed.currentUser.has_sold = true // stays a seller from now on
  return getListing(id)
}

// Like GET /listings/sold-check: your listings still up a week after posting or the last "No".
const STILL_UP_MS = 7 * 86400e3

export function soldCheckListings() {
  const u = seed.currentUser
  const since = (l) => new Date(l.checked_at || l.created_at).getTime()
  return delay(
    listings
      .filter((l) => sameId(l.seller?.id, u.id) && ['available', 'reserved'].includes(l.status) && Date.now() - since(l) >= STILL_UP_MS)
      .sort((a, b) => since(a) - since(b))
  )
}

export function markStillAvailable(id) {
  listings = listings.map((l) => (l.id === Number(id) ? { ...l, checked_at: new Date().toISOString() } : l))
  return delay(null, 100)
}

// Deleted items wait here for 24 hours so they can be restored, like the real API.
const RESTORE_MS = 24 * 3600e3
let trash = [] // { type: 'listing' | 'resource', item, deleted_at }

function moveToTrash(type, item) {
  trash.unshift({ type, item, deleted_at: Date.now() })
}

function takeFromTrash(type, id) {
  const entry = trash.find((t) => t.type === type && t.item.id === Number(id) && Date.now() - t.deleted_at < RESTORE_MS)
  if (!entry) return null
  trash = trash.filter((t) => t !== entry)
  return entry.item
}

export function listTrash() {
  const u = mockViewer()
  trash = trash.filter((t) => Date.now() - t.deleted_at < RESTORE_MS)
  const art = (t) => (t.type === 'resource' ? { emoji: '📚', bg: '#EEF0FF' } : t.item.art || { emoji: '📦', bg: '#EFEFEC' })
  return delay(trash
    .filter((t) => u && sameId(t.type === 'listing' ? t.item.seller?.id : t.item.owner?.id, u.id))
    .map((t) => ({
      type: t.type, id: t.item.id, title: t.item.title, price: t.item.price,
      image: t.type === 'listing' ? t.item.images?.[0] || null : null, ...art(t),
      deleted_at: new Date(t.deleted_at).toISOString(),
      restore_until: new Date(t.deleted_at + RESTORE_MS).toISOString(),
    })), 150)
}

export function deleteListing(id) {
  const item = listings.find((l) => l.id === Number(id))
  if (item) moveToTrash('listing', item)
  listings = listings.filter((l) => l.id !== Number(id))
  return delay(null)
}

export function restoreListing(id) {
  const item = takeFromTrash('listing', id)
  if (!item) return Promise.reject(new Error("This listing can't be restored any more"))
  listings = [item, ...listings]
  return getListing(id)
}

export function restoreResource(id) {
  const item = takeFromTrash('resource', id)
  if (!item) return Promise.reject(new Error("This resource can't be restored any more"))
  resources = [item, ...resources]
  return delay(null)
}

export function uploadImages(id, files) {
  const urls = files.map((f) => URL.createObjectURL(f))
  listings = listings.map((l) =>
    l.id === Number(id) ? { ...l, images: [...(l.images || []), ...urls].slice(0, 3) } : l
  )
  return getListing(id)
}

// ---------- Resource Hub ----------
// Same response shapes as campusmarket-backend/app/api/routes/resources.py, including the
// access matrix. Preview pages are generated placeholders, not real document pages.

const resourceFiles = new Map() // id -> File uploaded in this session
let resourceAccess = [
  {
    id: 1, resource_id: 1, user_id: 2, status: 'pending', note: 'Paid ₹40 on UPI, ref 4471',
    created_at: new Date(Date.now() - 2 * 3600e3).toISOString(), updated_at: new Date(Date.now() - 2 * 3600e3).toISOString(),
    decided_at: null,
    requester: { id: '2', name: 'Rhea M.', avatar_url: null, verified: true, campus: 'Polaris Campus', phone: null, email: 'rhea@polaris.edu' },
  },
]

const mockViewer = () => (localStorage.getItem('cm_token') ? seed.currentUser : null)
const sameId = (a, b) => String(a) === String(b)
const nowIso = () => new Date().toISOString()

function placeholderPage(r, n, kind) {
  const lines = Array.from({ length: 16 }, (_, i) =>
    `<rect x="40" y="${110 + i * 26}" width="${170 + ((i * 37 + n * 23) % 130)}" height="9" rx="4" fill="#C9CBD3"/>`
  ).join('')
  const title = n === 1 ? `<text x="40" y="70" font-family="sans-serif" font-size="17" font-weight="700" fill="#15181F">${
    r.title.replace(/[<&>]/g, '').slice(0, 34)
  }</text>` : ''
  const body = kind === 'blurred'
    ? `<g filter="url(#b)">${title}${lines}</g>`
    : kind === 'partial'
      ? `${title}<clipPath id="t"><rect width="360" height="255"/></clipPath><clipPath id="l"><rect y="255" width="360" height="255"/></clipPath><g clip-path="url(#t)">${lines}</g><g clip-path="url(#l)" filter="url(#b)">${lines}</g>`
      : `${title}${lines}`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="510" viewBox="0 0 360 510"><defs><filter id="b"><feGaussianBlur stdDeviation="8"/></filter></defs><rect width="360" height="510" fill="#fff"/>${body}<text x="320" y="490" font-family="sans-serif" font-size="11" fill="#8A8F9B">${n}</text></svg>`
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

function previewKinds(r) {
  if (!r.has_file) return []
  const halfBlur = r.copy_type === 'soft' && r.delivery === 'pdf' && r.offer_type === 'sale'
  if (halfBlur && r.page_count === 1) return ['partial']
  return ['sharp', ...Array(Math.max(0, Math.min(r.page_count, 4) - 1)).fill('blurred')]
}

function mockResourceAccess(r, u) {
  const req = u ? resourceAccess.find((a) => a.resource_id === r.id && sameId(a.user_id, u.id)) : null
  const request = req ? { ...req, requester: null } : null
  if (u && sameId(r.owner.id, u.id)) return { full: true, reason: 'owner', can_request: false, request: null }
  if (u?.role === 'admin') return { full: true, reason: 'admin', can_request: false, request: null }
  if (!u) return { full: false, reason: 'guest', can_request: false, request: null }
  if (!u.verified) return { full: false, reason: 'unverified', can_request: false, request: null }
  if (req?.status === 'approved') return { full: true, reason: 'granted', can_request: false, request }
  if (r.status === 'closed') return { full: false, reason: 'closed', can_request: false, request }
  if (r.offer_type === 'free') return { full: true, reason: 'free', can_request: false, request: null }
  return { full: false, reason: 'locked', can_request: !req || req.status === 'denied', request }
}

function resourceOut(r, detail = false) {
  const preview_pages = previewKinds(r).map((kind, i) => ({ url: placeholderPage(r, i + 1, kind), kind }))
  const { phone, email, ...publicOwner } = r.owner
  const out = {
    id: r.id, title: r.title, subject: r.subject, year: r.year, copy_type: r.copy_type,
    offer_type: r.offer_type, price: r.price, description: r.description || null, status: r.status, held: Boolean(r.held),
    delivery: r.delivery || null, pickup_spot: r.pickup_spot || null, has_file: Boolean(r.has_file),
    page_count: r.page_count ?? null, preview_pages, thumbnail_url: preview_pages[0]?.url || null,
    created_at: r.created_at, updated_at: r.updated_at,
    owner: { ...publicOwner, phone: null, email: null },
    access: null, drive_url: null, file_url: null, upi_id: null, pending_requests: null,
  }
  if (!detail) return out
  const u = mockViewer()
  const signedIn = Boolean(u?.verified)
  const access = mockResourceAccess(r, u)
  out.access = access
  if (signedIn) out.owner = { ...publicOwner, phone: phone || null, email: email || null }
  out.upi_id = signedIn ? r.upi_id || null : null
  if (access.full) {
    out.drive_url = r.drive_url || null
    out.file_url = r.has_file ? `/api/resources/${r.id}/file` : null
  }
  if (access.reason === 'owner' || access.reason === 'admin') {
    out.pending_requests = resourceAccess.filter((a) => a.resource_id === r.id && a.status === 'pending').length
  }
  return out
}

function findResource(id) {
  const r = resources.find((x) => x.id === Number(id))
  if (!r || !canSeeHeld(r, r.owner)) throw new Error('Resource not found')
  return r
}

function ownResource(id) {
  const r = findResource(id)
  const u = mockViewer()
  if (!u || (!sameId(r.owner.id, u.id) && u.role !== 'admin')) throw new Error("You don't own this resource")
  return r
}

async function mockPageCount(file) {
  try {
    const text = await file.text()
    return (text.match(/\/Type\s*\/Page(?!s)/g) || []).length || 1
  } catch {
    return 1
  }
}

// Mirrors the backend's form rules so mock mode rejects the same input.
function cleanResourcePayload(p, hasFile) {
  const d = { ...p }
  d.title = (d.title || '').trim()
  d.subject = canonicalSubject(d.subject || '')
  if (!d.title || !d.subject) throw new Error('Title and subject are required')
  if (!(d.description || '').trim()) throw new Error("Add a description: what's covered and how it's organised")
  if ((d.description || '').length > DESCRIPTION_MAX) throw new Error(`Description must be ${DESCRIPTION_MAX} characters or fewer`)
  if (d.offer_type === 'sale') {
    if (!/^\d+$/.test(String(d.price)) || Number(d.price) < 1) throw new Error('A sale needs a whole-rupee price of at least ₹1')
    d.price = Number(d.price)
  } else {
    d.price = 0
  }
  if (d.copy_type === 'soft') {
    d.pickup_spot = null
    if (d.delivery === 'drive') {
      if (!isAllowedDriveUrl(d.drive_url || '')) {
        throw new Error('Drive links must be https and on Google Drive/Docs, OneDrive, SharePoint, Dropbox or Mega')
      }
      if (!hasFile) throw new Error('Drive links need a sample PDF so students can preview it')
    } else {
      d.delivery = 'pdf'
      d.drive_url = null
      if (!hasFile) throw new Error("Upload the PDF you're sharing")
    }
  } else {
    if (!(d.pickup_spot || '').trim()) throw new Error('Hard copies need a pickup spot')
    if (!hasFile) throw new Error('Add a sample PDF (a few scanned pages) so students can see the printed copy')
    d.delivery = null
    d.drive_url = null
  }
  return d
}

export function listResources(f = {}) {
  const u = mockViewer()
  let out = f.mine
    ? resources.filter((r) => u && sameId(r.owner.id, u.id))
    : resources.filter((r) => r.status === 'available' && !r.held)
  if (f.q) {
    const q = f.q.toLowerCase()
    out = out.filter((r) => `${r.title} ${r.subject} ${r.description || ''}`.toLowerCase().includes(q))
  }
  if (f.subject && f.subject !== 'All') out = out.filter((r) => r.subject.toLowerCase() === f.subject.toLowerCase())
  if (['1', '2', '3', '4'].includes(f.year)) out = out.filter((r) => r.year === f.year || r.year === 'any')
  if (['soft', 'hard'].includes(f.copy_type)) out = out.filter((r) => r.copy_type === f.copy_type)
  if (['sale', 'free'].includes(f.offer_type)) out = out.filter((r) => r.offer_type === f.offer_type)

  if (f.sort === 'price_low') out.sort((a, b) => a.price - b.price)
  else if (f.sort === 'price_high') out.sort((a, b) => b.price - a.price)
  else out.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))

  // Your own list carries "requests waiting", like the API.
  const pending = (r) => resourceAccess.filter((a) => a.resource_id === r.id && a.status === 'pending').length
  return delay(paged(out.map((r) => (f.mine ? { ...resourceOut(r), pending_requests: pending(r) } : resourceOut(r))), f, 18))
}

export function recommendedResources({ excludeId, year, subjectScores = {} } = {}) {
  const scores = Object.fromEntries(Object.entries(subjectScores).map(([k, v]) => [k.toLowerCase(), v]))
  const pool = resources
    .filter((r) => r.status === 'available' && !r.held && r.id !== Number(excludeId))
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
  const score = (r) => (scores[r.subject.toLowerCase()] || 0) + (year && r.year === year ? 0.5 : 0)
  const items = [...pool].sort((a, b) => score(b) - score(a)).slice(0, 8).map((r) => resourceOut(r))
  return delay({ items, personalized: Object.keys(scores).length > 0 }, 300)
}

export function resourceFacets() {
  const standard = new Set(SUBJECTS.map((s) => s.toLowerCase()))
  const extra = new Map()
  resources.filter((r) => r.status === 'available').forEach((r) => {
    const key = r.subject.toLowerCase()
    if (!standard.has(key) && !extra.has(key)) extra.set(key, r.subject)
  })
  return delay({ subjects: [...SUBJECTS, ...[...extra.values()].sort((a, b) => a.localeCompare(b))] }, 150)
}

export function getResource(id) {
  try {
    return delay(resourceOut(findResource(id), true))
  } catch (err) {
    return Promise.reject(err)
  }
}

export async function createResource(payload, file) {
  const d = cleanResourcePayload(payload, Boolean(file))
  const u = seed.currentUser
  const item = {
    ...d, id: nextId++, status: 'available', has_file: Boolean(file),
    page_count: file ? await mockPageCount(file) : null, created_at: nowIso(), updated_at: nowIso(),
    owner: { id: u.id, name: u.name, campus: u.campus, verified: true, avatar_url: u.avatar_url || null, phone: u.phone || null, email: u.email },
  }
  if (file) resourceFiles.set(item.id, file)
  resources.unshift(item)
  notifyMatchingRequests(item, 'resource', { ...item, category: item.subject })
  return delay(resourceOut(item, true), 500)
}

export async function updateResource(id, payload, file, removeFile) {
  const r = ownResource(id)
  const keepsFile = r.has_file && !removeFile
  const d = cleanResourcePayload(payload, Boolean(file) || keepsFile)
  Object.assign(r, d, { updated_at: nowIso() })
  if (file) {
    resourceFiles.set(r.id, file)
    r.has_file = true
    r.page_count = await mockPageCount(file)
  } else if (removeFile) {
    resourceFiles.delete(r.id)
    r.has_file = false
    r.page_count = null
  }
  return delay(resourceOut(r, true), 500)
}

export function deleteResource(id) {
  try {
    ownResource(id)
  } catch (err) {
    return Promise.reject(err)
  }
  // Kept in the trash (with its access requests and file) so it can be restored for 24 hours.
  moveToTrash('resource', resources.find((r) => r.id === Number(id)))
  resources = resources.filter((r) => r.id !== Number(id))
  return delay(null)
}

export function setResourceStatus(id, status) {
  try {
    const r = ownResource(id)
    r.status = status
    return delay(resourceOut(r, true))
  } catch (err) {
    return Promise.reject(err)
  }
}

export function requestResourceAccess(id, note) {
  const u = mockViewer()
  try {
    const r = findResource(id)
    if (!u) throw new Error('Log in to request access')
    if (sameId(r.owner.id, u.id)) throw new Error('This is your own resource')
    if (r.offer_type === 'free') throw new Error('This resource is free, no request needed')
    if (r.status === 'closed') throw new Error('The owner has closed this resource')
    let req = resourceAccess.find((a) => a.resource_id === r.id && sameId(a.user_id, u.id))
    if (req?.status === 'approved') throw new Error('You already have access')
    if (req?.status === 'pending') throw new Error('Your request is already waiting for the owner')
    const cleanNote = (note || '').replace(/\s+/g, ' ').trim().slice(0, NOTE_MAX) || null
    if (req) {
      Object.assign(req, { status: 'pending', note: cleanNote, decided_at: null, updated_at: nowIso() })
    } else {
      req = {
        id: nextId++, resource_id: r.id, user_id: u.id, status: 'pending', note: cleanNote,
        created_at: nowIso(), updated_at: nowIso(), decided_at: null,
        requester: { id: String(u.id), name: u.name, avatar_url: u.avatar_url || null, verified: true, campus: u.campus, phone: u.phone || null, email: u.email },
      }
      resourceAccess.push(req)
    }
    pushNotification({ user_id: r.owner.id, actor: u, type: 'access_request', target_type: 'resource', target_id: r.id, target_title: r.title, note: cleanNote })
    return delay({ ...req, requester: null })
  } catch (err) {
    return Promise.reject(err)
  }
}

export function listResourceAccess(id) {
  try {
    const r = ownResource(id)
    const order = { pending: 0, approved: 1, denied: 2 }
    const rows = resourceAccess
      .filter((a) => a.resource_id === r.id)
      .sort((a, b) => order[a.status] - order[b.status] || b.updated_at.localeCompare(a.updated_at))
    return delay(rows)
  } catch (err) {
    return Promise.reject(err)
  }
}

export function decideResourceAccess(id, requestId, status) {
  try {
    const r = ownResource(id)
    const req = resourceAccess.find((a) => a.id === Number(requestId) && a.resource_id === r.id)
    if (!req) throw new Error('Request not found')
    const previous = req.status
    Object.assign(req, { status, decided_at: nowIso(), updated_at: nowIso() })
    if (status === 'approved' && r.offer_type === 'sale') seed.currentUser.has_sold = true // a paid resource is a sale
    // Like the API: the buyer hears the answer, from the owner, without their contact details.
    if (status !== previous) {
      pushNotification({
        user_id: req.requester.id, actor: { ...r.owner, email: '', phone: null },
        type: status === 'approved' ? 'access_approved' : 'access_denied',
        target_type: 'resource', target_id: r.id, target_title: r.title, note: previous === 'approved' ? 'revoked' : null,
      })
    }
    return delay(req)
  } catch (err) {
    return Promise.reject(err)
  }
}

// A tiny valid one-page PDF so "Open PDF" works in mock mode.
function mockPdf(title) {
  const text = `CampusMarket mock file: ${title}`.replace(/[^\x20-\x7E]/g, '-').replace(/[()\\]/g, '')
  const stream = `BT /F1 16 Tf 60 720 Td (${text}) Tj ET`
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let out = '%PDF-1.4\n'
  const offsets = []
  objs.forEach((o, i) => {
    offsets.push(out.length)
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
  })
  const xref = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`
  out += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return new Blob([out], { type: 'application/pdf' })
}

export function getResourceFile(id) {
  try {
    const r = findResource(id)
    if (!mockResourceAccess(r, mockViewer()).full) throw new Error("You don't have access to this file yet")
    if (!r.has_file) throw new Error('This resource has no file')
    const blob = resourceFiles.get(r.id) || mockPdf(r.title)
    return new Promise((res) => setTimeout(() => res(blob), 300))
  } catch (err) {
    return Promise.reject(err)
  }
}

// ---------- Notifications ----------

let notifications = [
  {
    id: 1, user_id: 1, type: 'access_request', channel: null, target_type: 'resource', target_id: 1,
    target_title: 'DSA — Past Year Questions', note: 'Paid ₹40 on UPI, ref 4471',
    created_at: new Date(Date.now() - 2 * 3600e3).toISOString(), read: false,
    actor: { id: '2', name: 'Rhea M.', avatar_url: null, email: 'rhea@polaris.edu', phone: null },
  },
  {
    id: 2, user_id: 1, type: 'contact', channel: 'whatsapp', target_type: 'listing', target_id: 2,
    target_title: 'Casio fx-991CW', note: null,
    created_at: new Date(Date.now() - 26 * 3600e3).toISOString(), read: true,
    actor: { id: '3', name: 'Dev S.', avatar_url: null, email: 'dev@northgate.edu', phone: '919000000003' },
  },
]

function pushNotification({ user_id, actor, ...rest }) {
  if (sameId(user_id, actor.id)) return
  notifications.unshift({
    id: nextId++, user_id, channel: null, note: null, ...rest, created_at: nowIso(), read: false,
    actor: { id: String(actor.id), name: actor.name, avatar_url: actor.avatar_url || null, email: actor.email, phone: actor.phone || null },
  })
}

export function listNotifications() {
  const u = mockViewer()
  if (!u) return Promise.reject(new Error('Log in to see notifications'))
  const items = notifications
    .filter((n) => sameId(n.user_id, u.id))
    // Reports are anonymous to the seller, like the real API.
    .map(({ user_id, ...n }) => (n.type === 'report' ? { ...n, actor: { id: '', name: 'A student', avatar_url: null, email: '', phone: null } } : n))
  return delay({ items, unread: items.filter((n) => !n.read).length }, 200)
}

export function markNotificationsRead() {
  const u = mockViewer()
  notifications = notifications.map((n) => (u && sameId(n.user_id, u.id) ? { ...n, read: true } : n))
  return delay(null, 100)
}

export function dismissNotification(id) {
  const u = mockViewer()
  notifications = notifications.filter((n) => !(n.id === Number(id) && u && sameId(n.user_id, u.id)))
  return delay(null, 100)
}

export function clearNotifications() {
  const u = mockViewer()
  notifications = notifications.filter((n) => !(u && sameId(n.user_id, u.id)))
  return delay(null, 100)
}

// Saved Sell / Post a Resource forms, like /api/drafts.
const MAX_DRAFTS = 20
let drafts = [] // { id, user_id, kind, data, created_at, updated_at }

function ownDraft(id) {
  const u = mockViewer()
  return drafts.find((d) => d.id === Number(id) && u && sameId(d.user_id, u.id))
}

const draftOut = ({ user_id, ...d }) => d

export function listDrafts() {
  const u = mockViewer()
  return delay(drafts
    .filter((d) => u && sameId(d.user_id, u.id))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .map(draftOut), 150)
}

export function getDraft(id) {
  const d = ownDraft(id)
  return d ? delay(draftOut(d), 150) : Promise.reject(new Error('Draft not found. It may have been published or deleted.'))
}

export function saveDraft(id, kind, data) {
  const u = mockViewer()
  if (!u) return Promise.reject(new Error('Log in to save drafts'))
  if (id == null) {
    if (drafts.filter((d) => sameId(d.user_id, u.id)).length >= MAX_DRAFTS) {
      return Promise.reject(new Error(`You can keep up to ${MAX_DRAFTS} drafts. Publish or delete one from the Drafts tab first.`))
    }
    const d = { id: nextId++, user_id: u.id, kind, data: { ...data }, created_at: nowIso(), updated_at: nowIso() }
    drafts.unshift(d)
    return delay(draftOut(d), 150)
  }
  const d = ownDraft(id)
  if (!d) return Promise.reject(new Error('Draft not found. It may have been published or deleted.'))
  Object.assign(d, { data: { ...data }, updated_at: nowIso() })
  return delay(draftOut(d), 150)
}

export function deleteDraft(id) {
  const d = ownDraft(id)
  drafts = drafts.filter((x) => x !== d)
  return delay(null, 100)
}

// Mirrors POST /api/contact: one person's WhatsApp or email, fetched when a button is tapped.
export function revealContact(targetType, targetId, channel) {
  const u = mockViewer()
  if (!u) return Promise.reject(mockError('Log in to continue', 401))
  let owner
  let title
  if (targetType === 'request') {
    const req = productRequests.find((r) => r.id === Number(targetId))
    if (req?.found) return Promise.reject(mockError("They've already found one", 410))
    owner = req?.requester
    title = req?.product
  } else {
    const target = targetType === 'listing'
      ? listings.find((l) => l.id === Number(targetId))
      : resources.find((r) => r.id === Number(targetId))
    owner = target && !target.held && (targetType === 'listing' ? target.seller : target.owner)
    title = target?.title
  }
  if (!owner) return Promise.reject(mockError('That item no longer exists', 404))
  const phone = owner.phone || (sameId(owner.id, u.id) ? u.phone : null) || '919000000000'
  const email = owner.email || `${String(owner.name || 'student').split(' ')[0].toLowerCase()}@polaris.edu`
  pushNotification({ user_id: owner.id, actor: u, type: 'contact', channel, target_type: targetType, target_id: Number(targetId), target_title: title })
  return delay({ name: owner.name, phone: channel === 'whatsapp' ? phone : null, email: channel === 'email' ? email : null }, 150)
}

// Mirrors POST /api/reports: one report per person per item, seller notified anonymously.
export function createReport({ listing_id, resource_id, reason, details }) {
  const u = mockViewer()
  if (!u) return Promise.reject(new Error('Log in to report'))
  const isListing = listing_id != null
  const target = isListing
    ? listings.find((l) => l.id === Number(listing_id))
    : resources.find((r) => r.id === Number(resource_id))
  if (!target || target.held) return Promise.reject(new Error('That item no longer exists'))
  const owner = isListing ? target.seller : target.owner
  if (sameId(owner.id, u.id)) return Promise.reject(new Error("You can't report your own item"))
  const targetType = isListing ? 'listing' : 'resource'
  if (reports.some((r) => r.target_type === targetType && r.target_id === target.id && sameId(r.reporter.id, u.id))) {
    return Promise.reject(new Error("You've already reported this. Our team will review it."))
  }
  reports.unshift({
    id: nextId++, target_type: targetType, target_id: target.id, target_title: target.title, target_exists: true,
    reason, details: details || null, status: 'open', created_at: nowIso(), resolved_at: null, reports_on_item: 1,
    reporter: { id: String(u.id), name: u.name, email: u.email },
    owner: { id: String(owner.id), name: owner.name, email: owner.email || '' },
  })
  // Like the API: serious reasons wait for an admin before the seller hears (core/moderation.py).
  if (!SERIOUS_REASONS.includes(reason)) {
    pushNotification({ user_id: owner.id, actor: u, type: 'report', target_type: targetType, target_id: target.id, target_title: target.title, note: reason })
  }
  // HOLD_AFTER_REPORTS open reports hide the item until an admin reviews it.
  const open = reports.filter((r) => r.status === 'open' && r.target_type === targetType && r.target_id === target.id)
  if (open.length >= HOLD_AFTER_REPORTS) {
    target.held = true
    pushNotification({
      user_id: owner.id, actor: { id: 'team', name: 'CampusMarket team', email: '' }, type: 'held',
      target_type: targetType, target_id: target.id, target_title: target.title,
      note: [...new Set(open.map((r) => r.reason))].sort().join(', '),
    })
  }
  return delay({ ok: true })
}

const SERIOUS_REASONS = ['Scam / suspicious', 'Prohibited item']
const HOLD_AFTER_REPORTS = 3
const reportTarget = (r) => (r.target_type === 'listing' ? listings : resources).find((x) => x.id === r.target_id)

// Mirrors GET /api/admin/reports/summary (the Admin badge and pop-up).
export function adminReportSummary() {
  const open = reports.filter((r) => r.status === 'open')
  return delay({
    open: open.length,
    serious_open: open.filter((r) => SERIOUS_REASONS.includes(r.reason)).length,
    held: [...listings, ...resources].filter((x) => x.held).length,
  }, 100)
}

export function adminReports(status, page = 1) {
  const counts = {}
  reports.forEach((r) => { counts[`${r.target_type}:${r.target_id}`] = (counts[`${r.target_type}:${r.target_id}`] || 0) + 1 })
  const items = reports
    .filter((r) => !status || r.status === status)
    .map((r) => ({ ...r, reports_on_item: counts[`${r.target_type}:${r.target_id}`], target_held: Boolean(reportTarget(r)?.held) }))
    .sort((a, b) => b.target_held - a.target_held) // held items first; stable, so newest first after that
  return delay({ ...paged(items, { page }, 25), open: reports.filter((r) => r.status === 'open').length })
}

// Mirrors POST /api/admin/{listings|resources}/:id/remove: gone for good, reports resolved,
// and the seller told why.
export function adminRemove(kind, id, reason) {
  if (!reason?.trim()) return Promise.reject(new Error("Tell the seller why it's being removed"))
  const list = kind === 'listing' ? listings : resources
  const item = list.find((x) => x.id === Number(id))
  if (!item) return Promise.reject(new Error(`${kind === 'listing' ? 'Listing' : 'Resource'} not found`))
  if (kind === 'listing') listings = listings.filter((x) => x !== item)
  else resources = resources.filter((x) => x !== item)
  reports = reports.map((r) => (r.target_type === kind && r.target_id === item.id ? { ...r, status: 'resolved', resolved_at: nowIso() } : r))
  const owner = kind === 'listing' ? item.seller : item.owner
  pushNotification({
    user_id: owner.id, actor: { id: 'team', name: 'CampusMarket team', email: '' }, type: 'removed',
    target_type: kind, target_id: item.id, target_title: item.title, note: reason.trim(),
  })
  return delay(null)
}

export function setReportStatus(id, status) {
  const report = reports.find((r) => r.id === Number(id))
  const resolving = report?.status === 'open' && status === 'resolved'
  reports = reports.map((r) => (r.id === Number(id) ? { ...r, status, resolved_at: status === 'resolved' ? nowIso() : null } : r))
  // Clearing the last open report on an item lifts any hold and tells the seller it stays up.
  if (resolving && !reports.some((r) => r.status === 'open' && r.target_type === report.target_type && r.target_id === report.target_id)) {
    const target = reportTarget(report)
    if (target) target.held = false
    pushNotification({
      user_id: report.owner?.id ?? report.owner_id, actor: { id: 'team', name: 'CampusMarket team', email: '' }, type: 'report_cleared',
      target_type: report.target_type, target_id: report.target_id, target_title: report.target_title,
    })
  }
  return delay(null)
}

// ---------- Auth (mirrors /api/auth: password login, code fallback, set/reset password) ----------
// aashi@polaris.edu / campus123 is the main sample account. legacy@polaris.edu has no password:
// log in fails (like any wrong password), so use Forgot password to create one. Or, to see the
// mandatory "Create a password" step, set localStorage cm_token to "mock-token:legacy@polaris.edu"
// and reload (a session from before passwords existed). Codes: any 6 digits work in mock mode.

function mockError(message, status, detail) {
  return Object.assign(new Error(message), { status, detail: detail ?? message })
}

const mockAccounts = {
  [seed.currentUser.email]: { password: seed.MOCK_PASSWORD, profile: { ...seed.currentUser } },
  [seed.legacyUser.email]: { password: null, profile: { ...seed.legacyUser } },
}

function checkCampusEmail(email) {
  const domain = String(email).split('@')[1]
  if (!campuses.some((c) => c.email_domain === domain && c.is_active)) {
    throw mockError('That domain is not an approved campus yet. Ask your admin to add it.', 400)
  }
}

function checkNewPassword(password, confirm) {
  if (!password || password.length < 8) throw mockError('Password must be at least 8 characters', 422)
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw mockError('Password must include at least one letter and one number', 422)
  }
  if (password !== confirm) throw mockError("Passwords don't match", 422)
}

function checkCode(otp) {
  if (!/^\d{6}$/.test(String(otp || '').trim())) throw mockError('Incorrect code', 400)
}

// seed.currentUser is the "logged-in" user every other mock function reads, so switch it in place.
function becomeAccount(email) {
  syncCurrentAccount() // keep profile edits made as the previous account
  const acc = mockAccounts[email]
  Object.keys(seed.currentUser).forEach((k) => delete seed.currentUser[k])
  Object.assign(seed.currentUser, acc.profile, { has_password: Boolean(acc.password) })
  const token = `mock-token:${email}`
  localStorage.setItem('cm_token', token)
  return { token, user: seed.currentUser }
}

function syncCurrentAccount() {
  const acc = seed.currentUser.email && mockAccounts[seed.currentUser.email]
  if (acc) acc.profile = { ...seed.currentUser }
}

// Same answer whether or not the account exists (the real API emails existing accounts a notice).
export function signup(email, accountType) {
  if (!accountType) return Promise.reject(new Error("Choose whether you're joining as a Buyer or a Seller"))
  try {
    checkCampusEmail(email)
  } catch (err) {
    return Promise.reject(err)
  }
  return delay({ message: 'Check your inbox for a 6-digit code.' })
}

export function signupVerify({ email, otp, account_type, password, confirm_password }) {
  if (!account_type) return Promise.reject(new Error("Choose whether you're joining as a Buyer or a Seller"))
  try {
    checkCampusEmail(email)
    if (mockAccounts[email]) throw mockError('Code expired, request a new one', 400)
    checkNewPassword(password, confirm_password)
    checkCode(otp)
  } catch (err) {
    return Promise.reject(err)
  }
  mockAccounts[email] = {
    password,
    profile: {
      id: nextId++, name: null, email, campus_id: 1, campus: 'Polaris Campus', course: null, year: null,
      role: 'student', account_type, verified: true, is_admin: false, is_owner: false,
      profile_completed: false, phone: null,
    },
  }
  return delay(becomeAccount(email), 400)
}

// Mock "Continue with Google": logs in as the main sample account.
export function googleSignIn() {
  const res = becomeAccount(seed.currentUser.email || 'aashi@polaris.edu')
  Object.assign(res.user, { uses_google: true, needs_password: false })
  return delay({ user: res.user, created: false }, 300)
}

// One message for every failure, like the real API.
export function login(email, password) {
  const acc = mockAccounts[email]
  if (!acc || !acc.password || acc.password !== password) return Promise.reject(mockError('Invalid email or password', 401))
  return delay(becomeAccount(email), 400)
}

export function logout() {
  localStorage.removeItem('cm_token')
  return delay(null, 50)
}

export function setPassword(password, confirm) {
  const acc = mockAccounts[seed.currentUser.email]
  try {
    if (!acc) throw mockError('Log in first', 401)
    if (acc.password) throw mockError('You already have a password. Use Forgot password to change it.', 409)
    checkNewPassword(password, confirm)
  } catch (err) {
    return Promise.reject(err)
  }
  acc.password = password
  seed.currentUser.has_password = true
  syncCurrentAccount()
  return delay(becomeAccount(seed.currentUser.email))
}

export function forgotPassword(email) {
  try {
    checkCampusEmail(email)
  } catch (err) {
    return Promise.reject(err)
  }
  return delay({ message: "If an account exists for this email, we've sent it a code." })
}

export function resetPassword({ email, otp, password, confirm_password }) {
  const acc = mockAccounts[email]
  try {
    if (!acc) throw mockError('Code expired, request a new one', 400)
    checkCode(otp)
    checkNewPassword(password, confirm_password)
  } catch (err) {
    return Promise.reject(err)
  }
  acc.password = password
  return delay(becomeAccount(email), 400)
}

export function completeProfile(payload) {
  const digits = String(payload.phone || '').replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '')
  if (!/^[6-9]\d{9}$/.test(digits)) return Promise.reject(new Error('Enter your WhatsApp number'))
  Object.assign(seed.currentUser, payload, { phone: `91${digits}`, profile_completed: true })
  return delay(seed.currentUser)
}

export function saveInterests(interests) {
  seed.currentUser.interests = interests
  return delay(seed.currentUser)
}

// Like the API: sellers can go back to buyer only if they've never sold and their shop is empty.
export function setAccountType(accountType) {
  const u = seed.currentUser
  if (u.account_type === 'seller' && accountType === 'buyer') {
    if (u.has_sold) return Promise.reject(mockError("You've sold on CampusMarket, so your account stays a seller", 400))
    const up = listings.filter((l) => sameId(l.seller?.id, u.id)).length + resources.filter((r) => sameId(r.owner?.id, u.id)).length
    if (up) return Promise.reject(mockError('Delete your listings and resources first, then switch back to buyer', 400))
  }
  u.account_type = accountType
  return delay(u)
}

export function updateProfile(payload) {
  Object.assign(seed.currentUser, payload)
  return delay(seed.currentUser)
}

export function uploadAvatar(file) {
  seed.currentUser.avatar_url = URL.createObjectURL(file)
  return delay(seed.currentUser)
}

export function removeAvatar() {
  seed.currentUser.avatar_url = null
  return delay(seed.currentUser)
}

export function recordViews(views) {
  const now = Date.now()
  seed.currentUser.view_history = [...(seed.currentUser.view_history || []), ...views.map((v) => ({ ...v, ts: now }))].slice(-50)
  return delay(null, 50)
}

export function refreshSession() {
  const token = localStorage.getItem('cm_token')
  if (!token) return Promise.reject(mockError('Log in first', 401))
  return delay({ token, user: seed.currentUser }, 50)
}

export function me() {
  const token = localStorage.getItem('cm_token')
  if (!token) return Promise.resolve(null)
  // "mock-token:<email>" picks the account; older "mock-token" means the main sample user.
  const email = token.startsWith('mock-token:') ? token.slice('mock-token:'.length) : seed.currentUser.email
  if (mockAccounts[email]) becomeAccount(email)
  return delay(seed.currentUser, 150)
}

let productRequests = [
  {
    id: 1, product: 'Casio fx-991CW calculator', description: 'Need it for tomorrow\'s exam, can rent too',
    created_at: new Date(Date.now() - 3600e3).toISOString(),
    requester: { id: '2', name: 'Rhea M.', email: 'rhea@polaris.edu', phone: null, avatar_url: null },
  },
]

export function createRequest({ product, description }) {
  const u = seed.currentUser
  const req = {
    id: nextId++, product, description: description || null, created_at: new Date().toISOString(), found: false,
    requester: { id: String(u.id), name: u.name, email: u.email, phone: u.phone || null, avatar_url: u.avatar_url || null },
  }
  productRequests = [req, ...productRequests]
  // Like the API: listings still for sale (at most 4) and open resources (at most 3) that
  // match, not the student's own.
  const today = new Date().toISOString().slice(0, 10)
  const matches = listings
    .filter((l) => l.status === 'available' && !l.held && (!l.expiry_date || l.expiry_date >= today))
    .filter((l) => !sameId(l.seller?.id, u.id) && mockSearchMatch(l, product))
    .slice(0, 4)
  const resourceMatches = resources
    .filter((r) => r.status === 'available' && !r.held && !sameId(r.owner.id, u.id))
    .filter((r) => mockSearchMatch({ ...r, category: r.subject }, product))
    .slice(0, 3)
    .map((r) => resourceOut(r))
  return delay({ ...req, matches, resource_matches: resourceMatches })
}

// Request ids each seller hid with the ×, like the API's request_dismissals.
const dismissedRequests = new Set()

export function listRequests() {
  const me = String(seed.currentUser.id)
  return delay(productRequests.filter((r) => !r.found && r.requester.id !== me && !dismissedRequests.has(`${me}:${r.id}`)))
}

export function dismissRequest(id) {
  if (!productRequests.some((r) => r.id === Number(id))) return Promise.reject(mockError('Request not found', 404))
  dismissedRequests.add(`${seed.currentUser.id}:${Number(id)}`)
  return delay(null, 100)
}

export function myRequests() {
  return delay(productRequests.filter((r) => r.requester.id === String(seed.currentUser.id)))
}

export function setRequestFound(id, found) {
  const req = productRequests.find((r) => r.id === Number(id))
  if (!req) return Promise.reject(mockError('Request not found', 404))
  req.found = Boolean(found)
  return delay({ ...req })
}

export function deleteRequest(id) {
  productRequests = productRequests.filter((r) => r.id !== Number(id))
  return delay(null)
}

export function listCampuses() { return delay(campuses) }

// ---------- Admin (same shapes as campusmarket-backend/app/api/routes/admin.py) ----------

function adminUserOut(u) {
  const owner = Boolean(u.is_owner)
  return {
    id: String(u.id), email: u.email, name: u.name || null, avatar_url: u.avatar_url || null, college: u.college || null,
    course: u.course || null, year: u.year || null, phone: u.phone || null,
    account_type: u.account_type || 'buyer', is_admin: owner || u.role === 'admin', is_owner: owner,
    verified: u.status !== 'unverified', profile_completed: true, created_at: u.created_at || '2026-09-01T10:00:00',
    listings: listings.filter((l) => sameId(l.seller.id, u.id)).length,
    resources: resources.filter((r) => sameId(r.owner.id, u.id)).length,
    suspended: Boolean(u.suspended_at), suspended_at: u.suspended_at || null, suspension_reason: u.suspension_reason || null,
  }
}

export function adminUsers(q = '', page = 1) {
  const needle = (q || '').toLowerCase()
  // In mock mode the seeded current user is the owner.
  const all = users.map((u) => (sameId(u.id, seed.currentUser.id) ? { ...u, is_owner: true } : u)).map(adminUserOut)
  const matches = all.filter((u) => `${u.name} ${u.email}`.toLowerCase().includes(needle))
  return delay({
    ...paged(matches, { page }, 25),
    verified: all.filter((u) => u.verified).length,
    sellers: all.filter((u) => u.account_type === 'seller').length,
    admins: all.filter((u) => u.is_admin).length,
    suspended: all.filter((u) => u.suspended).length,
  })
}

export function suspendUser(id, reason) {
  const u = users.find((x) => sameId(x.id, id))
  if (!u) return Promise.reject(new Error('User not found'))
  if (sameId(u.id, seed.currentUser.id)) return Promise.reject(new Error("You can't suspend your own account"))
  if (!reason?.trim()) return Promise.reject(new Error('Say why the account is being suspended'))
  Object.assign(u, { suspended_at: nowIso(), suspension_reason: reason.trim(), role: 'student' })
  return delay(adminUserOut(u))
}

export function reinstateUser(id) {
  const u = users.find((x) => sameId(x.id, id))
  if (!u) return Promise.reject(new Error('User not found'))
  Object.assign(u, { suspended_at: null, suspension_reason: null })
  return delay(adminUserOut(u))
}

export function setAdmin(id, isAdmin) {
  const u = users.find((x) => sameId(x.id, id))
  if (!u) return Promise.reject(new Error('User not found'))
  if (sameId(u.id, seed.currentUser.id)) return Promise.reject(new Error('Owners are always admins'))
  u.role = isAdmin ? 'admin' : 'student'
  return delay(adminUserOut(u))
}

export function adminListings(q = '', page = 1, sort = 'newest') {
  const needle = (q || '').toLowerCase()
  const matches = listings
    .filter((l) => l.title.toLowerCase().includes(needle))
    .map((l) => ({ ...l, views: l.views ?? (l.id * 7) % 23, contacts: l.contacts ?? (l.id * 3) % 4 })) // made-up counts
    .sort((a, b) => b.id - a.id)
  if (sort === 'views' || sort === 'contacts') matches.sort((a, b) => b[sort] - a[sort]) // stable: newest first on ties
  return delay({ ...paged(matches, { page }, 25), available: listings.filter((l) => l.status === 'available').length })
}

// Mirrors GET /api/admin/requests (requests older than 30 days have expired from sellers' feeds).
export function adminRequests(q = '', page = 1, status, sort = 'newest') {
  const needle = (q || '').toLowerCase()
  const cutoff = Date.now() - 30 * 86400e3
  const statusOf = (r) => (r.found ? 'found' : new Date(r.created_at).getTime() >= cutoff ? 'open' : 'expired')
  const all = productRequests.map((r) => ({
    id: r.id, product: r.product, description: r.description || null, created_at: r.created_at,
    status: statusOf(r), found_at: r.found ? r.created_at : null,
    requester: { id: r.requester.id, name: r.requester.name, email: r.requester.email, suspended: false },
    contacts: r.contacts ?? (r.id * 3) % 4, // made-up counts
  }))
  const matches = all
    .filter((r) => `${r.product} ${r.description || ''}`.toLowerCase().includes(needle))
    .filter((r) => !status || r.status === status)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
  if (sort === 'contacts') matches.sort((a, b) => b.contacts - a.contacts)
  return delay({
    ...paged(matches, { page }, 25),
    all: all.length,
    open: all.filter((r) => r.status === 'open').length,
    found: all.filter((r) => r.status === 'found').length,
    replied: all.filter((r) => r.contacts > 0).length,
  })
}

// Mirrors POST /api/colleges/requests and Admin -> Colleges.
let collegeRequests = []

export async function requestCollege({ college, domain }) {
  const d = domain.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0].split('@').pop().replace(/^www\./, '')
  if (!/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(d)) throw mockError('Enter the part after @ in your college email, like college.edu.in', 422)
  if (campuses.some((c) => c.email_domain === d && c.is_active)) {
    throw mockError(`@${d} is already approved. You can sign up with it now.`, 409)
  }
  const now = new Date().toISOString()
  const same = collegeRequests.find((c) => c.domain === d)
  if (same) Object.assign(same, { times_asked: same.times_asked + 1, last_asked_at: now })
  else collegeRequests.push({ id: nextId++, college: college.trim(), domain: d, times_asked: 1, added: false, created_at: now, last_asked_at: now })
  return delay({ message: "Thanks! We'll review your college." })
}

export function adminColleges(page = 1) {
  const all = [...collegeRequests].sort((a, b) => b.times_asked - a.times_asked)
  return delay({ ...paged(all, { page }, 25), waiting: all.length })
}

export function removeCollege(id) {
  collegeRequests = collegeRequests.filter((c) => c.id !== id)
  return delay(null)
}

export function adminResources(q = '', page = 1) {
  const needle = (q || '').toLowerCase()
  const matches = resources
    .filter((r) => `${r.title} ${r.subject}`.toLowerCase().includes(needle))
    .map((r) => ({ ...resourceOut(r), owner: r.owner }))
  return delay({ ...paged(matches, { page }, 25), open: resources.filter((r) => r.status === 'available').length })
}
