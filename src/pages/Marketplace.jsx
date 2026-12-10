import { useRef, useState } from 'react'
import { listingsApi } from '../services/api.js'
import { useApi, useDebounced } from '../hooks/useApi.js'
import { CAMPUS_FIRST_COLLEGES, CATEGORIES, CONDITIONS } from '../data/sample.js'
import { useAuth } from '../hooks/useAuth.jsx'
import ListingCard from '../components/ListingCard.jsx'
import Reveal from '../components/Reveal.jsx'
import { CARD_GRID, SkeletonGrid } from '../components/SkeletonCard.jsx'
import EmptyState from '../components/EmptyState.jsx'
import PostRequestBanner from '../components/PostRequestBanner.jsx'
import SearchBar from '../components/SearchBar.jsx'
import { ChipRow, Select, Toggle } from '../components/FilterBar.jsx'
import RecommendationBar from '../components/RecommendationBar.jsx'
import Pagination from '../components/Pagination.jsx'
import { usePage } from '../hooks/usePage.js'
import { scrollMotion } from '../lib/motion.js'

const PAGE_SIZE = 24 // 6 rows of 4

const YOUR_CAMPUS = 'Your Campus'
const NEARBY = 'Nearby Campuses'

const PRICE_BANDS = [
  { value: 'any', label: 'Any price', min: undefined, max: undefined },
  { value: 'under500', label: 'Under ₹500', min: undefined, max: 499 },
  { value: 'mid', label: '₹500 – ₹1500', min: 500, max: 1500 },
  { value: 'over1500', label: 'Over ₹1500', min: 1501, max: undefined },
]

export default function Marketplace() {
  const { user } = useAuth()
  // Your Campus = sellers from your college. Colleges still filling up start on Nearby Campuses.
  const [scope, setScope] = useState(() => (CAMPUS_FIRST_COLLEGES.includes(user?.college) ? YOUR_CAMPUS : NEARBY))
  const onCampus = scope === YOUR_CAMPUS
  const [q, setQ] = useState('')
  const [categories, setCategories] = useState([]) // none chosen = All
  const [condition, setCondition] = useState('any')
  const [listingType, setListingType] = useState('any')
  const [band, setBand] = useState('any')
  // 'auto' = Best match while searching, Newest otherwise.
  const [sort, setSort] = useState('auto')

  const debouncedQ = useDebounced(q)
  const price = PRICE_BANDS.find((b) => b.value === band)
  const searching = debouncedQ.trim() !== ''
  const apiSort = sort === 'auto' ? (searching ? 'relevance' : 'newest') : sort
  const category = categories.join(',') || 'All' // the API takes a comma-separated list
  // Any new search/filter/sort starts again from page 1.
  const [page, setPage] = usePage([debouncedQ, category, condition, listingType, band, sort, scope].join('|'))
  const listTop = useRef(null)

  // Each category chip switches on and off by itself; All clears them.
  function toggleCategory(c) {
    setCategories((prev) => {
      if (c === 'All') return []
      return prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]
    })
  }

  function goToPage(p) {
    setPage(p)
    listTop.current?.scrollIntoView({ behavior: scrollMotion(), block: 'start' })
  }

  const { data, loading, error } = useApi(
    () =>
      listingsApi.list({
        q: debouncedQ,
        category,
        condition,
        listing_type: listingType,
        min_price: price.min,
        max_price: price.max,
        sort: apiSort,
        scope: onCampus ? 'campus' : undefined,
        page,
        page_size: PAGE_SIZE,
      }),
    [debouncedQ, category, condition, listingType, band, apiSort, scope, page]
  )

  const items = data?.items || []
  const hasFilters = Boolean(debouncedQ) || categories.length > 0 || condition !== 'any' || listingType !== 'any' || band !== 'any'

  return (
    <div className="wrap py-8 md:py-12">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="page-title">Marketplace</h1>
          <p className="mt-2 text-[17px] text-ink-soft">Find useful stuff from students around you.</p>
        </div>
        <Toggle options={[YOUR_CAMPUS, NEARBY]} value={scope} onChange={setScope} />
      </div>

      <RecommendationBar />

      <div ref={listTop} className="mb-5 flex scroll-mt-24 items-baseline justify-between gap-4">
        <h2 className="text-[26px] md:text-[32px]">{onCampus ? 'From your campus' : 'From all campuses'}</h2>
        {!loading && !error && (
          <span className="text-sm text-ink-soft">{data?.total ?? items.length} {(data?.total ?? items.length) === 1 ? 'item' : 'items'}</span>
        )}
      </div>

      <div className="mb-4 flex flex-wrap gap-4">
        <SearchBar value={q} onChange={setQ} placeholder="Search shoes, calculators, lab kits…" />
        <Select
          label="Sort listings"
          value={!searching && sort === 'newest' ? 'auto' : sort}
          onChange={setSort}
          options={[
            ...(searching
              ? [{ value: 'auto', label: 'Best match' }, { value: 'newest', label: 'Newest' }]
              : [{ value: 'auto', label: 'Newest' }]),
            { value: 'price_low', label: 'Price: Low → High' },
            { value: 'price_high', label: 'Price: High → Low' },
          ]}
        />
      </div>

      <ChipRow label="Category" className="mb-4" options={['All', ...CATEGORIES]} value={categories.length ? categories : ['All']} onChange={toggleCategory} />

      <div className="mb-8 flex flex-wrap gap-4">
        <Select label="Price" value={band} onChange={setBand} options={PRICE_BANDS.map((b) => ({ value: b.value, label: b.label }))} />
        <Select
          label="Condition"
          value={condition}
          onChange={setCondition}
          options={[{ value: 'any', label: 'Any condition' }, ...CONDITIONS.map((c) => ({ value: c, label: c }))]}
        />
        <Select
          label="Listing type"
          value={listingType}
          onChange={setListingType}
          options={[
            { value: 'any', label: 'Any listing type' },
            { value: 'sale', label: 'Sale' },
            { value: 'rent', label: 'Rent' },
            { value: 'free', label: 'Free' },
          ]}
        />
      </div>

      {loading && <SkeletonGrid />}

      {error && !loading && (
        <EmptyState
          icon="triangle-alert"
          title="Listings didn't load"
          body={error.message}
          actionLabel="Reload"
          actionTo="/marketplace"
        />
      )}

      {!loading && !error && items.length === 0 && (
        onCampus ? (
          // Nothing from their own college (yet): point them at everyone else's listings.
          <EmptyState
            icon="compass"
            title={hasFilters ? 'Nothing matching on your campus' : 'No listings from your campus yet'}
            body={`${user?.college ? `Students at ${user.college} haven't` : "Nobody from your college has"} listed ${hasFilters ? 'anything like this' : 'anything'} yet. Students at nearby campuses might have it.`}
            actionLabel="See nearby campuses →"
            onAction={() => setScope(NEARBY)}
          />
        ) : hasFilters ? (
          <EmptyState
            icon="search-x"
            title="No items found"
            body="Try another keyword, or clear some filters to see more listings."
            actionLabel="Sell an Item"
            actionTo="/sell"
          />
        ) : (
          <EmptyState
            icon="inbox"
            title="Nothing here yet"
            body="Be the first person to list something on your campus."
            actionLabel="Sell an Item"
            actionTo="/sell"
          />
        )
      )}

      {!loading && items.length > 0 && (
        <div className={CARD_GRID}>
          {items.map((l, i) => <Reveal key={l.id} i={i}><ListingCard listing={l} /></Reveal>)}
        </div>
      )}

      {!loading && !error && data?.pages > 1 && (
        <Pagination page={data.page} pages={data.pages} total={data.total} pageSize={data.page_size} onChange={goToPage} noun="listings" />
      )}

      <PostRequestBanner compact className="mt-section-sm" />
    </div>
  )
}
