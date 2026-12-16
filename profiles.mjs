// Profiles construct destinations themselves. Never accept arbitrary URLs from clients.
const uuid = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'
const allowed = [
  { pattern: /^\/manga$/, keys: ['title', 'limit', 'offset', 'includes[]', 'contentRating[]'] },
  { pattern: new RegExp(`^/manga/${uuid}/feed$`), maxLimit: 500, keys: ['limit', 'offset', 'includes[]', 'order[chapter]', 'includeExternalUrl', 'includeEmptyPages'] },
  { pattern: new RegExp(`^/at-home/server/${uuid}$`), keys: [] },
]
export function resolveProfile(name, path, query) {
  if (name === 'webtoon') {
    const search = /^\/(?:en|es)\/search$/.test(path)
    const list = /^\/(?:en|es)\/[a-z0-9-]+\/[a-z0-9-]+\/list$/i.test(path)
    const viewer = /^\/(?:en|es)\/[a-z0-9-]+\/[a-z0-9-]+\/[a-z0-9-]+\/viewer$/i.test(path)
    if (!search && !list && !viewer) return null
    const allowedKeys = search ? ['keyword'] : viewer ? ['title_no', 'episode_no'] : ['title_no', 'page']
    const seen = new Set()
    for (const [key, value] of query) {
      if (!allowedKeys.includes(key) || seen.has(key) || !value || value.length > 200) return null
      if (key !== 'keyword' && !/^[1-9]\d{0,8}$/.test(value)) return null
      seen.add(key)
    }
    if (search ? !seen.has('keyword') : !seen.has('title_no') || (viewer && !seen.has('episode_no'))) return null
    const url = new URL(path, 'https://www.webtoons.com')
    url.search = query.toString()
    return { url: url.href, origin: url.origin, format: 'html', directFirst: true, cacheMs: search ? 120_000 : list ? 300_000 : 30_000 }
  }
  if (name === 'animejara') {
    if (!(/^\/catalogo\/$/.test(path) || /^\/(?:anime|episode|movie)\/[a-z0-9-]+\/$/i.test(path))) return null
    for (const [key, value] of query) if (key !== 'q' || value.length > 200 || path !== '/catalogo/') return null
    const url = new URL(path, 'https://animejara.com')
    url.search = query.toString()
    return { url: url.href, origin: url.origin, format: 'html' }
  }
  if (name !== 'mangadex') return null
  const rule = allowed.find(item => item.pattern.test(path))
  if (!rule) return null
  for (const [key, value] of query) {
    if (!rule.keys.includes(key) || value.length > 200) return null
    if ((key === 'limit' || key === 'offset') && !/^\d{1,5}$/.test(value)) return null
    if (key === 'limit' && (+value < 1 || +value > (rule.maxLimit || 100))) return null
    if (key === 'includes[]' && !['cover_art', 'scanlation_group'].includes(value)) return null
    if (key === 'contentRating[]' && !['safe', 'suggestive', 'erotica'].includes(value)) return null
    if (key === 'order[chapter]' && !['asc', 'desc'].includes(value)) return null
    if (['includeExternalUrl', 'includeEmptyPages'].includes(key) && value !== '0') return null
  }
  const url = new URL(path, 'https://api.mangadex.org')
  url.search = query.toString()
  return { url: url.href, origin: url.origin, format: 'json', mangaDexChallenge: true }
}
