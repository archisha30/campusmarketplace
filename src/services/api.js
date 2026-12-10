// The single surface the UI talks to.
//
// Each function has two implementations: a mock one backed by src/data/sample.js,
// and a live one that calls FastAPI through http. Flip VITE_DATA_SOURCE=live in
// .env once the backend is up — no component changes needed.

import { http } from './client.js'
import * as mock from './mockApi.js'

const USE_MOCK = (import.meta.env.VITE_DATA_SOURCE || 'mock') === 'mock'
export const IS_MOCK = USE_MOCK

function pick(live, mocked) {
  return USE_MOCK ? mocked : live
}

function listingForm(payload, photos = []) {
  const fd = new FormData()
  fd.append('data', JSON.stringify(payload))
  photos.forEach((f) => fd.append('files', f))
  return fd
}

export const listingsApi = {
  // GET /api/listings?category=&campus_id=&q=&sort=&listing_type=&condition=
  // category can be several, comma-separated: "Textbooks,Sports"
  list: (filters = {}) => pick(() => http.get('/listings', filters), () => mock.listListings(filters))(),
  // GET /api/listings/popular  — the 4 listings the most students opened (no login; landing page)
  popular: () => pick(() => http.get('/listings/popular'), () => mock.popularListings())(),
  // GET /api/listings/:id
  get: (id) => pick(() => http.get(`/listings/${id}`), () => mock.getListing(id))(),
  // POST /api/listings  (multipart: fields as JSON in `data`, 1-5 photos in `files`; a photo is required)
  create: (payload, photos) =>
    pick(() => http.postForm('/listings', listingForm(payload, photos)), () => mock.createListing(payload, photos))(),
  // PUT /api/listings/:id  (multipart; payload.images = photo URLs to keep, new photos are added after them)
  update: (id, payload, photos = []) =>
    pick(() => http.putForm(`/listings/${id}`, listingForm(payload, photos)), () => mock.updateListing(id, payload, photos))(),
  // DELETE /api/listings/:id
  remove: (id) => pick(() => http.del(`/listings/${id}`), () => mock.deleteListing(id))(),
  // POST /api/listings/:id/restore  (within 24h of deleting)
  restore: (id) => pick(() => http.post(`/listings/${id}/restore`), () => mock.restoreListing(id))(),
  // PATCH /api/listings/:id/status  body: { status: "available" | "reserved" | "sold" }
  // GET /api/listings/sold-check  — your listings up for a week or more: "Is it sold?"
  soldCheck: () => pick(() => http.get('/listings/sold-check'), () => mock.soldCheckListings())(),
  // POST /api/listings/:id/still-available  — "No, still available": ask again in a week
  stillAvailable: (id) => pick(() => http.post(`/listings/${id}/still-available`), () => mock.markStillAvailable(id))(),
  setStatus: (id, status) =>
    pick(() => http.patch(`/listings/${id}/status`, { status }), () => mock.setListingStatus(id, status))(),
  // POST /api/listings/:id/images  (multipart, Supabase Storage / Cloudinary on the backend)
  uploadImages: (id, files) => {
    const fd = new FormData()
    files.forEach((f) => fd.append('files', f))
    return pick(() => http.postForm(`/listings/${id}/images`, fd), () => mock.uploadImages(id, files))()
  },
  // GET /api/listings/recommended?category_scores=&exclude_id=&campus_id=
  // Content-based: server would score by the same category-affinity signal the
  // client tracks locally, plus same-campus boost and recency. See lib/recommendations.js.
  // onlyCategories: restrict to these categories (used by "Picked for you" with the student's interests)
  recommended: ({ excludeId, campusId, categoryScores, onlyCategories } = {}) =>
    pick(
      () => http.get('/listings/recommended', {
        exclude_id: excludeId,
        campus_id: campusId,
        category_scores: JSON.stringify(categoryScores || {}),
        only_categories: onlyCategories?.length ? JSON.stringify(onlyCategories) : undefined,
      }),
      () => mock.getRecommendations({ excludeId, campusId, categoryScores, onlyCategories })
    )(),
}

// Create / update are multipart so the PDF is validated in the same request:
// a bad file means nothing is created. `file` is optional (sample or full PDF).
function resourceForm(payload, file, removeFile) {
  const fd = new FormData()
  Object.entries(payload).forEach(([k, v]) => {
    if (v !== undefined && v !== null) fd.append(k, v)
  })
  if (file) fd.append('file', file)
  if (removeFile) fd.append('remove_file', 'true')
  return fd
}

export const resourcesApi = {
  // GET /api/resources?q=&subject=&year=&copy_type=&offer_type=&sort=&mine=
  list: (filters = {}) => pick(() => http.get('/resources', filters), () => mock.listResources(filters))(),
  // GET /api/resources/recommended?subject_scores=&year=&exclude_id= -> { items, personalized }
  recommended: ({ excludeId, year, subjectScores } = {}) =>
    pick(
      () => http.get('/resources/recommended', { exclude_id: excludeId, year, subject_scores: JSON.stringify(subjectScores || {}) }),
      () => mock.recommendedResources({ excludeId, year, subjectScores })
    )(),
  // GET /api/resources/facets -> { subjects: [...] }
  facets: () => pick(() => http.get('/resources/facets'), () => mock.resourceFacets())(),
  // GET /api/resources/:id  (access, drive_url, file_url and contact depend on the viewer)
  get: (id) => pick(() => http.get(`/resources/${id}`), () => mock.getResource(id))(),
  // POST /api/resources  (multipart)
  create: (payload, file) =>
    pick(() => http.postForm('/resources', resourceForm(payload, file)), () => mock.createResource(payload, file))(),
  // PUT /api/resources/:id  (multipart; a new file replaces the old one)
  update: (id, payload, file, removeFile = false) =>
    pick(
      () => http.putForm(`/resources/${id}`, resourceForm(payload, file, removeFile)),
      () => mock.updateResource(id, payload, file, removeFile)
    )(),
  // DELETE /api/resources/:id
  remove: (id) => pick(() => http.del(`/resources/${id}`), () => mock.deleteResource(id))(),
  // POST /api/resources/:id/restore  (within 24h of deleting)
  restore: (id) => pick(() => http.post(`/resources/${id}/restore`), () => mock.restoreResource(id))(),
  // PATCH /api/resources/:id/status  body: { status: "available" | "closed" }
  setStatus: (id, status) =>
    pick(() => http.patch(`/resources/${id}/status`, { status }), () => mock.setResourceStatus(id, status))(),
  // POST /api/resources/:id/access  body: { note }
  requestAccess: (id, note) =>
    pick(() => http.post(`/resources/${id}/access`, { note }), () => mock.requestResourceAccess(id, note))(),
  // GET /api/resources/:id/access  (owner / admin)
  accessRequests: (id) =>
    pick(() => http.get(`/resources/${id}/access`), () => mock.listResourceAccess(id))(),
  // PATCH /api/resources/:id/access/:requestId  body: { status: "approved" | "denied" }
  decideAccess: (id, requestId, status) =>
    pick(
      () => http.patch(`/resources/${id}/access/${requestId}`, { status }),
      () => mock.decideResourceAccess(id, requestId, status)
    )(),
  // GET /api/resources/:id/file -> Blob. Fetched with the auth header, never a plain link.
  file: (id) => pick(() => http.getBlob(`/resources/${id}/file`), () => mock.getResourceFile(id))(),
}

export const reportsApi = {
  // POST /api/reports  body: { listing_id | resource_id, reason, details? }  (seller is notified anonymously)
  create: (payload) => pick(() => http.post('/reports', payload), () => mock.createReport(payload))(),
}

export const authApi = {
  // POST /api/auth/signup  body: { email, account_type }  -> emails a code (nothing is created yet)
  signup: (email, accountType) =>
    pick(() => http.post('/auth/signup', { email, account_type: accountType }), () => mock.signup(email, accountType))(),
  // POST /api/auth/signup/verify  body: { email, otp, account_type, password, confirm_password } -> { user } + cookie
  signupVerify: (payload) =>
    pick(() => http.post('/auth/signup/verify', payload), () => mock.signupVerify(payload))(),
  // POST /api/auth/google  body: { credential, account_type } -> { user, created } + cookie.
  //   One tap with the student's college Google account; account_type is required to create a
  //   new account (the Signup page sends it) and ignored for existing ones (the Login page doesn't).
  googleSignIn: (credential, accountType = null) =>
    pick(
      () => http.post('/auth/google', { credential, account_type: accountType || null }),
      () => mock.googleSignIn(credential, accountType)
    )(),
  // POST /api/auth/login  body: { email, password } -> { user } + HttpOnly session cookie.
  //   Same "Invalid email or password" for every failure (accounts without a password included:
  //   they use Forgot password to create their first one).
  login: (email, password) =>
    pick(() => http.post('/auth/login', { email, password }), () => mock.login(email, password))(),
  // POST /api/auth/set-password  body: { password, confirm_password } -> { user } + fresh cookie (only when none is set yet)
  setPassword: (password, confirmPassword) =>
    pick(
      () => http.post('/auth/set-password', { password, confirm_password: confirmPassword }),
      () => mock.setPassword(password, confirmPassword)
    )(),
  // POST /api/auth/password/forgot  body: { email }  -> emails a reset code (same answer either way)
  forgotPassword: (email) =>
    pick(() => http.post('/auth/password/forgot', { email }), () => mock.forgotPassword(email))(),
  // POST /api/auth/password/reset  body: { email, otp, password, confirm_password } -> { user } + cookie
  resetPassword: (payload) =>
    pick(() => http.post('/auth/password/reset', payload), () => mock.resetPassword(payload))(),
  // POST /api/auth/profile — completes onboarding (name, college, course, year)
  completeProfile: (payload) =>
    pick(() => http.post('/auth/profile', payload), () => mock.completeProfile(payload))(),
  // POST /api/auth/interests  body: { interests: ["Textbooks", ...] }
  saveInterests: (interests) =>
    pick(() => http.post('/auth/interests', { interests }), () => mock.saveInterests(interests))(),
  // POST /api/auth/account-type  body: { account_type: "seller" }  (buyer -> seller upgrade)
  setAccountType: (accountType) =>
    pick(() => http.post('/auth/account-type', { account_type: accountType }), () => mock.setAccountType(accountType))(),
  // PATCH /api/users/me  body: any of { name, college, course, year, phone }
  updateProfile: (payload) => pick(() => http.patch('/users/me', payload), () => mock.updateProfile(payload))(),
  // POST /api/users/me/avatar  (multipart, field "file")
  uploadAvatar: (file) => {
    const fd = new FormData()
    fd.append('file', file)
    return pick(() => http.postForm('/users/me/avatar', fd), () => mock.uploadAvatar(file))()
  },
  // DELETE /api/users/me/avatar
  removeAvatar: () => pick(() => http.del('/users/me/avatar'), () => mock.removeAvatar())(),
  // POST /api/users/me/views  body: { views: [{ kind: "listing" | "resource", key }] }  (recommendation history)
  recordViews: (views) => pick(() => http.post('/users/me/views', { views }), () => mock.recordViews(views))(),
  // POST /api/auth/refresh -> { user } + cookie: renews a valid session for another 30 days
  refreshSession: () => pick(() => http.post('/auth/refresh'), () => mock.refreshSession())(),
  // Older versions kept the session in browser storage; swap it for the HttpOnly cookie once.
  migrateStoredSession: (token) =>
    pick(() => http.post('/auth/refresh', undefined, { headers: { Authorization: `Bearer ${token}` } }), () => mock.refreshSession())(),
  // GET /api/users/me
  me: () => pick(() => http.get('/users/me'), () => mock.me())(),
  // POST /api/auth/logout: clears the session cookie
  logout: () => pick(() => http.post('/auth/logout'), () => mock.logout())(),

}

export const sellersApi = {
  // GET /api/sellers/:id  — a student's public page: name, joined, items sold, what they have up
  get: (id) => pick(() => http.get(`/sellers/${id}`), () => mock.getSellerProfile(id))(),
}

export const requestsApi = {
  // POST /api/requests  body: { product (max 70 chars), description (max 200) }
  //   -> the request, plus `matches` (up to 4 listings for sale) and `resource_matches`
  //      (up to 3 open resources) that match it
  create: (payload) => pick(() => http.post('/requests', payload), () => mock.createRequest(payload))(),
  // GET /api/requests/mine  — requests the current user posted
  mine: () => pick(() => http.get('/requests/mine'), () => mock.myRequests())(),
  // GET /api/requests  — sellers' notification feed
  list: () => pick(() => http.get('/requests'), () => mock.listRequests())(),
  // PATCH /api/requests/:id/found  body: { found }  — "Found it" (or undo): leaves sellers' feeds
  setFound: (id, found) => pick(() => http.patch(`/requests/${id}/found`, { found }), () => mock.setRequestFound(id, found))(),
  // POST /api/requests/:id/dismiss  — a seller hides a request from their own feed (the ×)
  dismiss: (id) => pick(() => http.post(`/requests/${id}/dismiss`), () => mock.dismissRequest(id))(),
  // DELETE /api/requests/:id
  remove: (id) => pick(() => http.del(`/requests/${id}`), () => mock.deleteRequest(id))(),
}

export const trashApi = {
  // GET /api/trash -> [{ type: "listing" | "resource", id, title, price, image, emoji, bg, deleted_at, restore_until }]
  list: () => pick(() => http.get('/trash'), () => mock.listTrash())(),
}

export const draftsApi = {
  // GET /api/drafts -> [{ id, kind: "listing" | "resource", data, created_at, updated_at }]  newest first
  list: () => pick(() => http.get('/drafts'), () => mock.listDrafts())(),
  // GET /api/drafts/:id
  get: (id) => pick(() => http.get(`/drafts/${id}`), () => mock.getDraft(id))(),
  // POST /api/drafts  body: { kind, data }  (data = the form fields as typed; no files)
  create: (kind, data) => pick(() => http.post('/drafts', { kind, data }), () => mock.saveDraft(null, kind, data))(),
  // PUT /api/drafts/:id  body: { kind, data }
  update: (id, kind, data) => pick(() => http.put(`/drafts/${id}`, { kind, data }), () => mock.saveDraft(id, kind, data))(),
  // DELETE /api/drafts/:id
  remove: (id) => pick(() => http.del(`/drafts/${id}`), () => mock.deleteDraft(id))(),
}

export const wishlistApi = {
  // GET /api/wishlist -> [listing]  most recently saved first
  list: () => pick(() => http.get('/wishlist'), () => mock.listWishlist())(),
  // PUT /api/wishlist/:listingId
  save: (id) => pick(() => http.put(`/wishlist/${id}`), () => mock.saveToWishlist(id))(),
  // DELETE /api/wishlist/:listingId
  remove: (id) => pick(() => http.del(`/wishlist/${id}`), () => mock.removeFromWishlist(id))(),
  // GET /api/wishlist/resources -> [resource]  saved Resource Hub items, most recently saved first
  resources: () => pick(() => http.get('/wishlist/resources'), () => mock.listSavedResources())(),
  // PUT /api/wishlist/resources/:resourceId
  saveResource: (id) => pick(() => http.put(`/wishlist/resources/${id}`), () => mock.saveResource(id))(),
  // DELETE /api/wishlist/resources/:resourceId
  removeResource: (id) => pick(() => http.del(`/wishlist/resources/${id}`), () => mock.unsaveResource(id))(),
  // POST /api/wishlist/import  body: { listing_ids }  (moves a browser's old saved list to the account)
  importIds: (ids) => pick(() => http.post('/wishlist/import', { listing_ids: ids }), () => mock.importWishlist(ids))(),
}

export const notificationsApi = {
  // GET /api/notifications -> { items, unread }  (access requests + contact taps on your items)
  list: () => pick(() => http.get('/notifications'), () => mock.listNotifications())(),
  // POST /api/notifications/read-all
  markAllRead: () => pick(() => http.post('/notifications/read-all'), () => mock.markNotificationsRead())(),
  // DELETE /api/notifications/:id  (dismiss one)
  dismiss: (id) => pick(() => http.del(`/notifications/${id}`), () => mock.dismissNotification(id))(),
  // DELETE /api/notifications  (clear all)
  clearAll: () => pick(() => http.del('/notifications'), () => mock.clearNotifications())(),
}

export const contactApi = {
  // POST /api/contact  body: { target_type: "listing" | "resource" | "request", target_id, channel }
  //   -> { name, phone | email }  ONE person's contact, logged + rate-limited (never in page data)
  reveal: (targetType, targetId, channel) =>
    pick(
      () => http.post('/contact', { target_type: targetType, target_id: targetId, channel }),
      () => mock.revealContact(targetType, targetId, channel)
    )(),
}

export const campusesApi = {
  list: () => pick(() => http.get('/campuses'), () => mock.listCampuses())(),
}

export const collegesApi = {
  // POST /api/colleges/requests  body: { college, domain }  (no login; the Sign up page)
  request: (payload) => pick(() => http.post('/colleges/requests', payload), () => mock.requestCollege(payload))(),
}

// Admin dashboard. Owners (OWNER_EMAILS) and the admins they approve; the backend enforces it.
export const adminApi = {
  // GET /api/admin/users?q=  -> { items, total }  every user, with listing/resource counts
  //   All admin lists are paged (25 per page) and include site-wide counts for the summary cards.
  users: (q, page = 1) => pick(() => http.get('/admin/users', { q, page }), () => mock.adminUsers(q, page))(),
  // PATCH /api/admin/users/:id/admin  body: { is_admin }  (owners only)
  setAdmin: (id, isAdmin) =>
    pick(() => http.patch(`/admin/users/${id}/admin`, { is_admin: isAdmin }), () => mock.setAdmin(id, isAdmin))(),
  // POST /api/admin/users/:id/suspend  body: { reason }  (also bans the email for good)
  suspend: (id, reason) => pick(() => http.post(`/admin/users/${id}/suspend`, { reason }), () => mock.suspendUser(id, reason))(),
  // POST /api/admin/users/:id/reinstate  (undo a suspension made by mistake)
  reinstate: (id) => pick(() => http.post(`/admin/users/${id}/reinstate`), () => mock.reinstateUser(id))(),
  // GET /api/admin/listings?q=  -> every listing, including reserved and sold
  // sort: newest | views | contacts. Each listing carries views and contacts (different students).
  listings: (q, page = 1, sort = 'newest') =>
    pick(() => http.get('/admin/listings', { q, page, sort }), () => mock.adminListings(q, page, sort))(),
  // POST /api/admin/listings/:id/remove  body: { reason }  (moderation: deleted for good, the seller is told why)
  removeListing: (id, reason) =>
    pick(() => http.post(`/admin/listings/${id}/remove`, { reason }), () => mock.adminRemove('listing', id, reason))(),
  // POST /api/admin/resources/:id/remove  body: { reason }  (same, for resources)
  removeResource: (id, reason) =>
    pick(() => http.post(`/admin/resources/${id}/remove`, { reason }), () => mock.adminRemove('resource', id, reason))(),
  // GET /api/admin/resources?q=  -> every resource, including closed, with owner contact
  resources: (q, page = 1) => pick(() => http.get('/admin/resources', { q, page }), () => mock.adminResources(q, page))(),
  // GET /api/admin/requests?q=&status=open|found|expired&sort=newest|contacts
  //   -> every "Looking for" request with who asked and how many sellers replied (`contacts`)
  requests: (q, page = 1, status, sort = 'newest') =>
    pick(() => http.get('/admin/requests', { q, page, status, sort }), () => mock.adminRequests(q, page, status, sort))(),
  // GET /api/admin/colleges -> colleges submitted from the Sign up page, with `waiting`
  colleges: (page = 1) => pick(() => http.get('/admin/colleges', { page }), () => mock.adminColleges(page))(),
  // DELETE /api/admin/colleges/:id  (only clears it off the list)
  removeCollege: (id) => pick(() => http.del(`/admin/colleges/${id}`), () => mock.removeCollege(id))(),
  // GET /api/admin/reports/summary -> { open, serious_open, held }  (the Admin badge and pop-up)
  reportSummary: () => pick(() => http.get('/admin/reports/summary'), () => mock.adminReportSummary())(),
  // GET /api/admin/reports?status=open|resolved  -> { items, open }  (includes who reported)
  reports: (status, page = 1) => pick(() => http.get('/admin/reports', { status, page }), () => mock.adminReports(status, page))(),
  // PATCH /api/admin/reports/:id  body: { status: "open" | "resolved" }
  setReportStatus: (id, status) =>
    pick(() => http.patch(`/admin/reports/${id}`, { status }), () => mock.setReportStatus(id, status))(),
}
