import {
  $,
  $$,
  byId,
  settings,
  categories,
  icon,
  escape as esc,
  price,
  money,
  send,
  notify,
  navigation,
  filters,
  isStatic,
  SHIPPING,
  DEPARTMENTS,
} from './catalog.js'
navigation()
filters()

const drawer = $('#drawer'),
  detail = $('.detail'),
  product = byId.get(detail?.dataset.id),
  qty = $('#qty')
const load = (key) => {
  try {
    const data = JSON.parse(localStorage.getItem(key))
    if (Array.isArray(data)) return data
  } catch {}
  return []
}
let cart = [],
  saved = new Set(),
  customer = {},
  draft
function restore() {
  const rows = load('fv.cart')
  cart = []
  for (const line of rows) {
    const p = byId.get(line?.id)
    if (
      !p?.stock ||
      !Number.isInteger(line.quantity) ||
      line.quantity < 1 ||
      !(p.variants.length ? p.variants : ['']).includes(line.variant)
    )
      continue
    const quantity = Math.min(line.quantity, remaining(p))
    if (quantity) cart.push({ id: p.id, quantity, variant: line.variant })
  }
  if (JSON.stringify(rows) !== JSON.stringify(cart))
    notify('Ajustamos el carrito a las existencias disponibles.')
  saved = new Set(load('fv.saved').filter((id) => byId.has(id)))
  persist()
}
function remaining(p) {
  return 10000000 - cart.reduce((sum, row) => sum + (p.id === row.id ? row.quantity : 0), 0)
}
function persist() {
  try {
    localStorage.setItem('fv.cart', JSON.stringify(cart))
    localStorage.setItem('fv.saved', JSON.stringify([...saved]))
  } catch {}
  $('#count').textContent = cart.reduce((sum, row) => sum + row.quantity, 0)
  $('#saved').hidden = !saved.size
  $$('[data-fav]').forEach((btn) => {
    const id = btn.dataset.fav,
      active = saved.has(id)
    btn.setAttribute('aria-pressed', active)
    btn.setAttribute(
      'aria-label',
      (active ? 'Quitar de favoritos · ' : 'Guardar en favoritos · ') + byId.get(id).name,
    )
  })
  updatePrice()
}
function updatePrice() {
  if (!product) return
  const count = qty && qty.validity.valid && qty.valueAsNumber ? qty.valueAsNumber : 1
  const unit = price(product, count)
  if (unit) $('#price').textContent = money(unit)
  if (qty) {
    $('[data-step="-1"]').disabled = count <= 1
    $('[data-step="1"]').disabled = count >= 10000000
    $('#line-total').textContent = unit
      ? 'Subtotal · ' + money(unit * count)
      : 'Confirmamos el precio según la cantidad por WhatsApp.'
  }
  if (!product.tiers.length) return
  const tiers =
    product.tiers[0].min === 1 ? product.tiers : [{ min: 1, price: product.price }, ...product.tiers]
  $('#tiers').innerHTML = tiers
    .map((t, i) => {
      const next = tiers[i + 1]?.min
      const label =
        next === undefined ? t.min + ' o más' : next === t.min + 1 ? t.min : t.min + ' – ' + (next - 1)
      return `<div class="row ${count >= t.min && (!next || count < next) ? 'selected' : ''}"><span>${label} uds.</span><strong>${money(t.price)} c/u</strong></div>`
    })
    .join('')
}
if (qty) {
  qty.required = true
  qty.oninput = updatePrice
  qty.onchange = () => {
    qty.value = Math.max(1, Math.min(10000000, Math.floor(qty.valueAsNumber || 1)))
    updatePrice()
  }
}
restore()
window.addEventListener('pageshow', (event) => {
  if (event.persisted) restore()
})
window.addEventListener('storage', (event) => {
  if (['fv.cart', 'fv.saved'].includes(event.key)) {
    restore()
    drawer.close()
  }
})
$('#more')?.addEventListener('click', persist)
$('.filters')?.addEventListener('input', persist)
if (!$('#filter-query')) $('#query').addEventListener('input', persist)
$('#reset')?.addEventListener('click', persist)

function show(title, body, footer = '', mode = '') {
  drawer.className = mode
  drawer.innerHTML = `<div class="dialog-top row"><h2 id="drawer-title">${esc(title)}</h2>
    <button type="button" class="round" data-close aria-label="Cerrar">${icon('close')}</button></div>
    <div class="dialog-body">${body}</div>${footer ? '<div class="dialog-bottom">' + footer + '</div>' : ''}`
  if (!drawer.open) drawer.showModal()
  $('[data-close]', drawer).focus({ preventScroll: true })
}
const remove = (attr, label) =>
  `<button class="round" ${attr} aria-label="${esc(label)}">${icon('trash')}</button>`
const thumbnail = (p) =>
  p.images.length
    ? `<img alt="" src="${esc(p.images[0])}">`
    : `<div class="mini-art">${icon('photo')}</div>`
const productLink = (p) => `<a href="/producto/${p.id}">${esc(p.name)}</a>`
const empty = (type, title, text) =>
  `<div class="empty">${icon(type)}<h3>${title}</h3><p>${text}</p><a class="primary" href="/catalogo">Explorar catálogo</a></div>`
function favorites() {
  show(
    'Mis favoritos',
    saved.size
      ? [...saved]
          .map((id) => {
            const p = byId.get(id)
            return `<div class="cart-item">${thumbnail(p)}<div>${productLink(p)}
    <div class="row">${p.stock ? money(price(p)) : 'Agotado'}${remove('data-fav="' + id + '"', 'Quitar de favoritos')}</div></div></div>`
          })
          .join('')
      : empty('heart', 'Guarda tus favoritos', 'Toca el corazón en una ficha para encontrarla aquí.'),
  )
}
function menu() {
  const arrivals = byId.size ? '/#novedades' : '/catalogo?orden=recientes'
  const featured = [...byId.values()].some((product) => product.featured)
    ? '/#destacados'
    : '/catalogo?destacados=1'
  show(
    'Menú',
    `<nav class="menu-links"><a href="/">Inicio</a><a href="/catalogo">Catálogo completo</a><a href="${arrivals}">Novedades</a><a href="${featured}">Destacados</a><h3>Categorías</h3>` +
      categories
        .map((c) => `<a href="/categoria/${c.slug}">${esc(c.name)}${icon('next')}</a>`)
        .join('') +
      '</nav>',
  )
}
let checking = false
async function validate(next) {
  if (checking) return false
  checking = true
  try {
    await send('quote', { items: next })
    return true
  } catch (error) {
    if (drawer.open && $('.error', drawer)) $('.error', drawer).textContent = error.message
    else notify(error.message)
    return false
  } finally {
    checking = false
  }
}
async function add(id) {
  const p = byId.get(id)
  if (product !== p && p.variants.length) {
    location.assign('/producto/' + id)
    return
  }
  const quantity = product === p ? qty.valueAsNumber : 1
  const variant = product === p ? $('#variant')?.value || '' : ''
  if (product === p && !qty.reportValidity()) return
  if (remaining(p) < quantity) {
    if (!remaining(p)) basket('Ya tienes todas las unidades disponibles de este artículo.')
    else notify('Puedes agregar hasta ' + remaining(p) + ' unidades más.')
    return
  }
  const next = cart.map((row) => ({ ...row }))
  const line = next.find((row) => row.id === id && row.variant === variant)
  if (line) line.quantity += quantity
  else next.push({ id, quantity, variant })
  if (!(await validate(next))) return
  cart = next
  persist()
  basket()
}
// Productos + envío fijo. Sin precio en algún artículo, el total queda por confirmar.
const totals = (sum) =>
  `<div class="row sub"><span>Productos</span><span>${sum ? money(sum) : 'Por cotizar'}</span></div>
  <div class="row sub"><span>Envío</span><span>${money(SHIPPING)}</span></div>
  <div class="row"><span>Total</span><span>${sum ? money(sum + SHIPPING) : 'Por cotizar'}</span></div>`
function basket(warning = '') {
  if (!cart.length) {
    show(
      'Mi carrito',
      empty('bag', 'Tu carrito está vacío', 'Agrega productos y solicita tu cotización por WhatsApp.'),
    )
    return
  }
  let sum = 0,
    complete = true
  const body = cart
    .map(({ id, quantity, variant }, i) => {
      const p = byId.get(id),
        unit = price(p, quantity),
        subtotal = unit * quantity
      sum += subtotal
      if (!unit) complete = false
      return `<div class="cart-item">${thumbnail(p)}<div>${productLink(p)}
      <div class="small">${esc(variant)} ${unit ? money(unit) + ' c/u' : 'Precio a consultar'}</div>
      <div class="row"><div class="stepper">
      <button data-change="-1" data-index="${i}" aria-label="Restar unidad" ${quantity === 1 ? 'disabled' : ''}>${icon('minus')}</button>
      <input type="number" data-line="${i}" min="1" inputmode="numeric" max="${remaining(p) + quantity}" value="${quantity}" aria-label="Cantidad de ${esc(p.name)}">
      <button data-change="1" data-index="${i}" aria-label="Sumar unidad" ${!remaining(p) ? 'disabled' : ''}>${icon('plus')}</button></div>
      ${unit ? '<strong>' + money(subtotal) + '</strong>' : ''}
      ${remove('data-remove="' + i + '"', 'Eliminar ' + p.name)}</div></div></div>`
    })
    .join('')
  show(
    'Mi carrito',
    body,
    `${totals(complete ? sum : 0)}
    <p class="small">${complete ? 'Importes en USD.' : 'Confirmamos el precio de los productos por WhatsApp.'} La disponibilidad se confirma por WhatsApp.</p>
    <div role="alert" class="error">${esc(warning)}</div><button class="primary" data-checkout ${!settings.whatsapp ? 'disabled' : ''}>Continuar con el pedido ${icon('arrow')}</button>`,
    'basket',
  )
}
async function change(i, value) {
  const previousFocus = document.activeElement
  const line = cart[i],
    max = remaining(byId.get(line.id)) + line.quantity
  const requested = Math.max(1, Math.min(max, Math.floor(value || 1)))
  if (requested > line.quantity) {
    const next = cart.map((row) => (row === line ? { ...row, quantity: requested } : row))
    if (!(await validate(next))) {
      const input = $('[data-line="' + i + '"]')
      if (input) input.value = line.quantity
      return
    }
    if (cart[i] !== line || !drawer.open || !drawer.classList.contains('basket')) return
  }
  line.quantity = requested
  const old = $('.dialog-body').scrollTop
  persist()
  basket(value > max ? 'Solo hay ' + max + ' unidades disponibles para esta línea.' : '')
  $('.dialog-body').scrollTop = old
  if (previousFocus?.dataset.line === String(i) || previousFocus?.dataset.index === String(i)) {
    const control = previousFocus.dataset.change
    const step = control && $(`[data-index="${i}"][data-change="${control}"]:not(:disabled)`, drawer)
    const nextFocus = step || $(`[data-line="${i}"]`, drawer)
    nextFocus?.focus({ preventScroll: true })
  }
}
const info = (key, label, auto, max, required = false) =>
  `<label>${label}<input type="${key === 'phone' ? 'tel' : 'text'}" autocomplete="${auto}" name="${key}" value="${esc(customer[key] || '')}" maxlength="${max}" ${required ? 'required' : ''}></label>`
const departments = () =>
  `<label>Departamento<select name="department" required><option value="">Elige tu departamento</option>${DEPARTMENTS.map(
    (d) => `<option ${customer.department === d ? 'selected' : ''}>${d}</option>`,
  ).join('')}</select></label>`
async function checkout(button) {
  button.disabled = true
  const items = cart.map((item) => ({ ...item })),
    view = JSON.stringify(items)
  try {
    const quote = await send('quote', { items })
    if (!drawer.open || !button.isConnected || view !== JSON.stringify(cart)) return
    const summary = quote.lines
      .map(
        (l) =>
          `<p class="small">${l.quantity} × ${esc(l.name)} ${esc(l.variant)} · ${l.price ? money(l.price) + ' c/u = ' + money(l.subtotal) : 'precio por confirmar'}</p>`,
      )
      .join('')
    show(
      'Datos de entrega',
      `<form class="client">
      <p><b>Tu pedido</b></p>${summary}<div class="order-totals">${totals(quote.total)}</div>
      ${info('name', 'Nombre completo', 'name', 120, true)}${info('phone', 'Teléfono', 'tel', 32, true)}
      ${departments()}${info('municipality', 'Municipio', 'address-level2', 80, true)}
      ${info('address', 'Dirección', 'street-address', 200, true)}
      ${info('reference', 'Punto de referencia (opcional)', 'off', 200)}
      ${info('business', 'Negocio (opcional)', 'organization', 160)}
      <label>Notas (opcional)<textarea rows="2" maxlength="1000" name="notes">${esc(customer.notes || '')}</textarea></label>
      <p class="small">${isStatic ? 'Tus datos solo se usan para preparar el mensaje.' : 'FV Stock guardará tus datos para atender esta solicitud.'} Revisa y envía el mensaje en WhatsApp. No se cobra ni se reserva inventario aquí.</p>
      <div class="error" role="alert"></div><button class="primary">${icon('wa')} Preparar pedido por WhatsApp</button>
      <button class="secondary" type="button" data-open="cart">Volver al carrito</button></form>`,
    )
    const form = $('.client')
    form.oninput = () => (customer = Object.fromEntries(new FormData(form)))
    form.onsubmit = async (event) => {
      event.preventDefault()
      customer = Object.fromEntries(new FormData(form))
      const data = { items, customer, total: quote.total, prices: quote.lines.map((l) => l.price) }
      const key = JSON.stringify(data)
      if (draft?.key !== key) draft = { key, id: crypto.randomUUID() }
      const submit = $('.primary', form)
      submit.disabled = true
      try {
        const order = await send('orders', { ...data, request_id: draft.id })
        if (!form.isConnected || !drawer.open) return
        show(
          'Pedido listo',
          `<p>Envía el mensaje a FV Stock para confirmar precios y disponibilidad.${isStatic ? '' : ' Tu solicitud queda pendiente.'}</p>
        <a class="primary whatsapp" target="_blank" rel="noopener noreferrer" href="${esc(order.url)}">${icon('wa')} Abrir WhatsApp</a>
        <button class="secondary" data-copy>Copiar mensaje</button><button class="secondary" data-clear>Iniciar otro pedido</button><p class="small" id="copy-msg"></p>`,
        )
        $('[data-copy]').onclick = async () => {
          try {
            await navigator.clipboard.writeText(order.message)
            $('#copy-msg').textContent = 'Mensaje copiado.'
          } catch {
            $('#copy-msg').textContent = order.message
          }
        }
      } catch (error) {
        $('.error', form).textContent = error.message
        submit.disabled = false
      }
    }
  } catch (error) {
    if (button.isConnected) $('.error', drawer).textContent = error.message
  } finally {
    button.disabled = false
  }
}

drawer.addEventListener('change', (event) => {
  if (event.target.matches('[data-line]')) change(+event.target.dataset.line, event.target.valueAsNumber)
})
drawer.addEventListener('click', (event) => {
  if (
    (event.target === drawer && event.clientX < drawer.getBoundingClientRect().left) ||
    event.target.closest('.menu-links a')
  )
    drawer.close()
})
document.addEventListener('click', (event) => {
  const btn = event.target.closest('button')
  if (!btn || btn.disabled) return
  const d = btn.dataset
  if ('close' in d) drawer.close()
  if ('add' in d) add(d.add)
  if ('step' in d) {
    qty.value = Number(qty.value) + Number(d.step)
    qty.onchange()
  }
  if ('fav' in d) {
    saved.has(d.fav) ? saved.delete(d.fav) : saved.add(d.fav)
    persist()
    if (drawer.open) favorites()
  }
  if ('thumb' in d) {
    $('.gallery .media img').src = product.images[Number(d.thumb)]
    $$('[data-thumb]').forEach((el) => el.setAttribute('aria-pressed', el === btn))
  }
  if (d.open === 'zoom')
    show(
      product.name,
      `<button type="button" class="zoom-picture" data-magnify aria-label="Ampliar fotografía" aria-pressed="false"><img src="${esc($('.gallery .media img').src)}" alt=""></button>`,
      '',
      'zoom',
    )
  if ('magnify' in d) {
    const enlarged = btn.classList.toggle('enlarged')
    btn.setAttribute('aria-pressed', enlarged)
  }
  if (d.open === 'cart') basket()
  if (d.open === 'favorites') favorites()
  if (d.open === 'menu') menu()
  if ('change' in d) change(+d.index, cart[d.index].quantity + Number(d.change))
  if ('remove' in d) {
    cart.splice(+d.remove, 1)
    persist()
    basket()
  }
  if ('checkout' in d) checkout(btn)
  if ('clear' in d) {
    cart = []
    customer = {}
    draft = null
    persist()
    drawer.close()
  }
})
