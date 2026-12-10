// Sample data shaped exactly like the FastAPI response models, so swapping
// VITE_DATA_SOURCE to "live" changes nothing about how components read it.

export const CATEGORIES = [
  'Textbooks', 'Lab Gear', 'Electronics', 'Dorm Essentials',
  'Project Kits', 'Sports', 'Clothing & Event Wear', 'F&B',
]
// Food & beverages: posted as hot or cold, with an optional expiry date. No condition, no renting.
export const FOOD_CATEGORY = 'F&B'
export const FOOD_TEMPS = [
  { value: 'hot', label: 'Hot', emoji: '🔥' },
  { value: 'cold', label: 'Cold', emoji: '❄️' },
]
// Colleges offered in the signup / profile dropdown. Add more here as campuses join.
export const COLLEGES = [
  'Polaris School Of Technology',
  'CMR Institute of Technology (CMRIT)',
  'Manipal Academy of Higher Education (MAHE)',
  'RV College of Engineering (RVCE)',
]
// Colleges with enough listings that the Marketplace opens on "Your Campus"; students from
// every other college start on "Nearby Campuses" until theirs fills up.
export const CAMPUS_FIRST_COLLEGES = ['Polaris School Of Technology']

// Onboarding pre-selects the college from the student's email domain.
export const COLLEGE_BY_DOMAIN = {
  'polariscampus.com': 'Polaris School Of Technology',
  'cmrit.ac.in': 'CMR Institute of Technology (CMRIT)',
  'learner.manipal.edu': 'Manipal Academy of Higher Education (MAHE)',
  'rvce.edu.in': 'RV College of Engineering (RVCE)',
}
export const SEMESTERS = ['Sem 1', 'Sem 2', 'Sem 3', 'Sem 4', 'Sem 5', 'Sem 6', 'Sem 7', 'Sem 8']

export const CONDITIONS = ['New', 'Like New', 'Good', 'Fair']
// How long something can be rented out for. Mirrors RENT_PERIODS in the API's schemas/listing.py.
export const RENT_PERIODS = [
  { days: 7, label: '1 week', short: 'week' },
  { days: 15, label: '15 days', short: '15 days' },
  { days: 30, label: '1 month', short: 'month' },
  { days: 90, label: '3 months', short: '3 months' },
  { days: 180, label: '6 months', short: '6 months' },
]

export const LISTING_TYPES = [
  { value: 'sale', label: 'Sell' },
  { value: 'rent', label: 'Rent' },
  { value: 'free', label: 'Free / Giveaway' },
]

export const campuses = [
  { id: 1, name: 'Polaris Campus', email_domain: 'polaris.edu', location: 'Bengaluru', is_active: true },
  { id: 2, name: 'Northgate Campus', email_domain: 'northgate.edu', location: 'Bengaluru', is_active: true },
  { id: 3, name: 'Riverdale Campus', email_domain: 'riverdale.edu', location: 'Mysuru', is_active: false },
]

export const currentUser = {
  id: 1, name: 'Aashi K.', email: 'aashi@polaris.edu', campus_id: 1, campus: 'Polaris Campus',
  college: 'Polaris School Of Technology', course: 'AI/ML', year: '2nd Year', role: 'admin', account_type: 'seller', verified: true,
  is_admin: true, is_owner: true, has_password: true, profile_completed: true, phone: '919000000001',
}

// Mock logins (VITE_DATA_SOURCE=mock). Passwords are only for local testing.
export const MOCK_PASSWORD = 'campus123'
// An account from before passwords existed: log in with any password, enter any 6-digit code,
// and the mandatory "Create a password" modal appears.
export const legacyUser = {
  id: 7, name: 'Nikhil (no password yet)', email: 'legacy@polaris.edu', campus_id: 1, campus: 'Polaris Campus',
  course: 'CSE', year: '3rd Year', role: 'student', account_type: 'seller', verified: true,
  is_admin: false, is_owner: false, has_password: false, profile_completed: true, phone: '919000000007',
}

const seller = (id, name, campus_id) => ({
  id, name, campus_id, campus: campuses.find((c) => c.id === campus_id).name, verified: true, has_phone: true,
})

export const listings = [
  { id: 1, title: 'Engineering Drawing Kit', category: 'Lab Gear', listing_type: 'sale', price: 450,
    condition: 'Good', status: 'available', pickup_spot: 'Library Foyer', campus_id: 1,
    seller: seller(2, 'Rhea M.', 1), art: { emoji: '📐', bg: '#EAF0FF' }, created_at: '2026-09-10',
    description: 'Complete drafting set — compass, scale, set squares. Used for one semester of ED, barely any wear.' },
  { id: 2, title: 'Casio fx-991CW', category: 'Electronics', listing_type: 'sale', price: 900, mrp: 1595,
    condition: 'Good', status: 'available', pickup_spot: 'Library Foyer', campus_id: 1,
    seller: seller(1, 'Aashi K.', 1), art: { emoji: '🧮', bg: '#FFF3D6' }, created_at: '2026-09-11',
    description: 'Latest ClassWiz scientific calculator. Comes with the slide cover, works perfectly.' },
  { id: 3, title: 'Adjustable Study Lamp', category: 'Dorm Essentials', listing_type: 'sale', price: 350,
    condition: 'Like New', status: 'available', pickup_spot: 'Hostel Gate B', campus_id: 2,
    seller: seller(3, 'Dev S.', 2), art: { emoji: '💡', bg: '#FFECEA' }, created_at: '2026-09-09',
    description: 'USB-powered LED desk lamp with three brightness modes. Moving out, barely used.' },
  { id: 4, title: 'Arduino Starter Kit', category: 'Project Kits', listing_type: 'rent', price: 150, rent_days: 15, security_deposit: 500,
    condition: 'Good', status: 'available', pickup_spot: 'CS Block Lobby', campus_id: 1,
    seller: seller(4, 'Wren T.', 1), art: { emoji: '🔌', bg: '#EAFBF0' }, created_at: '2026-09-12',
    description: 'Breadboard, sensors, jumper wires, the lot. Weekly rent during project season.' },
  { id: 5, title: 'Data Structures Textbook', category: 'Textbooks', listing_type: 'free', price: 0,
    condition: 'Fair', status: 'available', pickup_spot: 'Main Gate', campus_id: 3,
    seller: seller(5, 'Kabir A.', 3), art: { emoji: '📘', bg: '#F1EAFF' }, created_at: '2026-09-08',
    description: 'Some highlighting inside but every page intact. Free to whoever needs it next.' },
  { id: 6, title: 'Mini Fridge (45L)', category: 'Dorm Essentials', listing_type: 'sale', price: 2800, mrp: 6500,
    condition: 'Good', status: 'reserved', pickup_spot: 'Hostel Block C', campus_id: 1,
    seller: seller(6, 'Ishaan P.', 1), art: { emoji: '🧊', bg: '#E7F6FF' }, created_at: '2026-09-07',
    description: 'Compact fridge that fits under a dorm desk. Selling because I graduate this semester.' },
  { id: 7, title: 'Badminton Racket Set', category: 'Sports', listing_type: 'sale', price: 600,
    condition: 'Like New', status: 'available', pickup_spot: 'Sports Complex', campus_id: 2,
    seller: seller(7, 'Meher L.', 2), art: { emoji: '🏸', bg: '#FFF0F5' }, created_at: '2026-09-06',
    description: 'Pair of rackets plus three shuttlecocks. Played with twice.' },
  { id: 8, title: 'Farewell Blazer (M)', category: 'Clothing & Event Wear', listing_type: 'rent', price: 200, rent_days: 7,
    condition: 'Good', status: 'sold', pickup_spot: 'Girls Hostel Lobby', campus_id: 1,
    seller: seller(1, 'Aashi K.', 1), art: { emoji: '🧥', bg: '#FFF6E0' }, created_at: '2026-09-05',
    description: 'Navy blazer, size M. Good for farewell or a first interview.' },
]

// Study material. Preview pages are generated placeholders in mockApi.js; the live
// API renders real ones server-side (page 1 sharp, pages 2-4 blurred).
const owner = (id, name, campus_id, phone = null) => ({
  ...seller(id, name, campus_id), has_phone: Boolean(phone), avatar_url: null, phone, email: `${name.split(' ')[0].toLowerCase()}@polaris.edu`,
})

export const resources = [
  { id: 1, title: 'DSA — Past Year Questions', subject: 'DSA', year: '2',
    copy_type: 'soft', offer_type: 'sale', price: 40, delivery: 'pdf', page_count: 18, has_file: true,
    status: 'available', upi_id: 'aashi@okaxis', owner: owner(1, 'Aashi K.', 1, '919000000001'),
    created_at: '2026-09-28T10:00:00', updated_at: '2026-09-28T10:00:00',
    description: 'Four years of DSA PYQs sorted by topic: arrays, trees, graphs and DP, with the recurring patterns marked.' },
  { id: 2, title: 'Maths for AI/ML — Full Semester Notes', subject: 'Maths for AI/ML', year: '1',
    copy_type: 'soft', offer_type: 'free', price: 0, delivery: 'pdf', page_count: 32, has_file: true,
    status: 'available', owner: owner(2, 'Rhea M.', 1),
    created_at: '2026-09-26T09:00:00', updated_at: '2026-09-26T09:00:00',
    description: 'Handwritten notes on linear algebra, probability and calculus for ML, scanned and ordered by week.' },
  { id: 3, title: 'Full Stack Web Dev — Printed Lab Manual', subject: 'Full Stack Web Development', year: '2',
    copy_type: 'hard', offer_type: 'sale', price: 120, delivery: null, page_count: 3, has_file: true,
    pickup_spot: 'CS Block Lobby', status: 'available', upi_id: 'dev.s@ybl', owner: owner(3, 'Dev S.', 2, '919000000003'),
    created_at: '2026-09-24T15:30:00', updated_at: '2026-09-24T15:30:00',
    description: 'Printed, spiral-bound lab manual with solutions for all twelve experiments, from HTML/CSS to a Node + React app.' },
  { id: 4, title: 'DBMS Cheat Sheet', subject: 'DBMS', year: '3',
    copy_type: 'soft', offer_type: 'sale', price: 15, delivery: 'pdf', page_count: 1, has_file: true,
    status: 'available', owner: owner(4, 'Wren T.', 1),
    created_at: '2026-09-22T12:00:00', updated_at: '2026-09-22T12:00:00',
    description: 'One page covering normalization, SQL joins, and transaction isolation levels.' },
  { id: 5, title: 'GenAI — Video Lectures & Slides', subject: 'GenAI', year: 'any',
    copy_type: 'soft', offer_type: 'sale', price: 60, delivery: 'drive', page_count: 4, has_file: true,
    drive_url: 'https://drive.google.com/drive/folders/mock-folder', status: 'available',
    owner: owner(5, 'Kabir A.', 3), created_at: '2026-09-20T08:00:00', updated_at: '2026-09-20T08:00:00',
    description: 'Drive folder with 20 recorded lectures on LLMs, prompting and RAG, plus the slide decks. The sample PDF shows the first deck.' },
]

// Same shape as GET /api/admin/reports items.
export const reports = [
  { id: 1, target_type: 'listing', target_id: 6, target_title: 'Mini Fridge (45L)', target_exists: true,
    reason: 'Incorrect information', details: 'Says 45L but the photo looks much smaller.', status: 'open',
    created_at: '2026-09-12T10:00:00', resolved_at: null, reports_on_item: 1,
    reporter: { id: '2', name: 'Rhea M.', email: 'rhea@polaris.edu' },
    owner: { id: '6', name: 'Ishaan P.', email: 'ishaan@polaris.edu' } },
]

export const users = [
  { id: 1, name: 'Aashi K.', college: 'Polaris School of Technology', email: 'aashi@polaris.edu', status: 'active', role: 'admin' },
  { id: 2, name: 'Rhea M.', college: 'Polaris School of Technology', email: 'rhea@polaris.edu', status: 'active', role: 'student' },
  { id: 3, name: 'Dev S.', college: 'Northgate University', email: 'dev@northgate.edu', status: 'suspended', role: 'student' },
  { id: 4, name: 'Wren T.', college: 'Polaris School of Technology', email: 'wren@polaris.edu', status: 'active', role: 'student' },
]

export const REPORT_REASONS = ['Scam / suspicious', 'Prohibited item', 'Incorrect information', 'Spam', 'Other']
