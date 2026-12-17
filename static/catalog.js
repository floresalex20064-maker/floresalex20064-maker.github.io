export const $ = (selector, node = document) => node.querySelector(selector)
export const $$ = (selector, node = document) => Array.from(node.querySelectorAll(selector))
export const { products, categories, settings } = JSON.parse($('#catalog-data').textContent)
export const byId = new Map(products.map((p) => [p.id, p]))
export const icon = (name) => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`
export const escape = (str) =>
  String(str).replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch],
  )
export const price = (p, q = 1) => p.tiers.findLast((t) => q >= t.min)?.price ?? p.price
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
export const money = (value) => (value ? usd.format(value / 100) : 'Por cotizar')
export const motion = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
export function notify(text) {
  const toast = $('#toast')
  toast.textContent = text
  toast.hidden = false
  clearTimeout(toast.timer)
  toast.timer = setTimeout(() => (toast.hidden = true), 3400)
}
// Sitio estático: sin servidor. El total se calcula aquí y el pedido se envía
// por WhatsApp. FV Stock confirma precios y existencias en la conversación.
export const isStatic = document.body.dataset.static === '1'
// Envío fijo en centavos USD. Mantener igual que SHIPPING en orders.py.
export const SHIPPING = 350
export const DEPARTMENTS = [
  'Ahuachapán',
  'Cabañas',
  'Chalatenango',
  'Cuscatlán',
  'La Libertad',
  'La Paz',
  'La Unión',
  'Morazán',
  'San Miguel',
  'San Salvador',
  'San Vicente',
  'Santa Ana',
  'Sonsonate',
  'Usulután',
]
function localQuote(items) {
  if (!Array.isArray(items) || !items.length) throw new Error('El carrito está vacío.')
  const merged = new Map()
  for (const item of items) {
    const key = item.id + '\u0000' + (item.variant || '')
    merged.set(key, { ...item, quantity: (merged.get(key)?.quantity || 0) + item.quantity })
  }
  const lines = [...merged.values()].map(({ id, variant = '', quantity }) => {
    const p = byId.get(id)
    if (!p || !p.stock) throw new Error('Un producto ya no está disponible. Actualiza el carrito.')
    if (!(p.variants.length ? p.variants : ['']).includes(variant))
      throw new Error('Selecciona una variante válida de ' + p.name + '.')
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10000000)
      throw new Error('Revisa la cantidad de ' + p.name + '.')
    const unit = price(p, quantity) || 0
    return { id, name: p.name, variant, quantity, price: unit, subtotal: unit * quantity }
  })
  let total = lines.reduce((sum, l) => sum + l.subtotal, 0)
  if (lines.some((l) => !l.price)) total = 0
  return { lines, total, requires_quote: !total }
}
const usdText = (cents) =>
  '$' + Math.floor(cents / 100).toLocaleString('en-US') + '.' + String(cents % 100).padStart(2, '0')
// Mismo formato que _whatsapp en orders.py.
export function orderMessage(c, lines, total) {
  const msg = [
    'Hola FV Stock, quisiera confirmar este pedido.',
    '',
    'Nombre: ' + c.name,
    'Teléfono: ' + c.phone,
  ]
  if (c.business) msg.push('Negocio: ' + c.business)
  if (c.department) msg.push('Departamento: ' + c.department)
  if (c.municipality) msg.push('Municipio: ' + c.municipality)
  if (c.address) msg.push('Dirección: ' + c.address)
  if (c.reference) msg.push('Punto de referencia: ' + c.reference)
  msg.push('', '*Artículos*')
  for (const l of lines) {
    const label = l.name + (l.variant ? ' (' + l.variant + ')' : '')
    msg.push(
      l.price
        ? `• ${l.quantity} × ${label} — ${usdText(l.price)} c/u = ${usdText(l.subtotal)}`
        : `• ${l.quantity} × ${label} — precio por confirmar`,
    )
  }
  msg.push(
    '',
    'Subtotal productos: ' + (total ? usdText(total) : 'por confirmar'),
    'Envío: ' + usdText(SHIPPING),
    total ? `*Total: ${usdText(total + SHIPPING)}*` : '*Total: por confirmar*',
  )
  if (c.notes) msg.push('', 'Notas: ' + c.notes)
  return msg.join('\n')
}
function localOrder({ items, customer }) {
  const field = (key) => String(customer?.[key] || '').trim()
  const c = Object.fromEntries(
    ['name', 'phone', 'business', 'department', 'municipality', 'address', 'reference', 'notes'].map(
      (key) => [key, field(key)],
    ),
  )
  if (!c.name) throw new Error('Escribe tu nombre.')
  const digits = c.phone.replace(/[^0-9]/g, '').length
  if (!/^[+]?[ ()0-9.-]+$/.test(c.phone) || digits < 7 || digits > 15)
    throw new Error('Revisa tu teléfono de contacto (7 a 15 dígitos).')
  if (!DEPARTMENTS.includes(c.department)) throw new Error('Elige tu departamento.')
  if (!c.municipality) throw new Error('Escribe tu municipio.')
  if (!c.address) throw new Error('Escribe tu dirección.')
  if (!settings.whatsapp) throw new Error('FV Stock aún no ha configurado el WhatsApp de pedidos.')
  const { lines, total } = localQuote(items)
  const message = orderMessage(c, lines, total)
  return {
    id: '',
    message,
    url: 'https://wa.me/' + settings.whatsapp + '?text=' + encodeURIComponent(message),
  }
}
export async function send(path, data) {
  if (isStatic) return path === 'quote' ? localQuote(data.items) : localOrder(data)
  const res = await fetch('/api/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': document.body.dataset.csrf },
    body: JSON.stringify(data),
  })
  const out = await res.json().catch(() => null)
  if (!res.ok || !out)
    throw new Error(out?.error || 'No se pudo verificar tu pedido. Vuelve a intentarlo.')
  return out
}
const norm = (s) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '')
const aliases = {
  audio: 'audifonos bocinas',
  entretenimiento: 'consolas juegos entretenimiento',
  vehiculos: 'carros autos',
  carga: 'accesorios de carga',
}
const index = new Map(
  products.map((p) => [
    p.id,
    norm(
      [
        p.name,
        p.model,
        p.id.slice(-6),
        categories.find((c) => c.slug === p.category)?.name,
        aliases[p.category],
      ].join(' '),
    ),
  ]),
)
const matches = (p, query) =>
  query
    .trim()
    .split(/\s+/)
    .every((word) => index.get(p.id).includes(norm(word)))

export function navigation() {
  const root = document.documentElement
  const [r, g, b] = settings.accent
    .slice(1)
    .match(/../g)
    .map((hex) => parseInt(hex, 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  if (0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179) {
    root.style.setProperty('--on-accent', '#101012')
    root.style.setProperty('--link', 'color-mix(in srgb,var(--accent),black 54%)')
  }
  const dropdown = $('#dropdown'),
    toggle = $('#toggle-cats'),
    query = $('#query'),
    suggest = $('#suggest')
  const open = (show) => {
    dropdown.hidden = !show
    toggle.setAttribute('aria-expanded', show)
  }
  toggle.onclick = () => open(dropdown.hidden)
  document.addEventListener('click', (event) => {
    if (!event.target.closest('.nav-cats')) open(false)
    if (!event.target.closest('.search')) suggest.hidden = true
  })
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (!dropdown.hidden && dropdown.contains(document.activeElement)) toggle.focus()
      if (!suggest.hidden && suggest.contains(document.activeElement)) query.focus()
      open(false)
      suggest.hidden = true
    }
    if (event.key === 'ArrowDown' && event.target === query && !suggest.hidden) {
      event.preventDefault()
      $('a', suggest)?.focus()
    }
  })
  query.onfocus = query.oninput = () => {
    const term = query.value.trim()
    suggest.hidden = !term
    if (!term) return
    const found = products.filter((p) => matches(p, term))
    suggest.innerHTML = found.length
      ? found
          .slice(0, 5)
          .map(
            (p) =>
              `<a href="/producto/${p.id}">${escape(p.name)}<strong>${money(price(p))}</strong></a>`,
          )
          .join('') +
        `<a class="all" href="/catalogo?q=${encodeURIComponent(term)}">Ver resultados (${found.length}) ${icon('arrow')}</a>`
      : '<span>Sin resultados. Prueba con otro modelo.</span>'
  }
  const slides = $$('.slide'),
    dots = $$('[data-slide]')
  let slide = 0
  function show(n) {
    slide = (n + slides.length) % slides.length
    slides.forEach((s, i) => (s.hidden = i !== slide))
    dots.forEach((d, i) => d.setAttribute('aria-pressed', i === slide))
  }
  dots.forEach((d, i) => (d.onclick = () => show(i)))
  $$('.hero [data-dir]').forEach((btn) => (btn.onclick = () => show(slide + Number(btn.dataset.dir))))
  if (slides.length > 1) {
    const hero = $('.hero')
    let x, y
    hero.addEventListener(
      'touchstart',
      (e) => {
        x = e.touches[0].clientX
        y = e.touches[0].clientY
      },
      { passive: true },
    )
    hero.addEventListener('touchend', (e) => {
      const dx = x - e.changedTouches[0].clientX,
        dy = y - e.changedTouches[0].clientY
      if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.5) show(slide + Math.sign(dx))
    })
  }
  $$('.shelf').forEach((section) => {
    const rail = $('.rail', section),
      [prev, next] = $$('[data-dir]', section)
    const sync = () => {
      prev.disabled = rail.scrollLeft <= 1
      next.disabled = rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 1
      prev.parentElement.hidden = prev.disabled && next.disabled
    }
    for (const btn of [prev, next])
      btn.onclick = () => {
        const stride = rail.firstElementChild.offsetWidth + parseFloat(getComputedStyle(rail).columnGap)
        rail.scrollBy({
          left:
            Math.max(1, Math.round(rail.clientWidth / stride) - 1) * stride * Number(btn.dataset.dir),
          behavior: motion,
        })
      }
    rail.onscroll = sync
    new ResizeObserver(sync).observe(rail)
    sync()
  })
}

export function filters() {
  const grid = $('.grid')
  if (!grid) return
  const params = new URLSearchParams(location.search)
  const field = $('#filter-query') || $('#query'),
    cat = $('#category'),
    sort = $('#sort'),
    stock = $('#available'),
    featured = $('#featured'),
    reset = $('#reset'),
    more = $('#more')
  const cards = new Map($$('.card', grid).map((node) => [node.dataset.pid, node]))
  const current = document.body.dataset.category
  if (field.id === 'query') {
    field.onfocus = null
    $('#search').onsubmit = (event) => {
      event.preventDefault()
      field.blur()
      $('.filters').scrollIntoView({ behavior: motion })
    }
    field.placeholder = current ? 'Buscar en esta categoría' : 'Buscar en el catálogo'
  }
  field.value = params.get('q') || ''
  cat.value = current
  if (['menor', 'mayor', 'nombre'].includes(params.get('orden'))) sort.value = params.get('orden')
  featured.checked = params.get('destacados') === '1'
  stock.checked = params.get('stock') === '1'
  let limit = 16
  const refresh = (expand = false) => {
    limit = expand ? limit + 16 : 16
    const rows = products.filter(
      (p) =>
        (!cat.value || p.category === cat.value) &&
        (!stock.checked || p.stock) &&
        (!featured.checked || p.featured) &&
        matches(p, field.value),
    )
    if (sort.value === 'nombre')
      rows.sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }))
    if (['menor', 'mayor'].includes(sort.value))
      rows.sort(
        (a, b) =>
          Number(!price(a)) - Number(!price(b)) ||
          (price(a) - price(b)) * (sort.value === 'menor' ? 1 : -1),
      )
    grid.replaceChildren(...rows.slice(0, limit).map((p) => cards.get(p.id)))
    $('#result-count').textContent = rows.length === 1 ? '1 producto' : rows.length + ' productos'
    reset.hidden = !(
      field.value ||
      cat.value ||
      stock.checked ||
      featured.checked ||
      sort.value !== 'recientes'
    )
    $('#zero').hidden = !!rows.length
    more.hidden = limit >= rows.length
    if (location.pathname !== '/') {
      const next = new URLSearchParams()
      if (field.value) next.set('q', field.value)
      if (sort.value !== 'recientes') next.set('orden', sort.value)
      if (featured.checked) next.set('destacados', '1')
      if (stock.checked) next.set('stock', '1')
      const path = cat.value ? '/categoria/' + cat.value : '/catalogo'
      if (cat.value !== current) {
        location.assign(path + (next.size ? '?' + next : ''))
        return
      }
      history.replaceState(null, '', path + (next.size ? '?' + next : ''))
    }
  }
  for (const input of [field, cat, sort, stock, featured]) input.oninput = () => refresh()
  reset.onclick = () => {
    field.value = cat.value = ''
    sort.value = 'recientes'
    stock.checked = featured.checked = false
    refresh()
  }
  if (field.id === 'query')
    field.addEventListener('input', () => {
      if (window.scrollY > $('.filters').getBoundingClientRect().top + window.scrollY)
        $('.filters').scrollIntoView()
    })
  more.onclick = () => refresh(true)
  refresh()
}
