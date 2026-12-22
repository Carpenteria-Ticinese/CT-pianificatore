/* ═══════════════════════════════════════════════════════════════════════════
   Calendario (pianificatore cantieri) — APP (pagina)
   I calcoli stanno in calcoli.js (PLC), il database in dati.js (PLD).
   Qui: disegno delle viste, pannelli, scheda commessa, avvisi, impostazioni.
   Regola: AVVISA, NON BLOCCA MAI. Ogni modifica che tocca più giorni si
   conferma prima.
   Commesse: nome, numero, indirizzo e stato si LEGGONO da Anagrafiche (tabella
   cantieri) e non si scrivono mai; pl_commesse tiene solo il piano. Persone:
   lette da operai (escluse quelle con fine rapporto passata).
   v6: ST.persone = solo Dipendenti (Riempi, assenze, ferie da recuperare,
   «senza lavoro»); ST.esterni = Esterni, nel loro gruppo con il nome della
   ditta, assegnati solo a mano (pannello Assegna, trascinare).
   v14: terza vista «📋 Elenco» (ST.vista = 'elenco'): tutte le commesse in righe,
   per data d'inizio, con filtri, ricerca e stampa A4 (sezione «Elenco»).
   v15: spunte degli stati e gruppi nell'ordine di Umberto; «✏️ Cambia stato» della
   commessa SOLO con la funzione di Anagrafiche (sezione «Cambia stato»): il
   Calendario non scrive mai su cantieri. Il vecchio cantieri.stato non si usa più.
   ═══════════════════════════════════════════════════════════════════════════ */
'use strict'
var C = window.PLC, V = window.PLViaggio, D = window.PLD
var O = window.CTOffertaOre    // v4: «Carica offerta Excel» (js/offerta_ore.js)

var ST = {
  dati: null, profilo: null, email: '',
  vista: 'cantieri', zoom: 'mese', ancora: C.oggiIso(), pagina: 'piano', mostraArchivio: false,
  cal: null, nomi: {}, persone: [], esterni: [], esterniSet: {}, perId: {}, capPer: {}, assPer: {}, rie: {},
  meteoMap: {}, magazzino: null, coda: [], avvisi: [],
  // v14 · filtri della vista «📋 Elenco»: restano quando si cambia vista. v15: spunte degli stati e periodo
  // ricordati sul dispositivo (localStorage), ricerca e persona solo nella sessione del browser.
  elenco: { cerca: '', stati: null, periodo: 'tutto', persona: '' }
}
var PALETTE = ['#2d6a4f', '#1d4ed8', '#b45309', '#7c3aed', '#be123c', '#0f766e', '#4d7c0f', '#c2410c', '#0369a1', '#a21caf']
var STAZIONI = { MAG: 'Magadino', LUG: 'Lugano' }
// Stato del PIANO (pl_commesse.stato). «In corso» della commessa si legge da
// Anagrafiche (cantieri.stato_commessa): qui non si propone più.
var STATI_PIANO = ['Bozza', 'Confermato', 'Finito']

// ── Utilità ─────────────────────────────────────────────────────────────────
function $(id) { return document.getElementById(id) }
function esc(s) {
  return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  })
}
function f(n, d) { return C.fmtNum(n, d) }
function fOre(n) { return C.fmtOre(n) }
function gAnno(iso) { return iso ? C.fmtGiorno(iso) + '.' + iso.slice(0, 4) : '–' }
function toast(msg, ko) {
  var t = document.createElement('div')
  t.className = 'msg' + (ko ? ' ko' : '')
  // ⚠️ davanti a ogni errore, anche se comincia con una lettera accentata o «» (riserva R4); mai due volte
  t.textContent = (ko && !/^\s*⚠/.test(msg) ? '⚠️ ' : '') + msg
  $('toast').appendChild(t)
  while ($('toast').children.length > 3) $('toast').firstChild.remove()   // al massimo 3: non coprono lo schermo
  setTimeout(function () { t.remove() }, ko ? 7000 : 3500)
  if (ko && avvisoVicino(msg)) t.remove()   // c'è il riquadro accanto al tasto: il messaggio in basso non serve (e non lo copre)
}
// ── Avviso vicino al tasto (regola di Umberto del 7.12.2026) ───────────────────
// Un avviso compare ANCHE accanto al tasto o al CAMPO che ha fatto partire l'azione (riserva R3 del controllo 21.12):
// riquadro giallo con ⚠️ e la scritta, e il tasto «OK, ho capito» lì. Resta finché non lo chiudi (o finché rifai
// l'azione da lì); la pagina scorre da sola quel tanto che basta per vederlo (1366 px e telefono). Al suo posto non
// c'è il messaggio in basso. Senza un'origine (es. trascinare) resta solo il messaggio in basso.
// Origine = tasto cliccato, oppure campo cambiato (evento «change», anche con Tab) o con Invio. Gli eventi si
// guardano in cattura, quindi PRIMA del codice che poi dà l'avviso.
var _origine = { el: null, il: 0 }
function segnaOrigine(el) {
  _origine = { el: el, il: performance.now() }
  var vecchio = avvisoDi(el)
  if (vecchio) vecchio.remove()   // azione rifatta da lì: l'avviso vecchio va via
}
document.addEventListener('click', function (e) {
  var t = e.target && e.target.closest && e.target.closest('button, input, select, textarea')
  if (t && t.closest('.avviso-vicino')) return
  if (t && t.matches('button')) { segnaOrigine(t); return }
  if (!t) _origine = { el: null, il: 0 }   // clic fuori da tasti e campi (cella, sfondo): l'avviso dopo non è di un tasto
}, true)
document.addEventListener('change', function (e) {
  var t = e.target
  if (t && t.matches && t.matches('input, select, textarea') && !t.closest('.avviso-vicino')) segnaOrigine(t)
}, true)
document.addEventListener('keydown', function (e) {
  var t = e.target
  if (e.key === 'Enter' && t && t.matches && t.matches('input, select')) segnaOrigine(t)
}, true)
document.addEventListener('dragstart', function () { _origine = { el: null, il: 0 } }, true)   // trascinare: solo il messaggio in basso
// Dove va l'avviso: sotto la riga dei tasti; in una riga di elenco (li) in fondo alla riga; in una tabella in una
// riga nuova sotto la sua; un campo sotto il suo riquadro (.campo); altrimenti subito dopo.
function postoAvviso(el) {
  var r = el.closest('.riga-bottoni')
  if (r) return { el: r, dove: 'afterend' }
  var li = el.closest('li')
  if (li) return { el: li, dove: 'beforeend' }
  var tr = el.closest('tr')
  if (tr) return { el: tr, dove: 'afterend', riga: true }
  var campo = el.closest('.campo')
  if (campo) return { el: campo, dove: 'afterend' }
  return { el: el, dove: 'afterend' }
}
// l'avviso (o la riga di tabella che lo contiene) già messo per questa origine
function avvisoDi(el) {
  var p = postoAvviso(el)
  var x = p.dove === 'afterend' ? p.el.nextElementSibling : p.el.lastElementChild
  if (!x) return null
  if (p.riga) return x.classList.contains('riga-avviso') ? x : null
  return x.classList.contains('avviso-vicino') ? x : null
}
function avvisoVicino(msg) {
  var o = _origine.el
  if (!o || !o.isConnected || performance.now() - _origine.il > 15000 || !o.getClientRects().length) return null
  var vecchio = avvisoDi(o)
  if (vecchio) vecchio.remove()
  var a = document.createElement('div')
  a.className = 'avviso-vicino'
  a.setAttribute('role', 'alert')
  a.innerHTML = '<span class="av-testo"><span aria-hidden="true">⚠️</span> ' + esc(msg) + '</span>' +
    '<button type="button" class="av-ok">OK, ho capito</button>'
  var p = postoAvviso(o), messo = a
  if (p.riga) {          // in una tabella: riga nuova sotto quella del campo, larga quanto la tabella
    messo = document.createElement('tr'); messo.className = 'riga-avviso'
    var td = document.createElement('td')
    td.colSpan = Array.from(p.el.children).reduce(function (s, c) { return s + (c.colSpan || 1) }, 0) || 1
    td.appendChild(a); messo.appendChild(td)
  }
  a.querySelector('.av-ok').addEventListener('click', function () { messo.remove(); if (o.isConnected) o.focus() })
  p.el.insertAdjacentElement(p.dove, messo)
  // si vede senza scorrere: se è fuori dallo schermo, o in basso dove c'è il messaggio, la pagina lo porta al centro
  var r = a.getBoundingClientRect()
  if (r.top < 0 || r.bottom > window.innerHeight - 110) { try { a.scrollIntoView({ block: 'center' }) } catch (e) {} }
  return a
}
// Messaggio sotto il tasto (riserva R3 del controllo 22.12): «⚠️ Non salvato…» di «💾 Salva il piano», «Assegna»,
// «Riempi», «✔ Continua…». Chi scorre giù finché vede il tasto lo ha in fondo allo schermo, e la scritta rossa sotto
// un campo lo spinge ancora più giù: il messaggio restava sotto il bordo. Ora, come avvisoVicino, se è fuori dallo
// schermo o in basso dove stanno i messaggi, la pagina lo porta al centro; i messaggi vecchi in basso che lo
// coprono ancora (finestra che non scorre fin lì) vanno via.
function esitoTasto(es, html) {
  if (!es) return
  es.innerHTML = html
  if (!html) return
  var r = es.getBoundingClientRect()
  var basso = 110
  Array.from($('toast').children).forEach(function (t) { basso = Math.max(basso, window.innerHeight - t.getBoundingClientRect().top + 8) })
  if (r.top < 0 || r.bottom > window.innerHeight - basso) { try { es.scrollIntoView({ block: 'center' }) } catch (e) {} }
  r = es.getBoundingClientRect()
  // tolto un messaggio, quelli sopra scendono al suo posto: si ricontrolla finché nessuno copre più
  for (var giro = 0; giro < 10; giro++) {
    var sopra = Array.from($('toast').children).filter(function (t) {
      var m = t.getBoundingClientRect()
      return m.left < r.right && m.right > r.left && m.top < r.bottom && m.bottom > r.top
    })
    if (!sopra.length) break
    sopra.forEach(function (t) { t.remove() })
  }
}
// ── Campi numero (regola di Umberto dell'11.12.2026, tutte le app) ─────────────
// Campo vuoto: solo l'esempio grigio («es. 8»), mai uno «0» vero dentro; si scrive subito.
// Campo già scritto: 1 clic = cursore dove clicchi, niente selezione (lo fa il browser: qui nessun select al fuoco);
// 2 clic (o 2 tocchi col dito) = seleziona tutto il numero. Copia e incolla normali.
var CAMPI_NUMERO = 'input[inputmode="decimal"], input[inputmode="numeric"]'
var _clicCampo = { el: null, il: 0 }
function selezionaTutto(t) { try { t.setSelectionRange(0, t.value.length) } catch (e) { t.select() } }
document.addEventListener('click', function (e) {
  var t = e.target
  if (!t || !t.matches || !t.matches(CAMPI_NUMERO)) { _clicCampo = { el: null, il: 0 }; return }
  var ora = e.timeStamp           // tempo dell'evento (non l'orologio del PC, che può cambiare)
  if (e.detail >= 2 || (_clicCampo.el === t && ora - _clicCampo.il < 500)) { selezionaTutto(t); _clicCampo = { el: null, il: 0 }; return }
  _clicCampo = { el: t, il: ora }
})
document.addEventListener('dblclick', function (e) { if (e.target && e.target.matches && e.target.matches(CAMPI_NUMERO)) selezionaTutto(e.target) })
// ── Virgola nei campi numero (22.12.2026, errore trovato in Cantieri e Paghe con Safari) ──────────
// Niente type="number" (Safari: «12,50» → 1250 o vuoto): campi type="text" con inputmode, letti SOLO da
// C.leggiCampoNumero (virgola e punto = decimale, apostrofo delle migliaia tolto, «−» = meno).
// numeroCampo(campo, opz): il numero, oppure NaN se non si legge; in quel caso frase ROSSA sotto il campo
// (mai uno 0 inventato). Campo vuoto: opz.vuoto (es. null) se c'è, altrimenti errore. La frase va via appena si riscrive.
function numeroCampo(el, opz) {
  var r = C.leggiCampoNumero(el ? el.value : '', opz)
  fraseCampo(el, r.ok ? '' : r.errore)
  return r.ok ? r.valore : NaN
}
function fraseCampo(el, testo) {
  if (!el) return
  if (el._frase) { el._frase.remove(); el._frase = null }
  if (!testo || !el.isConnected) return
  var fr = document.createElement('span')
  fr.className = 'errore-campo'
  fr.setAttribute('role', 'alert')
  fr.textContent = '⚠️ ' + testo
  // sotto il campo: nel suo riquadro (.campo), nell'etichetta, nella riga dell'elenco; in una tabella in una riga
  // larga sotto (in una cella stretta andrebbe a capo a ogni parola)
  var tr = !el.closest('.campo') && el.closest('td') && el.closest('tr')
  if (tr) {
    var riga = document.createElement('tr'), td = document.createElement('td')
    riga.className = 'riga-frase'
    td.colSpan = Array.from(tr.children).reduce(function (s, c) { return s + (c.colSpan || 1) }, 0) || 1
    td.appendChild(fr); riga.appendChild(td)
    tr.insertAdjacentElement('afterend', riga)
    el._frase = riga
  } else {
    var box = el.closest('.campo') || el.closest('label') || el.closest('li')
    if (box) box.appendChild(fr); else el.insertAdjacentElement('afterend', fr)
    el._frase = fr
  }
  // si sta scrivendo nel campo (controllo dal vivo): la frase si deve vedere, la pagina scorre il minimo.
  // Dopo un tasto («Salva») no: lì il messaggio sta accanto al tasto (regola del 7.12) e la pagina non salta via.
  var r = fr.getBoundingClientRect()
  if (document.activeElement === el && (r.bottom > window.innerHeight || r.top < 0)) { try { fr.scrollIntoView({ block: 'nearest' }) } catch (e) {} }
}
// in cattura: va via PRIMA che un controllo dal vivo (es. «Assegna a…») la rimetta, se il valore è ancora sbagliato
document.addEventListener('input', function (e) { var t = e.target; if (t && t._frase) { t._frase.remove(); t._frase = null } }, true)
// «± Segno» per i campi che accettano numeri negativi: la tastiera numerica dell'iPhone non ha il «−».
function cambiaSegno(el) {
  var v = el.value.trim()
  el.value = /^[-−–]/.test(v) ? v.replace(/^[-−–]\s*/, '') : '-' + v
  el.dispatchEvent(new Event('input', { bubbles: true }))
}
function mezzOra(x) { return Math.round(x * 2) / 2 }
function viaggioIncluso() { return ST.dati.imp.viaggio_incluso !== false }
function hexRgb(h) { h = (h || '#888888').replace('#', ''); if (h.length === 3) h = h.split('').map(function (c) { return c + c }).join(''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)] }
function chiaro(hex) { var c = hexRgb(hex); return 'rgb(' + c.map(function (v) { return Math.round(v + (255 - v) * 0.7) }).join(',') + ')' }
function testoSu(hex) { var c = hexRgb(hex); return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255 > 0.6 ? '#111' : '#fff' }
function colore(c) { return (c && c.colore) || '#6b7280' }
function nomeChiave(k) {
  if (k.indexOf('p:') === 0) return ST.nomi[k.slice(2)] || 'Persona sconosciuta'
  var p = k.split(':')
  var c = ST.perId[p[1]]
  return 'Persona ' + p[2] + ' (da decidere' + (c ? ', ' + c.numero : '') + ')'
}
function nomeAss(a) { return nomeChiave(C.chiavePersona(a)) }

// ── v11 · Archivio ──────────────────────────────────────────────────────────
// Chi ha la fine rapporto passata (o attivo = false) sparisce dagli elenchi normali: si vede solo con
// «Mostra archivio». Si legge, non si assegna. Le sue giornate restano: nessun piano automatico le muove.
function inArch(id) { return !!(id && ST.archivioSet && ST.archivioSet[id]) }
function nonArchivio(ass) { return (ass || []).filter(function (a) { return !inArch(a.persona_id) }) }
function storica(a) { return C.giornataStorica(a, ST.archivioSet, C.oggiIso()) }
function testoTastoArchivio(n) { return '🗄️ ' + (ST.mostraArchivio ? 'Nascondi' : 'Mostra') + ' archivio (' + n + ')' }
function tastoArchivio(n) {
  return '<button type="button" class="tasto-archivio grande" data-n="' + n + '" aria-pressed="' + (ST.mostraArchivio ? 'true' : 'false') + '">' + testoTastoArchivio(n) + '</button>'
}
// Tasto + elenco in sola lettura, sotto ogni scelta di persone. extra: altro da mostrare con l'archivio.
function bloccoArchivio(rapporto, extra) {
  var l = ST.archivio.filter(function (x) { return !rapporto || x.rapporto === rapporto })
  if (!l.length) return ''
  return '<div class="blocco-archivio">' + tastoArchivio(l.length) + '<div data-archivio' + (ST.mostraArchivio ? '' : ' hidden') + '>' +
    '<p class="aiuto">Chi è in archivio si legge, ma non si assegna a lavori nuovi.</p><ul class="lista-archivio">' + l.map(function (x) {
      return '<li><strong>' + esc(x.nome) + '</strong>' + (x.etichetta ? ' <span class="etichetta-esterno">' + esc(x.etichetta) + '</span>' : '') + '<span class="scritta-archivio">🗄️ ' + esc(x.testo) + '</span></li>'
    }).join('') + '</ul>' + (extra || '') + '</div></div>'
}
function cambiaArchivio() {
  ST.mostraArchivio = !ST.mostraArchivio
  document.querySelectorAll('.tasto-archivio').forEach(function (b) {
    b.textContent = testoTastoArchivio(b.dataset.n)
    b.setAttribute('aria-pressed', ST.mostraArchivio ? 'true' : 'false')
  })
  document.querySelectorAll('[data-archivio]').forEach(function (el) { el.hidden = !ST.mostraArchivio })
  if (ST.pagina === 'piano' && ST.vista === 'persone') disegnaGriglia()
}

// ── Finestre (pannelli e conferme) ──────────────────────────────────────────
// ESC chiude la finestra in cima. Clic fuori NON chiude: solo ✕, Chiudi, Annulla, ESC.
// v10: ogni finestra è un passo nella cronologia del browser (tasto Indietro: vedi «Cronologia» più sotto).
// opz.proteggi: la finestra ricorda se è stata toccata (w.sporca) e chiude solo dopo conferma (✕, ESC, Indietro).
var _finestre = []
function apriFinestra(titolo, opz) {
  opz = opz || {}
  var sf = document.createElement('div')
  sf.className = 'sfondo-modale' + (opz.centro ? ' centro' : '')
  sf.innerHTML = '<div class="finestra' + (opz.piccola ? ' piccola' : '') + '" role="dialog" aria-modal="true" aria-label="' + esc(titolo) + '">' +
    '<div class="testata-finestra"><h2>' + esc(titolo) + '</h2><button type="button" class="chiudi">✕ Chiudi</button></div>' +
    '<div class="corpo"></div></div>'
  document.body.appendChild(sf)
  var w = { el: sf, corpo: sf.querySelector('.corpo'), opz: opz, sporca: false }
  w.chiudi = function () { chiudiFinestra(w) }
  sf.querySelector('.chiudi').addEventListener('click', function () { richiediChiusura(w) })
  if (opz.proteggi) sf.addEventListener('input', function () { w.sporca = true })
  _finestre.push(w)
  w.passo = hPush()
  return w
}
// daStoria = true: il browser ha già tolto il passo dalla cronologia (tasto Indietro), non lo si toglie due volte
function chiudiFinestra(w, daStoria) {
  var i = _finestre.indexOf(w)
  if (i < 0) return
  _finestre.splice(i, 1)
  w.el.remove()
  if (!daStoria && w.passo) hIndietro(w.passo)
  if (w.opz.onChiudi) w.opz.onChiudi()
}
// ✕, «Chiudi» ed ESC: se nella finestra c'è qualcosa non salvato, prima si chiede
async function richiediChiusura(w) {
  if (_finestre.indexOf(w) < 0) return
  if (w.sporca && !await conferma(TESTO_NON_SALVATO, { titolo: 'Modifiche non salvate', si: 'Chiudi senza salvare', pericolo: true })) return
  chiudiFinestra(w)
}
var TESTO_NON_SALVATO = 'In questa finestra ci sono <strong>modifiche non salvate</strong>. Se chiudi, si perdono.<br>Chiudere lo stesso?'
document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape' && _finestre.length) { e.preventDefault(); richiediChiusura(_finestre[_finestre.length - 1]) }
})

// ── Cronologia: il tasto Indietro (mouse, tastiera, telefono) ────────────────
// Prima «Indietro» faceva uscire dal Calendario. Ora ogni schermata (vista Cantieri / Persone, Impostazioni)
// e ogni finestra (scheda commessa, pannelli, conferme) è un passo nella cronologia del browser:
// Indietro chiude la finestra in cima, oppure torna alla schermata di prima. Dalla prima schermata può uscire.
// Modello: Contabilità (pushState / popstate). Zoom e periodo non sono passi (cambiano solo la griglia).
// Se la finestra o Impostazioni hanno modifiche non salvate, Indietro chiede prima di perderle.
// Le operazioni sulla cronologia vanno in fila (H.coda): history.back() è asincrono e un push fatto subito
// dopo lo rovinerebbe.
var H = { attiva: false, coda: [], occupata: false, timer: null, impSporche: false }
function hStato() { return { cal: 1, pag: ST.pagina, vista: ST.vista, liv: _finestre.length } }
function hUrl(s) { return '#' + (s.pag === 'impostazioni' ? 'impostazioni' : s.vista) }
function hPush() {                       // aggiunge un passo con la situazione di adesso
  if (!H.attiva) return null
  var op = { t: 'push', s: hStato(), ok: false }
  H.coda.push(op); hAvanti()
  return op
}
function hIndietro(di) {                 // toglie il passo `di` (solo se era stato davvero aggiunto)
  if (!H.attiva) return
  H.coda.push({ t: 'back', di: di || null }); hAvanti()
}
function hAvanti() {
  while (!H.occupata && H.coda.length) {
    var op = H.coda.shift()
    if (op.t === 'push') {
      try { history.pushState(op.s, '', hUrl(op.s)); op.ok = true } catch (e) { /* senza cronologia si naviga lo stesso */ }
    } else if (!op.di || op.di.ok) {
      H.occupata = true
      clearTimeout(H.timer)
      H.timer = setTimeout(function () { H.occupata = false; hAvanti() }, 800)   // se il browser non risponde, si riparte
      try { history.back() } catch (e) { H.occupata = false }
    }
  }
}
// Primo passo all'ingresso nell'app: non aggiunge niente (Indietro da qui può uscire), segna dove siamo.
function hInizio() {
  H.attiva = true; H.coda = []; H.occupata = false
  var h = String(window.location.hash || '').replace('#', '')
  if (h === 'impostazioni') ST.pagina = 'impostazioni'
  else if (h === 'persone' || h === 'cantieri' || h === 'elenco') { ST.pagina = 'piano'; ST.vista = h }
  else ST.pagina = 'piano'
  try { history.replaceState(hStato(), '', hUrl(hStato())) } catch (e) { /* niente cronologia */ }
}
// Cambia schermata e ricorda il passo. Zoom e periodo non contano: si passa di qui solo se cambia pagina o vista.
function naviga(pag, vista) {
  var cambia = pag !== ST.pagina || (pag === 'piano' && vista && vista !== ST.vista)
  ST.pagina = pag
  if (vista) ST.vista = vista
  if (cambia) hPush()
  disegna()
}
// I tasti della barra: se Impostazioni ha scritture non salvate, prima si chiede
function conControlloImpostazioni(fn) {
  if (ST.pagina === 'impostazioni' && H.impSporche) {
    conferma('In Impostazioni ci sono <strong>modifiche non salvate</strong>. Se esci da qui, si perdono.<br>Uscire lo stesso?', { titolo: 'Modifiche non salvate', si: 'Esci senza salvare', pericolo: true })
      .then(function (ok) { if (ok) fn() })
  } else fn()
}
async function hTorna(s) {
  s = (s && s.cal) ? s : { pag: 'piano', vista: ST.vista, liv: 0 }
  // Avanti verso una finestra che non esiste più: non si riapre, si torna dov'eravamo
  if (s.liv > _finestre.length) { hIndietro(null); return }
  // Finestre in più: si chiudono dall'alto, una alla volta
  while (_finestre.length > s.liv) {
    var top = _finestre[_finestre.length - 1]
    if (top.sporca) {
      hPush()                                    // il browser è tornato indietro, la finestra no: si rimette il suo passo
      if (!await conferma(TESTO_NON_SALVATO, { titolo: 'Modifiche non salvate', si: 'Chiudi senza salvare', pericolo: true })) return
      if (_finestre.indexOf(top) >= 0) chiudiFinestra(top)          // toglie anche il passo rimesso
    } else chiudiFinestra(top, true)
  }
  if (s.pag !== ST.pagina || s.vista !== ST.vista) {
    if (ST.pagina === 'impostazioni' && H.impSporche) {
      var rimesso = hPush()
      if (!await conferma('In Impostazioni ci sono <strong>modifiche non salvate</strong>. Se torni indietro, si perdono.<br>Tornare indietro lo stesso?', { titolo: 'Modifiche non salvate', si: 'Torna senza salvare', pericolo: true })) return
      hIndietro(rimesso)
    }
    ST.pagina = s.pag; ST.vista = s.vista
    disegna()
  }
}
function hCollega() {
  window.addEventListener('popstate', function (ev) {
    if (H.occupata) { H.occupata = false; clearTimeout(H.timer); hAvanti(); return }     // è il nostro history.back()
    if (!H.attiva || !ST.dati) return
    esegui(function () { return hTorna(ev.state) })
  })
}
// opz.codice (v19, Umberto 28.11.2026; Direttore 28.11 p.3: OGNI «Togli» — piano, assegnazione, assenza, chiusura, capitolo;
// Umberto 28.11 p.2: anche «Sostituisci» i capitoli e «Finito il…». Riempi e Ricalcola restano senza). opz.perCodice: «Per …».
// Niente password: la finestra
// mostra un codice di 4 caratteri facili da leggere (C.codiceTogli, nuovo a ogni apertura) da ricopiare nel campo.
// Il tasto del sì è spento finché il codice non è giusto (minuscole e spazi non contano); «Annulla» è sempre acceso.
var _ultimoCodice = null
function conferma(testoHtml, opz) {
  opz = opz || {}
  return new Promise(function (risolvi) {
    var fatto = false
    var codice = opz.codice ? (_ultimoCodice = C.codiceTogli(null, _ultimoCodice)) : null
    var w = apriFinestra(opz.titolo || 'Conferma', { centro: true, piccola: true, onChiudi: function () { if (!fatto) risolvi(false) } })
    w.corpo.innerHTML = '<div>' + testoHtml + '</div>' +
      (codice ? '<div class="codice-togli"><p>' + esc(opz.perCodice || 'Per togliere') + ', ricopia questo codice:</p>' +
        '<div class="codice-mostrato" data-codice="' + codice + '" aria-label="Codice: ' + codice.split('').join(' ') + '">' + codice + '</div>' +
        '<label class="codice-etichetta">Codice <input type="text" data-codice-campo maxlength="12" autocomplete="off" autocapitalize="characters" spellcheck="false" inputmode="text"></label>' +
        '<p class="aiuto" data-codice-esito>Il tasto «' + esc(opz.si || 'Conferma') + '» si accende quando il codice è giusto.</p></div>' : '') +
      '<div class="riga-bottoni' + (codice ? ' grandi' : '') + '">' +
      '<button type="button" class="' + (opz.pericolo ? 'pericolo' : 'primario') + (codice ? ' grande' : '') + '" data-si' + (codice ? ' disabled' : '') + '>' + esc(opz.si || 'Conferma') + '</button>' +
      '<button type="button"' + (codice ? ' class="grande"' : '') + ' data-no>Annulla</button></div>'
    var si = w.corpo.querySelector('[data-si]')
    si.addEventListener('click', function () {
      if (codice && !C.codiceGiusto(w.corpo.querySelector('[data-codice-campo]').value, codice)) return
      fatto = true; w.chiudi(); risolvi(true)
    })
    w.corpo.querySelector('[data-no]').addEventListener('click', function () { w.chiudi() })
    if (!codice) { si.focus(); return }
    var campo = w.corpo.querySelector('[data-codice-campo]'), esito = w.corpo.querySelector('[data-codice-esito]')
    campo.addEventListener('input', function () {
      var giusto = C.codiceGiusto(campo.value, codice)
      si.disabled = !giusto
      esito.textContent = giusto ? '✅ Codice giusto: ora puoi premere «' + (opz.si || 'Conferma') + '».' : 'Il tasto «' + (opz.si || 'Conferma') + '» si accende quando il codice è giusto.'
    })
    campo.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); if (!si.disabled) si.click() } })
    campo.focus()
  })
}
// v9 · conferma di uno spostamento di tutta la commessa: i NOMI di chi si sposta (Dipendenti per nome,
// Esterni «Nome — Ditta») con le date prima → dopo. Se un Esterno finisce in giorni in cui ha già altro lavoro:
// avviso e scelta (niente si sovrascrive; il lavoro di prima resta). Restituisce true solo se si sposta.
function nomeSpostamento(x) {
  if (x.esterno) {
    var o = ST.dati.operai.find(function (k) { return k.id === x.persona_id })
    return (ST.nomi[x.persona_id] || 'Esterno') + ' — ' + (o ? C.dittaDi(o, ST.dati.ditte) : 'ditta non leggibile')
  }
  return nomeChiave(x.chiave)
}
function confermaSpostamento(c, primaTutte, dopoTutte, domanda) {
  // v11: le giornate di chi è in archivio restano dove sono (vedi applicaPiano)
  var prima = nonArchivio(primaTutte)
  var dopo = dopoTutte.filter(function (x, i) { return !(primaTutte[i] && inArch(primaTutte[i].persona_id)) })
  var ferme = Array.from(new Set(primaTutte.filter(function (a) { return inArch(a.persona_id) }).map(function (a) { return a.persona_id })))
  var rs = C.riepilogoSpostamento({ prima: prima, dopo: dopo, esterni: ST.esterniSet, assTutte: ST.dati.assegnazioni, commessaId: c.id })
  var righe = rs.persone.slice().sort(function (a, b) { return (a.esterno ? 1 : 0) - (b.esterno ? 1 : 0) })
  var periodo = function (d, a) { return d === a ? gAnno(d) : 'dal ' + gAnno(d) + ' al ' + gAnno(a) }
  return new Promise(function (risolvi) {
    var fatto = false
    var w = apriFinestra('Sposta · ' + c.numero, { centro: true, piccola: true, onChiudi: function () { if (!fatto) risolvi(false) } })
    var h = '<p>' + domanda + '</p><p class="aiuto">Squadra ed Esterni si spostano insieme, con lo stesso scarto: l\'ordine fra le fasi non cambia.</p><ul class="lista-spostamento">' +
      righe.map(function (x) {
        return '<li' + (x.esterno ? ' class="esterno"' : '') + '><strong>' + (x.esterno ? '👷 ' : '') + esc(nomeSpostamento(x)) + '</strong>' +
          '<span>prima: ' + periodo(x.dalPrima, x.alPrima) + '</span><span>dopo: <strong>' + periodo(x.dalDopo, x.alDopo) + '</strong></span>' +
          '<span class="aiuto">' + x.righe + (x.righe === 1 ? ' giornata' : ' giornate') + ', ' + fOre(x.ore) + '</span></li>'
      }).join('') + '</ul>'
    if (ferme.length) h += '<div class="esito attenzione" id="sp-archivio">🗄️ ' + ferme.map(function (id) { return esc(ST.nomi[id]) + ' (' + esc(C.testoArchivio(ST.archivioSet[id], C.oggiIso())) + ')' }).join(', ') + ': le sue giornate restano dove sono.</div>'
    if (rs.conflitti.length) {
      h += '<div id="sp-conflitti" class="esito attenzione">⚠️ ' + rs.conflitti.map(function (k) {
        return esc(nomeSpostamento({ esterno: true, persona_id: k.persona_id })) + ' ha già lavoro il ' + gAnno(k.data) + ' (' + fOre(k.oreAltre) + ' su altre commesse)'
      }).join('; ') + '. Niente viene cancellato o sovrascritto. Cosa vuoi fare?' +
        '<label class="off-scelta"><input type="radio" name="sp-conf" value="aggiungi"> ➕ Sposta lo stesso (il lavoro di prima resta, le ore si sommano)</label>' +
        '<label class="off-scelta"><input type="radio" name="sp-conf" value="no"> ✋ Non spostare</label></div>'
    }
    h += '<div id="sp-esito"></div><div class="riga-bottoni"><button type="button" class="primario grande" data-si>Sposta</button><button type="button" class="grande" data-no>Annulla</button></div>'
    w.corpo.innerHTML = h
    w.corpo.querySelector('[data-si]').addEventListener('click', function () {
      if (rs.conflitti.length) {
        var sc = w.corpo.querySelector('[name="sp-conf"]:checked')
        if (!sc) { w.corpo.querySelector('#sp-esito').innerHTML = '<div class="esito ko">Un Esterno ha già lavoro in quei giorni: scegli sopra «Sposta lo stesso» o «Non spostare».</div>'; return }
        if (sc.value === 'no') { w.chiudi(); return }
      }
      fatto = true; w.chiudi(); risolvi(true)
    })
    w.corpo.querySelector('[data-no]').addEventListener('click', function () { w.chiudi() })
  })
}
function mostraErrore(msg) {
  var w = apriFinestra('Attenzione', { centro: true, piccola: true })
  w.corpo.innerHTML = '<div class="esito ko">' + esc(msg).replace(/\n/g, '<br>') + '</div><div class="riga-bottoni"><button type="button" class="primario">OK</button></div>'
  w.corpo.querySelector('button').addEventListener('click', w.chiudi)
}
function gestisciErrore(e) {
  if (e && e.sessioneAssente) { mostraLogin('Sessione assente o scaduta: entra di nuovo. Niente è stato mostrato senza accesso.'); return }
  console.error(e)
  mostraErrore((e && e.message) || String(e))
}
async function esegui(fn) {
  try { return await fn() } catch (e) { gestisciErrore(e) }
}

// ── Avvio, login, blocchi ───────────────────────────────────────────────────
function mostraSolo(id) {
  ;['schermo-login', 'schermo-blocco', 'app'].forEach(function (x) { $(x).hidden = x !== id })
}
function mostraLogin(msg) {
  while (_finestre.length) chiudiFinestra(_finestre[_finestre.length - 1], true)
  H.attiva = false; H.coda = []
  ST.dati = null
  mostraSolo('schermo-login')
  var m = $('login-messaggio')
  m.hidden = !msg
  m.textContent = msg || ''
  $('login-email').focus()
}
function mostraBlocco(titolo, testo) {
  H.attiva = false; H.coda = []
  ST.dati = null
  mostraSolo('schermo-blocco')
  $('blocco-titolo').textContent = titolo
  $('blocco-testo').textContent = testo
}
async function entraNellApp() {
  try {
    var acc = await D.controllaAccesso()
    if (!acc.ok) {
      if (acc.motivo === 'sql') mostraBlocco('Database non pronto', 'Manca lo SQL del Calendario (PL_01, tabelle pl_). Va applicato nel database, poi Ctrl+F5. (' + (acc.dettaglio || '') + ')')
      else mostraBlocco('Accesso riservato', 'Il Calendario è solo per titolare e responsabile. Il profilo di questo utente non lo permette: il piano non viene mostrato.')
      return
    }
    ST.profilo = acc.profilo
    ST.email = acc.email
    await ricaricaTutto()
    hInizio()                 // v10: prima schermata = primo passo della cronologia (anche da #persone / #impostazioni)
    mostraSolo('app')
    disegna()
  } catch (e) {
    if (e && e.sessioneAssente) return mostraLogin('Sessione assente o scaduta: entra di nuovo.')
    console.error(e)
    mostraBlocco('Dati non leggibili', e.message + ' — Il piano non viene mostrato finché i dati non si leggono per intero.')
  }
}
async function ricaricaTutto() {
  ST.dati = await D.caricaTutto()
  ricostruisci()
}
var TABELLE = {
  commesse: ['pl_commesse', '*', 'numero'], capitoli: ['pl_capitoli', '*', 'commessa_id,ordine'],
  assegnazioni: ['pl_assegnazioni', '*', 'data,posizione'], previste: ['pl_assegnazioni_previste', '*', 'data'],
  assenze: ['pl_assenze', '*', 'dal'], chiusure: ['pl_chiusure', '*', 'dal'], festivi: ['pl_festivi', '*', 'data'],
  periodi: ['pl_periodi_inverno', '*', 'anno'],
  cantieri: ['cantieri', D.COLONNE_CANTIERI, 'nome'], operai: ['operai', D.COLONNE_OPERAI, 'cognome']
}
async function ricarica(nomi) {
  var r = await Promise.all(nomi.map(function (n) {
    if (n === 'cantieri') return D.leggiCantieri()          // v14: con il cliente (colonne mancanti → senza)
    var t = TABELLE[n]; return D.leggi(t[0], t[1], t[2])
  }))
  for (var i = 0; i < nomi.length; i++) {
    if (nomi[i] !== 'cantieri') { ST.dati[nomi[i]] = r[i]; continue }
    ST.dati.cantieri = r[i].cantieri; ST.dati.senzaCliente = r[i].senzaCliente
    ST.dati.senzaNota = r[i].senzaNota; ST.dati.senzaPeriodo = r[i].senzaPeriodo
    var cl = await D.leggiClienti(r[i].cantieri)
    ST.dati.clienti = cl.clienti; ST.dati.erroreClienti = cl.errore
  }
  ricostruisci()
  disegna()
}
async function ricaricaImpostazioni() {
  var r = await D.leggi('pl_impostazioni', '*')
  if (r.length !== 1) throw new Error('Impostazioni non leggibili (' + r.length + ' righe invece di 1): il piano non è attendibile. Esci e rientra.')
  ST.dati.imp = r[0]
  ricostruisci(); disegna()
}
async function ricaricaIgnorati() {
  ST.dati.ignorati = (await D.leggi('pl_avvisi_ignorati', 'chiave')).map(function (r) { return r.chiave })
  ricostruisci(); disegna()
}

function nomeOperaio(o) { return ((o.nome || '') + ' ' + (o.cognome || '')).trim() || 'Senza nome' }
function ricostruisci() {
  var d = ST.dati
  C.unisciCantieri(d.commesse, d.cantieri)        // nome, numero, indirizzo, stato da Anagrafiche
  ST.cal = C.creaCalendario({ imp: d.imp, periodiInverno: d.periodi, festivi: d.festivi, chiusure: d.chiusure })
  ST.nomi = {}
  d.operai.forEach(function (o) { ST.nomi[o.id] = nomeOperaio(o) })
  var oggi = C.oggiIso()
  var gr = C.gruppiPersone(d.operai, oggi)
  var perNome = function (a, b) { return a.nome.localeCompare(b.nome) }
  // Dipendenti: Riempi, assenze, ferie da recuperare, «senza lavoro»
  ST.persone = gr.dipendenti
    .map(function (o) { return { id: o.id, nome: ST.nomi[o.id], data_fine_rapporto: o.data_fine_rapporto, rapporto: 'dipendente' } })
    .sort(perNome)
  // Esterni: solo a mano, nel loro gruppo, con la ditta (mai vuota)
  ST.esterniSet = C.insiemeEsterni(d.operai)
  ST.esterni = gr.esterni
    .map(function (o) { return { id: o.id, nome: ST.nomi[o.id], data_fine_rapporto: o.data_fine_rapporto, rapporto: 'esterno', etichetta: C.etichettaEsterno(o, d.ditte) } })
    .sort(perNome)
  // v11: Archivio. Il contrario esatto di ST.persone + ST.esterni. ST.nomi li tiene tutti.
  ST.archivioSet = C.insiemeArchivio(d.operai, oggi)
  ST.archivio = C.personeArchivio(d.operai, oggi)
    .map(function (o) { return { id: o.id, nome: ST.nomi[o.id], rapporto: C.eEsterno(o) ? 'esterno' : 'dipendente', testo: C.testoArchivio(o, oggi), etichetta: C.eEsterno(o) ? C.etichettaEsterno(o, d.ditte) : '' } })
    .sort(perNome)
  ST.titolariMancanti = titolariNonInOperai()
  // v15: senza le colonne di ANAG_12 il database non ha ancora la funzione «cambia stato» → tasto disattivato
  if (d.senzaNota) ST.statoFunzione = 'manca'
  else if (ST.statoFunzione !== 'manca') ST.statoFunzione = ST.statoFunzione || 'si'
  ST.perId = {}; d.commesse.forEach(function (c) { ST.perId[c.id] = c })
  ST.capPer = {}; d.capitoli.forEach(function (x) { (ST.capPer[x.commessa_id] = ST.capPer[x.commessa_id] || []).push(x) })
  ST.assPer = {}; d.assegnazioni.forEach(function (x) { (ST.assPer[x.commessa_id] = ST.assPer[x.commessa_id] || []).push(x) })
  ST.rie = {}
  ST.meteoMap = {}
  d.meteo.filter(function (r) { return r.stazione === d.imp.stazione_meteo }).forEach(function (r) { ST.meteoMap[r.mese] = Number(r.giorni_pioggia) })
  ST.magazzino = d.commesse.find(function (c) { return c.numero === PL_CONFIG.NUMERO_MAGAZZINO }) || d.commesse.find(function (c) { return c.interna }) || null
  ST.coda = d.commesse.filter(function (c) { return c.tipo === 'Riparazione' && c.stato === 'Confermato' && !(ST.assPer[c.id] || []).length })
    .map(function (c) { return { id: c.id, numero: c.numero, nome: c.nome, indirizzo: c.indirizzo, colore: c.colore, oreStimate: C.oreSquadra(ST.capPer[c.id] || []) } })
  ST.avvisi = C.calcolaAvvisi({
    cal: ST.cal, persone: ST.persone, nomi: ST.nomi, assenze: d.assenze, commesse: d.commesse, capitoli: d.capitoli,
    assegnazioni: d.assegnazioni, previste: d.previste, ignorati: d.ignorati, oggi: oggi,
    meteoVuoto: !Object.keys(ST.meteoMap).length, riparazioniInCoda: ST.coda, orizzonteGiorni: 28,
    esterni: ST.esterniSet,         // v7: numeri della squadra senza Esterni; avviso «Ore Esterni da assegnare»
    archivio: ST.archivioSet        // v11: avviso «In archivio, con giornate ancora nel piano»
  })
}
// Il titolare lavora in cantiere: deve essere fra gli operai attivi. Si riconosce come
// fa l'App Cantieri: stessa email (per chi è collegato) oppure stesso «nome cognome».
function normNome(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim() }
function titolariNonInOperai() {
  var attivi = ST.persone.map(function (p) { return ST.dati.operai.find(function (o) { return o.id === p.id }) })
  return (ST.dati.profili || []).filter(function (p) { return p.ruolo === 'titolare' }).filter(function (p) {
    return !attivi.some(function (o) {
      if (o.user_id && o.user_id === p.id) return true
      if (p.id === (ST.profilo && ST.profilo.id) && o.email && ST.email && o.email.toLowerCase() === ST.email.toLowerCase()) return true
      var n = normNome(p.nome)
      return n && (n === normNome(o.nome + ' ' + o.cognome) || n === normNome(o.cognome + ' ' + o.nome))
    })
  }).map(function (p) { return p.nome || 'titolare' })
}
function rie(c) {
  // v7: squadra (capitoli non esterni, Dipendenti e segnaposto) e Esterni (r.esterni) separati
  if (!ST.rie[c.id]) ST.rie[c.id] = C.riepilogoCommessa(c, ST.capPer[c.id] || [], ST.dati.assegnazioni, ST.cal, viaggioIncluso(), ST.esterniSet)
  return ST.rie[c.id]
}

// ── Disegno generale ────────────────────────────────────────────────────────
function disegna() {
  if (!ST.dati) return
  document.querySelectorAll('[data-vista]').forEach(function (b) { b.setAttribute('aria-pressed', String(ST.pagina === 'piano' && b.dataset.vista === ST.vista)) })
  document.querySelectorAll('[data-zoom]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.zoom === ST.zoom)) })
  var elenco = ST.pagina === 'piano' && ST.vista === 'elenco'      // v14: la vista «📋 Elenco» non ha zoom né periodo
  $('pagina-piano').hidden = ST.pagina !== 'piano' || elenco
  $('pagina-elenco').hidden = !elenco
  $('gruppo-zoom').hidden = elenco
  $('gruppo-periodo').hidden = elenco
  document.body.classList.toggle('vista-elenco', elenco)          // la stampa A4 vale solo qui (css v14)
  $('pagina-impostazioni').hidden = ST.pagina !== 'impostazioni'
  $('titolo-periodo').textContent = ST.pagina === 'impostazioni' ? 'Impostazioni' : elenco ? 'Elenco commesse' : titoloPeriodo()
  var n = ST.avvisi.filter(function (a) { return !a.ignorato }).length
  $('cont-avvisi').textContent = n
  $('cont-avvisi').className = 'contatore' + (n ? '' : ' zero')
  var meteo = $('avviso-meteo')
  meteo.hidden = !!Object.keys(ST.meteoMap).length
  meteo.textContent = '🌧️ Dati pioggia mancanti: la tabella dei valori normali MeteoSvizzera per la stazione ' + ST.dati.imp.stazione_meteo + ' è vuota. Il margine pioggia non si calcola.'
  var tit = $('avviso-titolare')
  tit.hidden = !ST.titolariMancanti.length
  tit.textContent = '👷 Il titolare (' + ST.titolariMancanti.join(', ') + ') non risulta fra gli operai attivi, quindi non compare nella vista Persone. ' +
    'Va aggiunto in Anagrafiche → Persone (oggi: App Cantieri → Collaboratori), con lo stesso nome o collegato al suo accesso.'
  // v6: colonna «rapporto» mancante o nomi delle ditte non leggibili → striscia, mai silenzio
  var sp = $('avviso-persone')
  var testiPersone = [ST.dati.senzaRapporto, ST.dati.erroreDitte && (ST.dati.erroreDitte + ' Accanto a quegli Esterni c’è scritto «' + C.DITTA_NON_LEGGIBILE + '».')].filter(Boolean)
  sp.hidden = !testiPersone.length
  sp.textContent = '👷 ' + testiPersone.join(' ')
  var db = $('avviso-db')
  db.hidden = ST.dati.versioneDb >= 2
  db.textContent = '🗄️ Database non aggiornato: manca l’SQL PL_02. Il piano si vede e si modifica, ma «Pianifica commessa» non è ancora disponibile.'
  // v11: tasto dell'archivio nella vista Persone
  var ba = $('barra-archivio')
  ba.hidden = !(ST.pagina === 'piano' && ST.vista === 'persone' && ST.archivio.length)
  ba.innerHTML = ST.archivio.length ? tastoArchivio(ST.archivio.length) : ''
  $('striscia-da-programmare').hidden = !(ST.pagina === 'piano' && !elenco)      // v15: numero dei lavori da programmare
  if (ST.pagina === 'piano') { if (elenco) disegnaElenco(); else { disegnaDaProgrammareHome(); disegnaGriglia(); disegnaDaPianificare(); disegnaCoda() } } else disegnaImpostazioni()
}
function titoloPeriodo() {
  var iv = C.intervalloVista(ST.zoom, ST.ancora)
  if (ST.zoom === 'settimana') return 'Settimana ' + C.fmtDataAnno(iv.dal).slice(0, 5) + ' – ' + C.fmtDataAnno(iv.al)
  if (ST.zoom === 'mese') return C.MESI[C.mese(iv.dal)] + ' ' + C.anno(iv.dal)
  return C.MESI[C.mese(iv.dal)] + ' ' + C.anno(iv.dal) + ' – ' + C.MESI[C.mese(iv.al)] + ' ' + C.anno(iv.al)
}

// ── Griglia ────────────────────────────────────────────────────────────────
var LARGHEZZE = { settimana: 150, mese: 76, '3mesi': 36 }
function giorniVista() {
  var iv = C.intervalloVista(ST.zoom, ST.ancora), out = []
  for (var d = iv.dal; d <= iv.al; d = C.aggiungiGiorni(d, 1)) out.push(d)
  return out
}
function disegnaGriglia() {
  var giorni = giorniVista()
  var oggi = C.oggiIso()
  var larg = LARGHEZZE[ST.zoom]
  var stretta = ST.zoom !== 'settimana'
  var h = '<table class="gantt' + (stretta ? ' stretta' : '') + '"><colgroup><col style="width:var(--col-testa)">'
  giorni.forEach(function () { h += '<col style="width:' + larg + 'px">' })
  h += '</colgroup><thead><tr><th class="testa">' + (ST.vista === 'cantieri' ? '🏗️ Commesse' : '👷 Persone') + '</th>'
  giorni.forEach(function (d) {
    var info = C.infoGiorno(ST.cal, d)
    var cls = 'giorno' + (info.lavorativo ? '' : ' nonlav') + (d === oggi ? ' oggi' : '')
    var etich = ''
    if (d === oggi) etich += '<span class="etichetta-nl">Oggi</span>'
    if (info.tipo === 'festivo' || info.tipo === 'chiusura') etich += '<span class="etichetta-nl">' + esc(info.etichetta) + '</span>'
    h += '<th class="' + cls + '" title="' + esc(gAnno(d) + (info.etichetta ? ' · ' + info.etichetta : '')) + '">' +
      '<span class="gs">' + C.GIORNI_BREVI[C.giornoSettimana(d)] + '</span><span class="gn">' + d.slice(8, 10) + (ST.zoom === 'settimana' ? '.' + d.slice(5, 7) : '') + '</span>' + etich + '</th>'
  })
  h += '</tr></thead><tbody>'
  var righe = ST.vista === 'cantieri' ? righeCantieri(giorni, oggi) : righePersone(giorni, oggi)
  if (!righe) righe = '<tr><td class="testa vuoto-griglia" colspan="' + (giorni.length + 1) + '">' +
    (ST.vista === 'cantieri' ? 'Nessuna commessa da mostrare. Premi «📋 Pianifica commessa».' : 'Nessuna persona attiva (tabella operai).') + '</td></tr>'
  $('griglia').innerHTML = h + righe + '</tbody></table>'
}
function commesseDaMostrare(giorni) {
  var dal = giorni[0], al = giorni[giorni.length - 1]
  return ST.dati.commesse.filter(function (c) {
    var a = ST.assPer[c.id] || []
    var nelPeriodo = a.some(function (x) { return x.data >= dal && x.data <= al })
    if (c.interna) return nelPeriodo
    if (C.commessaChiusa(c)) return nelPeriodo        // Finito nel piano, o Persa / Conclusa in Anagrafiche
    if (c.tipo === 'Riparazione' && c.stato === 'Confermato' && !a.length) return false // sta nella coda
    return true
  }).sort(function (x, y) {
    var ix = rie(x).inizioTutte || x.data_inizio || '9999', iy = rie(y).inizioTutte || y.data_inizio || '9999'
    return ix < iy ? -1 : ix > iy ? 1 : x.numero.localeCompare(y.numero)
  })
}
function righeCantieri(giorni, oggi) {
  var lista = commesseDaMostrare(giorni)
  if (!lista.length) return ''
  var h = ''
  lista.forEach(function (c) {
    var r = rie(c)
    var col = colore(c), txt = testoSu(col), lt = chiaro(col)
    var margini = {}
    if (!c.interna) C.blocchiMargine(c, r.fine, ST.cal).forEach(function (b) { (margini[b.data] = margini[b.data] || []).push(b) })
    var sotto = c.interna ? 'interna' : (fOre(r.orePreventivo) + ' preventivo' +
      (r.residue > 1e-9 ? ' · mancano ' + fOre(r.residue) : r.residue < -1e-9 ? ' · ' + fOre(-r.residue) + ' oltre' : r.fine ? ' · fine ' + C.fmtGiorno(r.fine) : '') +
      (r.esterni.nCapitoli ? ' · 👷 Esterni ' + fOre(r.esterni.orePreventivo) + (r.esterni.residue > 1e-9 ? ' (mancano ' + fOre(r.esterni.residue) + ')' : '') : ''))
    h += '<tr data-riga="' + c.id + '"><td class="testa"><button type="button" class="link" data-apri-commessa="' + c.id + '">' +
      '<span class="pallino" style="background:' + col + '"></span><span class="num">' + esc(c.numero) + '</span> ' + esc(c.nome) +
      ' <span class="stato">' + etichettaStato(c) + (c.tipo === 'Riparazione' ? ' · Riparazione' : '') + '</span>' +
      '<span class="sottoriga">' + esc(sotto) + '</span></button></td>'
    giorni.forEach(function (d) {
      var info = C.infoGiorno(ST.cal, d)
      var ass = (ST.assPer[c.id] || []).filter(function (a) { return a.data === d })
      var cls = 'cella' + (info.lavorativo ? '' : ' nonlav') + (d === oggi ? ' oggi' : '')
      var dentro = '', titolo = gAnno(d) + (info.etichetta ? ' · ' + info.etichetta : '')
      var trascina = ''
      if (ass.length) {
        var nPers = new Set(ass.map(C.chiavePersona)).size
        var ore = C.sommaOre(ass)
        var testo = ST.zoom === 'settimana' ? nPers + ' pers. · ' + fOre(ore) : ST.zoom === 'mese' ? nPers + ' pers.' : String(nPers)
        titolo += ' · ' + c.numero + ': ' + nPers + ' pers., ' + fOre(ore) + ' (' + ass.map(function (a) { return nomeAss(a) + ' ' + fOre(a.ore) }).join(', ') + ')'
        var stile = 'background:' + col + ';color:' + txt
        var libera = ''
        if (!c.interna && d === r.fine && r.ultimoGiorno && r.ultimoGiorno.oreLibere > 1e-9) {
          var ug = r.ultimoGiorno
          var fr = ug.oreLavoro / (ug.oreLavoro + ug.oreLibere)
          var pct = Math.round(fr * 100)
          stile = 'background:linear-gradient(to right,' + col + ' 0 ' + pct + '%,' + lt + ' ' + pct + '% 100%);color:' + txt
          libera = '<span class="parte-libera" style="width:' + (100 - pct) + '%">' + (ST.zoom === 'settimana' ? fOre(ug.oreLibere) + ' libere' : ST.zoom === 'mese' ? 'libere' : 'lib.') + '</span>'
          titolo += ' · ultimo giorno: ' + fOre(ug.oreLavoro) + ' di lavoro, ' + fOre(ug.oreLibere) + ' libere'
          if (ST.zoom === 'settimana') testo = nPers + ' pers. · ' + fOre(ug.oreLavoro)
        }
        dentro += '<div class="blocco" style="' + stile + '"><span class="testo-blocco">' + esc(testo) + '</span>' + libera + '</div>'
        if (!c.interna) trascina = ' draggable="true" data-trascina="commessa"'   // il Magazzino è di tutti: non si sposta in blocco
      }
      ;(margini[d] || []).forEach(function (b) {
        var sinistra = b.meta ? 50 : 0
        dentro += '<div class="margine" style="left:' + sinistra + '%;width:' + (b.quota * 100) + '%">' + (b.primo ? '<span>' + esc(b.etichetta) + '</span>' : '') + '</div>'
        titolo += ' · ' + b.etichetta
      })
      h += '<td class="' + cls + '" data-data="' + d + '" data-commessa="' + c.id + '" title="' + esc(titolo) + '"' + trascina + '>' + dentro + '</td>'
    })
    h += '</tr>'
  })
  return h
}
// Stato mostrato nella riga (HTML): quello della commessa in Anagrafiche (icona + parola + colore),
// più lo stato del piano quando conta (Bozza / Finito). Righe vecchie: stato del piano + «da collegare».
function etichettaStato(c) {
  if (c.interna) return 'interna'
  if (!c.collegata) return esc(c.stato + ' · da collegare')
  var s = badgeStato(c.stato_commessa, { corto: true })
  if (c.stato === 'Bozza') s += ' · piano in bozza'
  else if (c.stato === 'Finito') s += ' · piano finito'
  return s
}
// v12 (Umberto 9.11): lo stato della commessa a schermo è sempre icona + parola + colore.
// Le parole e i gruppi stanno in UN posto solo: C.STATI_COMMESSA (calcoli.js). Colori: CSS «.sc-<chiave>».
//   opz.corto: senza stato → «⚠️ Senza stato» (righe strette).
// v15: il vecchio cantieri.stato (Attivo / In pausa / Completato) non compare più (prima: «prima: …» accanto).
function badgeStato(valore, opz) {
  opz = opz || {}
  var s = C.statoCommessa(valore)
  var parola = s.gruppo === 'senza' && opz.corto ? 'Senza stato' : s.parola
  return '<span class="badge-stato sc-' + s.chiave + (s.gruppo === 'senza' ? ' senza' : '') + '">' + s.icona + ' ' + esc(parola) + '</span>'
}
function righePersone(giorni, oggi) {
  var dal = giorni[0], al = giorni[giorni.length - 1]
  var nelPeriodo = ST.dati.assegnazioni.filter(function (a) { return a.data >= dal && a.data <= al })
  var righe = ST.persone.map(function (p) { return { chiave: 'p:' + p.id, nome: p.nome, persona_id: p.id } })
  // v6: Esterni in un gruppo a parte, sotto, con il nome della ditta
  var esterni = ST.esterni.map(function (p) { return { chiave: 'p:' + p.id, nome: p.nome, persona_id: p.id, esterno: true, etichetta: p.etichetta } })
  var viste = {}; righe.concat(esterni).forEach(function (r) { viste[r.chiave] = 1 })
  // v11: chi è in archivio sta in fondo, nel suo gruppo: sempre se ha giornate nel periodo (i nomi sulle
  // assegnazioni vecchie restano), tutti gli altri solo con «Mostra archivio».
  var archivio = []
  function rigaArchivio(x) { return { chiave: 'p:' + x.id, nome: x.nome, persona_id: x.id, archivio: true, scritta: x.testo, esterno: x.rapporto === 'esterno', etichetta: x.etichetta } }
  nelPeriodo.forEach(function (a) {
    var k = C.chiavePersona(a)
    if (viste[k]) return
    viste[k] = 1
    if (inArch(a.persona_id)) {
      archivio.push(rigaArchivio(ST.archivio.find(function (x) { return x.id === a.persona_id })))
      return
    }
    righe.push({ chiave: k, nome: nomeChiave(k), persona_id: a.persona_id || null, segnaposto: !a.persona_id })
  })
  if (ST.mostraArchivio) ST.archivio.forEach(function (x) { if (!viste['p:' + x.id]) archivio.push(rigaArchivio(x)) })
  archivio.sort(function (a, b) { return a.nome.localeCompare(b.nome) })
  if (!righe.length && !esterni.length && !archivio.length) return ''
  if (esterni.length) {
    righe.push({ gruppo: true, n: esterni.length })
    righe = righe.concat(esterni)
  }
  if (archivio.length) {
    righe.push({ gruppoArchivio: true, n: archivio.length })
    righe = righe.concat(archivio)
  }
  var h = ''
  righe.forEach(function (r) {
    if (r.gruppoArchivio) {
      h += '<tr class="riga-gruppo riga-gruppo-archivio" data-gruppo="archivio"><td class="testa gruppo-archivio"><strong>🗄️ Archivio</strong>' +
        '<span class="sottoriga">' + r.n + (r.n === 1 ? ' persona' : ' persone') + ' · si legge, non si assegna</span></td>' +
        '<td class="gruppo-archivio-resto" colspan="' + giorni.length + '"></td></tr>'
      return
    }
    if (r.gruppo) {
      h += '<tr class="riga-gruppo" data-gruppo="esterni"><td class="testa gruppo-esterni"><strong>👷 Esterni</strong>' +
        '<span class="sottoriga">altre ditte · ' + r.n + (r.n === 1 ? ' persona' : ' persone') + ' · solo a mano</span></td>' +
        '<td class="gruppo-esterni-resto" colspan="' + giorni.length + '"></td></tr>'
      return
    }
    var mie = nelPeriodo.filter(function (a) { return C.chiavePersona(a) === r.chiave })
    h += '<tr data-riga="' + esc(r.chiave) + '"' + (r.archivio ? ' class="riga-archivio"' : r.esterno ? ' class="riga-esterno"' : '') + '><td class="testa"><strong>' + esc(r.nome) + '</strong>' +
      (r.esterno ? '<span class="etichetta-esterno">' + esc(r.etichetta) + '</span>' : '') +
      (r.archivio ? '<span class="scritta-archivio">🗄️ ' + esc(r.scritta) + '</span>' : '') +
      '<span class="sottoriga">' + fOre(C.sommaOre(mie)) + ' nel periodo</span></td>'
    giorni.forEach(function (d) {
      var info = C.infoGiorno(ST.cal, d)
      var ass = mie.filter(function (a) { return a.data === d }).sort(function (x, y) { return (x.posizione || 1) - (y.posizione || 1) })
      var assenza = r.persona_id ? C.assenzaDi(ST.dati.assenze, r.persona_id, d) : null
      var cls = 'cella' + (info.lavorativo && !assenza ? '' : ' nonlav') + (d === oggi ? ' oggi' : '')
      var titolo = r.nome + ' · ' + gAnno(d) + (info.etichetta ? ' · ' + info.etichetta : '')
      var dentro = ''
      if (assenza) {
        dentro += '<div class="assenza">' + esc(assenza.tipo) + '</div>'
        titolo += ' · ' + assenza.tipo + (assenza.nota ? ' (' + assenza.nota + ')' : '')
      }
      if (ass.length) {
        dentro = '<div class="chips">' + ass.map(function (a) {
          var c = ST.perId[a.commessa_id] || {}
          var col = colore(c)
          var testo = ST.zoom === 'settimana' ? c.numero + ' · ' + fOre(a.ore) : ST.zoom === 'mese' ? (c.numero || '').slice(3) + ' · ' + f(a.ore, 2) : f(a.ore, 1)
          titolo += ' · ' + c.numero + ' ' + (c.nome || '') + ' · ' + fOre(a.ore) + (a.nota ? ' · ' + a.nota : '')
          return '<div class="chip' + (a.nota && /ferie da recuperare/i.test(a.nota) ? ' recupero' : '') + '"' + (storica(a) ? '' : ' draggable="true" data-trascina="ass"') + ' data-ass="' + a.id + '" style="background:' + col + ';color:' + testoSu(col) + '">' + esc(testo) + '</div>'
        }).join('') + '</div>'
        if (assenza) {
          dentro = dentro.replace('<div class="chips">', '<div class="chips"><div class="chip" style="background:#9ca3af;color:#111">' + esc(assenza.tipo) + '</div>')
          titolo += ' · ATTENZIONE: assegnato/a durante ' + assenza.tipo
        }
      }
      h += '<td class="' + cls + '" data-data="' + d + '" data-persona="' + esc(r.chiave) + '" title="' + esc(titolo) + '">' + dentro + '</td>'
    })
    h += '</tr>'
  })
  return h
}

// ── «📋 Da pianificare» (v12, Umberto 9.11.2026) ────────────────────────────
// Senza testo: le commesse di LAVORO (✅ Lavoro da iniziare, 🔨 Lavoro in corso, stati nuovi) che non
// hanno ancora giorni nel Calendario, anche senza piano e senza date (C.daPianificare).
// Con testo nel campo Cerca: TUTTE le commesse di Anagrafiche, offerte comprese (C.cercaCommesse).
// Clic: piano già aperto → scheda; senza piano → «Pianifica commessa» con la ricerca già scritta.
function disegnaDaPianificare() {
  var el = $('dp-lista')
  if (!el || !ST.dati) return
  var testo = $('dp-cerca').value || ''
  var cerca = !!C.pulito(testo)
  var escludi = {}; ST.coda.forEach(function (r) { escludi[r.id] = 1 })
  var righe = cerca ? C.cercaCommesse(ST.dati.cantieri, ST.dati.commesse, testo)
    : C.daPianificare(ST.dati.cantieri, ST.dati.commesse, ST.dati.assegnazioni, escludi)
  var h = righe.map(function (r) {
    var k = r.cantiere, p = r.piano
    var giorni = p ? (ST.assPer[p.id] || []).length : 0
    var dove = p ? (giorni ? '📅 nel Calendario' : '🗓️ piano aperto, senza giorni') : (r.stato.gruppo === 'chiuso' ? 'non si pianifica' : '➕ non ancora nel Calendario')
    var chiusa = !p && r.stato.gruppo === 'chiuso'
    var ind = C.indirizzoCantiere(k)
    return '<button type="button" class="carta-dp' + (chiusa ? ' chiusa' : '') + '"' + (chiusa ? ' disabled' : '') +
      ' data-dp-cantiere="' + k.id + '"' + (p ? ' data-dp-piano="' + p.id + '"' : '') + '>' +
      '<strong><span class="num">' + esc(k.numero_commessa || 'senza numero') + '</span> ' + esc(k.nome) + '</strong>' +
      '<span class="dp-sotto">' + badgeStato(k.stato_commessa, { corto: true }) + tagCantiere(k) + ' <span class="dp-dove">' + dove + '</span></span>' +
      (ind ? '<span class="piccolo-testo">' + esc(ind) + '</span>' : '') + '</button>'
  }).join('')
  if (!righe.length) h = '<p class="aiuto">' + (cerca ? 'Nessuna commessa con «' + esc(testo) + '».' : 'Nessun lavoro da pianificare (✅ Lavoro da iniziare / 🔨 Lavoro in corso senza giorni).') + '</p>'
  if (!cerca) {
    var pc = C.commessePianificabili(ST.dati.cantieri, ST.dati.commesse)
    var resto = []
    if (pc.offerte.length) resto.push('📝 📤 ' + pc.offerte.length + (pc.offerte.length === 1 ? ' offerta' : ' offerte'))
    if (pc.rimandate.length) resto.push('⏸️ ' + pc.rimandate.length + (pc.rimandate.length === 1 ? ' rimandata' : ' rimandate'))
    if (pc.senzaStato) resto.push('⚠️ ' + pc.senzaStato + ' senza stato')
    if (resto.length) h += '<p class="aiuto dp-nota">Non in elenco: ' + resto.join(' · ') + '. Cercale qui sopra.</p>'
  }
  el.innerHTML = h
}

// ── Riparazioni in coda ─────────────────────────────────────────────────────
function disegnaCoda() {
  var el = $('coda-lista')
  if (!ST.coda.length) { el.innerHTML = '<p class="aiuto">Nessuna riparazione in coda.</p>'; return }
  el.innerHTML = ST.coda.map(function (r) {
    return '<div class="carta-coda" draggable="true" data-trascina="coda" data-commessa="' + r.id + '" style="border-left-color:' + colore(r) + '" tabindex="0" role="button" title="Trascina in una cella, oppure clic per aprire">' +
      '<strong>🔧 ' + esc(r.numero) + ' ' + esc(r.nome) + '</strong><span class="piccolo-testo">' + fOre(r.oreStimate) + ' stimate' +
      (r.indirizzo ? ' · ' + esc(r.indirizzo) : '') + '</span></div>'
  }).join('')
}

// ── «📋 Elenco» (v14, Umberto 9.11.2026: «come Programma» di Google Calendar; v15 10.11.2026: spunte e gruppi) ──
// Tutte le commesse di Anagrafiche in righe: stato (icona + parola + colore), numero, lavoro, cliente, località,
// date del Calendario («senza date» se non ci sono), persone. v15: si sceglie con le SPUNTE cosa vedere e stampare
// (ricordate sul dispositivo); con più stati l'elenco è diviso a gruppi nell'ordine di Umberto (in corso, da iniziare,
// offerte inviate, offerte da fare, rimandate, finiti, perse); in ogni gruppo per data d'inizio, senza date in fondo.
// Filtri veloci: «Questo mese», «Prossimi 4 mesi», «Tutte le date». «⚠️ Da programmare»: i Lavori da iniziare senza
// giorni, per mese previsto. La ricerca mentre scrivi trova anche Lavori finiti e Perse (come la v14).
// I calcoli sono in C.elencoCommesse (calcoli.js), qui solo il disegno.
// Clic sulla riga: piano → scheda; senza piano → scheda della commessa (dati, stato, «✏️ Cambia stato», «📋 Pianifica»).
// «📅 Vai al calendario» porta alla vista Cantieri sul primo giorno; «📅 Programma» al mese previsto. Stampa: tabella A4.
var EL_CHIAVE = 'calendario_elenco_filtri_v1'          // sessione del browser: ricerca e persona
var EL_CHIAVE_DISP = 'calendario_elenco_v15'           // dispositivo (localStorage): spunte e periodo
function leggiFiltriElenco() {
  try {
    var x = JSON.parse(sessionStorage.getItem(EL_CHIAVE) || 'null')
    if (x && typeof x === 'object') {
      if (typeof x.cerca === 'string') ST.elenco.cerca = x.cerca
      if (typeof x.persona === 'string') ST.elenco.persona = x.persona
    }
  } catch (e) { /* niente memoria: filtri di base */ }
  try {
    var y = JSON.parse(localStorage.getItem(EL_CHIAVE_DISP) || 'null')
    if (y && typeof y === 'object') {
      if (Array.isArray(y.stati)) ST.elenco.stati = C.statiElenco(y.stati)
      if (C.FILTRI_PERIODO.some(function (p) { return p.k === y.periodo })) ST.elenco.periodo = y.periodo
    }
  } catch (e) { /* niente memoria sul dispositivo: spunte di base */ }
}
function salvaFiltriElenco() {
  try { sessionStorage.setItem(EL_CHIAVE, JSON.stringify({ cerca: ST.elenco.cerca, persona: ST.elenco.persona })) } catch (e) { /* va bene lo stesso */ }
  try { localStorage.setItem(EL_CHIAVE_DISP, JSON.stringify({ stati: C.statiElenco(ST.elenco.stati), periodo: ST.elenco.periodo })) } catch (e) { /* va bene lo stesso */ }
}
function statiScelti() { return C.statiElenco(ST.elenco.stati) }
function opzioniPersona() {
  var persone = '<option value="">Tutte le persone</option>'
  function gruppo(titolo, l) {
    return l.length ? '<optgroup label="' + esc(titolo) + '">' + l.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.nome) + '</option>' }).join('') + '</optgroup>' : ''
  }
  return persone + gruppo('Dipendenti', ST.persone) + gruppo('👷 Esterni', ST.esterni) + gruppo('🗄️ Archivio', ST.archivio)
}
function stessiStati(a, b) { return a.length === b.length && a.every(function (x) { return b.indexOf(x) >= 0 }) }
function filtriElencoAttivi() {
  var f = ST.elenco
  return !!(C.pulito(f.cerca) || f.daProgrammare || !stessiStati(statiScelti(), C.STATI_ELENCO_BASE) || f.periodo !== 'tutto' || f.persona)
}
// Spunte che si vedono: le 7 di Umberto; «⚠️ Altro» solo se ci sono commesse senza stato / da collegare (o è tolta)
function spunteVisibili(e) {
  return C.FILTRI_STATO_ELENCO.filter(function (f) { return f.chiave !== 'altro' || e.totali.altro || e.stati.indexOf('altro') < 0 })
}
function testoFiltriElenco(e) {
  var f = ST.elenco, out = []
  if (f.daProgrammare) out.push('⚠️ Da programmare: Lavori da iniziare senza giorni nel Calendario, per mese previsto')
  else {
    var vis = spunteVisibili(e)
    out.push('Stati: ' + (vis.every(function (x) { return e.stati.indexOf(x.chiave) >= 0 }) ? 'Tutto' :
      vis.filter(function (x) { return e.stati.indexOf(x.chiave) >= 0 }).map(function (x) { return x.testo }).join(', ') || 'nessuno'))
    var iv = C.intervalloPeriodoElenco(f.periodo, C.oggiIso())
    var per = C.FILTRI_PERIODO.find(function (x) { return x.k === f.periodo })
    if (iv) out.push('Periodo: ' + (per ? per.n : f.periodo) + ' (' + C.fmtDataAnno(iv.dal) + ' – ' + C.fmtDataAnno(iv.al) + '; senza date comprese)')
    if (e.svelaArchivio) out.push('cercando: anche Lavori finiti e Perse')
  }
  if (f.persona) out.push('Persona: ' + (ST.nomi[f.persona] || ''))
  if (C.pulito(f.cerca)) out.push('Cerca: «' + C.pulito(f.cerca) + '»')
  return out.join(' · ')
}
function datePeriodo(r) {
  if (!r.dal) return ''
  return r.dal === r.al ? 'il ' + gAnno(r.dal) : 'dal ' + gAnno(r.dal) + ' al ' + gAnno(r.al)
}
function nomiPersone(r, tutti) {
  var n = r.persone.map(function (id) { return ST.nomi[id] || 'Persona sconosciuta' }).sort()
  return !tutti && n.length > 4 ? n.slice(0, 4).join(', ') + ' e altre ' + (n.length - 4) : n.join(', ')
}
function badgeElenco(r) {
  if (r.stato.chiave === 'da_collegare') return '<span class="badge-stato senza sc-da_collegare">' + r.stato.icona + ' ' + esc(r.stato.parola) + '</span>'
  return badgeStato(r.cantiere ? r.cantiere.stato_commessa : null)
}
// v15 · accanto a «✅ Lavoro da iniziare»: «📅 programmato» con le date, oppure «⚠️ da programmare» (+ periodo previsto)
function testoProgramma(programma, dal, al, periodo, meseInizio) {
  if (programma === 'programmato') return '📅 programmato ' + (dal === al ? 'il ' + gAnno(dal) : 'dal ' + gAnno(dal) + ' al ' + gAnno(al))
  if (programma === 'da_programmare') {
    var prev = C.pulito(periodo) || C.testoMese(meseInizio)
    return '⚠️ da programmare' + (prev ? ' · previsto: ' + prev : '')
  }
  return ''
}
function tagProgramma(programma, dal, al, periodo, meseInizio) {
  var t = testoProgramma(programma, dal, al, periodo, meseInizio)
  return t ? ' <span class="tag-programma ' + (programma === 'programmato' ? 'programmato' : 'da-programmare') + '">' + esc(t) + '</span>' : ''
}
function rigaElenco(r) {
  var p = r.piano, k = r.cantiere
  var cliente = r.cliente
    ? '<span class="el-cliente' + (r.clienteStato === 'non_leggibile' ? ' el-manca' : '') + '">👤 ' + esc(r.cliente) + '</span>'
    : '<span class="el-cliente el-manca">👤 cliente non indicato</span>'
  var loc = r.localita ? '<span class="el-loc">📍 ' + esc(r.localita) + '</span>' : '<span class="el-loc el-manca">📍 località non indicata</span>'
  var quando
  if (r.dal) quando = '<span class="el-date">📅 ' + datePeriodo(r) + '</span>' + (r.persone.length ? '<span class="el-persone">👷 ' + esc(nomiPersone(r)) + '</span>' : '')
  else quando = '<span class="el-date el-senza">🗓️ senza date</span><span class="el-dove">' +
    (r.coda ? '🔧 riparazione in coda' : p ? 'piano aperto, senza giorni' : r.archivio ? 'non si pianifica' : 'non ancora nel Calendario') + '</span>'
  var note = []
  if (r.nota) note.push('<span class="el-nota">📝 ' + esc(r.nota) + '</span>')
  if (r.richiamo) note.push('<span class="el-nota">📞 Richiamare il ' + esc(gAnno(r.richiamo)) + '</span>')
  var testa = '<span class="el-r1">' + badgeElenco(r) + tagProgramma(r.programma, r.dal, r.al, r.periodo, r.meseInizio) +
    (r.archivio ? ' <span class="el-archivio">🗄️ in archivio</span>' : '') +
    ' <span class="num">' + esc(r.numero || 'senza numero') + '</span> <strong class="el-nome">' + esc(r.nome) + '</strong></span>' +
    '<span class="el-r2">' + cliente + loc + '</span><span class="el-r3">' + quando + '</span>' +
    (note.length ? '<span class="el-r4">' + note.join('') + '</span>' : '')
  var h = '<div class="el-riga' + (r.archivio ? ' archivio' : '') + '" data-el="' + esc(r.chiave) + '"' + (r.dal ? ' data-dal="' + r.dal + '"' : '') + '>'
  h += (p || k)
    ? '<button type="button" class="el-apri"' + (p ? ' data-el-piano="' + esc(p.id) + '"' : ' data-el-cantiere="' + esc(k.id) + '"') + '>' + testa + '</button>'
    : '<div class="el-apri sola">' + testa + '</div>'
  if (p && r.dal) h += '<button type="button" class="el-vai" data-el-vai="' + esc(p.id) + '">📅 Vai al calendario</button>'
  if (k && r.programma === 'da_programmare') h += '<button type="button" class="el-vai el-programma" data-el-programma="' + esc(k.id) + '">📅 Programma</button>'
  return h + '</div>'
}
function rigaStampa(r) {
  var dove = [r.cliente || 'cliente non indicato', r.localita].filter(Boolean)
  var altro = []
  var tp = testoProgramma(r.programma, r.dal, r.al, r.periodo, r.meseInizio)
  if (r.nota) altro.push('Nota: ' + r.nota)
  if (r.richiamo) altro.push('Richiamare il ' + C.fmtDataAnno(r.richiamo))
  return '<tr><td class="st-stato">' + esc(r.stato.icona + ' ' + r.stato.parola) + (tp ? '<br><span class="st-programma">' + esc(tp) + '</span>' : '') + '</td><td class="st-num">' + esc(r.numero || '–') + '</td>' +
    '<td><strong>' + esc(r.nome) + '</strong><br>' + esc(dove.join(' · ')) +
    (r.persone.length ? '<br><span class="st-persone">Persone: ' + esc(nomiPersone(r, true)) + '</span>' : '') +
    (altro.length ? '<br><span class="st-nota">' + esc(altro.join(' · ')) + '</span>' : '') + '</td>' +
    '<td class="st-date">' + (r.dal ? esc(r.dal === r.al ? C.fmtDataAnno(r.dal) : C.fmtDataAnno(r.dal) + ' – ' + C.fmtDataAnno(r.al)) : 'senza date') + '</td></tr>'
}
function datiElenco(extra) {
  var escludi = {}; ST.coda.forEach(function (r) { escludi[r.id] = 1 })
  return C.elencoCommesse(Object.assign({
    cantieri: ST.dati.cantieri, commesse: ST.dati.commesse, assegnazioni: ST.dati.assegnazioni, clienti: ST.dati.clienti,
    oggi: C.oggiIso(), coda: escludi, stati: ST.elenco.stati, periodo: ST.elenco.periodo, persona: ST.elenco.persona,
    cerca: ST.elenco.cerca, daProgrammare: !!ST.elenco.daProgrammare
  }, extra || {}))
}
function disegnaSpunte(e) {
  var box = $('el-spunte')
  var attiva = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.spunta : null
  var vis = spunteVisibili(e)
  var sel = vis.filter(function (f) { return e.stati.indexOf(f.chiave) >= 0 }).length
  var h = '<label class="el-spunta el-spunta-tutto"><input type="checkbox" data-spunta="tutto"' + (sel === vis.length ? ' checked' : '') + '> <span>Tutto</span></label>'
  h += vis.map(function (f) {
    var on = e.stati.indexOf(f.chiave) >= 0
    return '<label class="el-spunta' + (on ? ' on' : '') + ' sp-' + f.chiave + '"><input type="checkbox" data-spunta="' + f.chiave + '"' + (on ? ' checked' : '') + '> <span>' +
      f.icona + ' ' + esc(f.testo) + ' <span class="el-n">(' + e.conteggi[f.chiave] + ')</span></span></label>'
  }).join('')
  box.innerHTML = h
  var tutto = box.querySelector('[data-spunta="tutto"]')
  tutto.indeterminate = sel > 0 && sel < vis.length
  box.classList.toggle('spento', !!ST.elenco.daProgrammare)
  box.querySelectorAll('input').forEach(function (i) { i.disabled = !!ST.elenco.daProgrammare })
  if (attiva) { var x = box.querySelector('[data-spunta="' + attiva + '"]'); if (x) x.focus() }
}
function disegnaPeriodi(e) {
  var icone = { mese: '📅', '4mesi': '📆', tutto: '🗂️' }
  var h = C.FILTRI_PERIODO.map(function (p) {
    return '<button type="button" class="el-periodo" data-periodo="' + p.k + '" aria-pressed="' + String(!ST.elenco.daProgrammare && ST.elenco.periodo === p.k) + '"' +
      (ST.elenco.daProgrammare ? ' disabled' : '') + '>' + (icone[p.k] || '') + ' ' + esc(p.n) + '</button>'
  }).join('')
  h += '<button type="button" class="el-periodo el-dp' + (e.nDaProgrammare ? ' ci-sono' : '') + '" id="el-da-programmare" data-da-programmare aria-pressed="' + String(!!ST.elenco.daProgrammare) + '">' +
    (e.nDaProgrammare ? '⚠️ Da programmare (' + e.nDaProgrammare + ')' : '✅ Da programmare (0)') + '</button>'
  $('el-periodi').innerHTML = h
}
function disegnaElenco() {
  if (!ST.dati || !$('el-lista')) return
  var op = opzioniPersona(), sp = $('el-persona')
  if (sp.dataset.opz !== op) { sp.innerHTML = op; sp.dataset.opz = op }
  sp.value = ST.elenco.persona
  if (sp.value !== ST.elenco.persona) { ST.elenco.persona = ''; sp.value = '' }       // persona che non c'è più
  sp.disabled = !!ST.elenco.daProgrammare
  if ($('el-cerca').value !== ST.elenco.cerca) $('el-cerca').value = ST.elenco.cerca
  var e = datiElenco()
  disegnaSpunte(e); disegnaPeriodi(e)
  var h = ''
  // Zero commesse da Anagrafiche: non può essere (ce ne sono sempre). È un errore a schermo, mai un elenco vuoto muto.
  if (!e.nCommesse) h += '<div class="esito ko" id="el-zero">Nessuna commessa letta da Anagrafiche (0 righe dalla tabella cantieri). ' +
    'Se in Anagrafiche ci sono commesse, il database non le dà a questo utente: esci, rientra e riprova. L\'elenco qui sotto NON è attendibile.</div>'
  if (ST.dati.senzaCliente) h += '<div class="esito attenzione">👤 ' + esc(ST.dati.senzaCliente) + '</div>'
  if (ST.dati.erroreClienti) h += '<div class="esito attenzione">👤 ' + esc(ST.dati.erroreClienti) + ' Accanto a quelle commesse c’è scritto «' + esc(C.CLIENTE_NON_LEGGIBILE) + '».</div>'
  if (ST.elenco.daProgrammare) h += '<div class="esito attenzione el-dp-testa">⚠️ <strong>Da programmare</strong>: i «✅ Lavori da iniziare» senza giorni nel Calendario, in ordine di mese previsto (senza mese in fondo). ' +
    'Premi «📅 Programma» per aprire il Calendario nel mese previsto. <button type="button" class="grande" id="el-dp-esci">↩️ Torna all\'elenco</button></div>'
  e.gruppi.forEach(function (g) {
    h += '<section class="el-gruppo el-g-' + g.chiave + '" data-gruppo="' + g.chiave + '"><h3 class="el-mese">' + g.icona + ' ' + esc(g.titolo) +
      ' <span class="el-n">(' + g.righe.length + (g.nSenzaDate && g.nConDate ? ', di cui ' + g.nSenzaDate + ' senza date in fondo' : '') + ')</span></h3>' +
      g.righe.map(rigaElenco).join('') + '</section>'
  })
  if (!ST.elenco.daProgrammare && !e.stati.length) h += '<div class="esito attenzione" id="el-vuoto">Nessuno stato spuntato: spunta qui sopra cosa vuoi vedere (o «Tutto»).</div>'
  else if (!e.righe.length && e.nCommesse) h += '<div class="esito attenzione" id="el-vuoto">' +
    (ST.elenco.daProgrammare && !C.pulito(ST.elenco.cerca) ? '✅ Nessun lavoro da programmare: tutti i Lavori da iniziare hanno giorni nel Calendario.' : 'Nessuna commessa con questi filtri.' + (filtriElencoAttivi() ? ' Premi «✖️ Togli i filtri».' : '')) + '</div>'
  $('el-lista').innerHTML = h
  var conta = e.righe.length + (e.righe.length === 1 ? ' commessa' : ' commesse') + ' in elenco · ' +
    (e.righe.length - e.senzaDate.length) + ' con date · ' + e.senzaDate.length + ' senza date'
  if (e.nArchivioNascoste) conta += ' · 🗄️ ' + e.nArchivioNascoste + ' fra Lavori finiti e Perse non spuntati'
  $('el-conta').textContent = conta
  $('el-pulisci').hidden = !filtriElencoAttivi()
  // Tabella per la stampa A4 (si vede solo stampando). La testata si ripete su ogni pagina. Stampa = quello che si vede.
  var oggi = C.oggiIso()
  var t = '<thead><tr><th colspan="4" class="st-testa">Carpenteria Ticinese Sagl · Calendario · Elenco commesse · stampato il ' + C.fmtDataAnno(oggi) +
    '<br><span class="st-filtri">' + esc(testoFiltriElenco(e)) + ' · ' + e.righe.length + (e.righe.length === 1 ? ' commessa' : ' commesse') + '</span></th></tr>' +
    '<tr><th>Stato</th><th>N.</th><th>Commessa · cliente · località · persone</th><th>Date</th></tr></thead>'
  e.gruppi.forEach(function (g) {
    // il titolo del gruppo sta con la prima riga (mai da solo in fondo alla pagina)
    t += '<tbody class="st-inizio"><tr class="st-mese"><th colspan="4">' + esc(g.icona + ' ' + g.titolo + ' (' + g.righe.length + ')') + '</th></tr>' + rigaStampa(g.righe[0]) + '</tbody>'
    if (g.righe.length > 1) t += '<tbody>' + g.righe.slice(1).map(rigaStampa).join('') + '</tbody>'
  })
  if (!e.righe.length) t += '<tbody><tr><td colspan="4">Nessuna commessa con questi filtri.</td></tr></tbody>'
  $('el-stampa-tab').innerHTML = t
}
function vaiAlCalendario(pianoId) {
  var r = (ST.assPer[pianoId] || []).map(function (a) { return a.data }).sort()
  if (!r.length) return
  ST.ancora = r[0]
  naviga('piano', 'cantieri')
  lampeggiaRiga(pianoId)
}
function lampeggiaRiga(pianoId) {
  var tr = document.querySelector('tr[data-riga="' + pianoId + '"]')
  if (tr) { tr.classList.add('lampeggia'); tr.scrollIntoView({ block: 'center' }); setTimeout(function () { tr.classList.remove('lampeggia') }, 2600) }
}
// v15 · «📅 Programma» (Umberto 10.11): la griglia nel mese previsto (senza mese: nel mese corrente), vista Cantieri, a mese.
// Con il piano: la sua riga lampeggia (clic su una cella = assegna giorni e persone). Senza piano: «Pianifica commessa»
// già filtrato su quella commessa (si crea il piano in Bozza, poi la scheda con «Riempi» e «Assegna»).
async function programmaCommessa(cantiereId) {
  var k = cantiereDi(cantiereId)
  if (!k) { mostraErrore('Commessa non trovata in Anagrafiche. Ricarica la pagina.'); return }
  var mi = C.pulito(k.mese_inizio_previsto).slice(0, 10)
  var oggi = C.oggiIso()
  ST.ancora = /^\d{4}-\d{2}-\d{2}$/.test(mi) ? (mi.slice(0, 7) === oggi.slice(0, 7) ? oggi : mi) : oggi
  ST.zoom = 'mese'
  naviga('piano', 'cantieri')
  var p = ST.dati.commesse.find(function (c) { return c.cantiere_id === k.id })
  toast((k.numero_commessa || k.nome) + ': Calendario aperto a ' + C.MESI[C.mese(ST.ancora)] + ' ' + C.anno(ST.ancora) + (mi ? ' (mese previsto)' : ' (mese previsto non indicato)'))
  if (p) lampeggiaRiga(p.id)
  else await apriPianifica({ cerca: C.pulito(k.numero_commessa) || C.pulito(k.nome) })
}
function apriDaProgrammare() {
  ST.elenco.daProgrammare = true
  ST.elenco.cerca = ''
  salvaFiltriElenco()
  if (ST.pagina === 'piano' && ST.vista === 'elenco') disegna(); else naviga('piano', 'elenco')
}
function collegaElenco() {
  leggiFiltriElenco()
  $('el-cerca').addEventListener('input', function () { ST.elenco.cerca = $('el-cerca').value; salvaFiltriElenco(); disegnaElenco() })
  $('el-persona').addEventListener('change', function () { ST.elenco.persona = $('el-persona').value; salvaFiltriElenco(); disegnaElenco() })
  $('el-spunte').addEventListener('change', function (ev) {
    var i = ev.target.closest('[data-spunta]')
    if (!i) return
    var e = datiElenco(), vis = spunteVisibili(e).map(function (f) { return f.chiave })
    var stati = statiScelti()
    if (i.dataset.spunta === 'tutto') {
      var tutti = vis.every(function (k) { return stati.indexOf(k) >= 0 })
      stati = tutti ? stati.filter(function (k) { return vis.indexOf(k) < 0 }) : C.ORDINE_ELENCO.slice()
    } else if (i.checked) stati = stati.concat([i.dataset.spunta])
    else stati = stati.filter(function (k) { return k !== i.dataset.spunta })
    ST.elenco.stati = C.statiElenco(stati)
    salvaFiltriElenco(); disegnaElenco()
  })
  $('el-periodi').addEventListener('click', function (ev) {
    var b = ev.target.closest('button')
    if (!b || b.disabled) return
    if (b.hasAttribute('data-da-programmare')) { ST.elenco.daProgrammare = !ST.elenco.daProgrammare; salvaFiltriElenco(); disegnaElenco(); return }
    ST.elenco.periodo = b.dataset.periodo
    salvaFiltriElenco(); disegnaElenco()
  })
  $('el-pulisci').addEventListener('click', function () {
    ST.elenco = { cerca: '', stati: C.STATI_ELENCO_BASE.slice(), periodo: 'tutto', persona: '', daProgrammare: false }
    salvaFiltriElenco(); disegnaElenco(); $('el-cerca').focus()
  })
  $('el-stampa').addEventListener('click', function () { disegnaElenco(); window.print() })
  $('el-lista').addEventListener('click', function (e) {
    if (e.target.closest('#el-dp-esci')) { ST.elenco.daProgrammare = false; salvaFiltriElenco(); disegnaElenco(); return }
    var v = e.target.closest('[data-el-vai]')
    if (v) { vaiAlCalendario(v.dataset.elVai); return }
    var pr = e.target.closest('[data-el-programma]')
    if (pr) { esegui(function () { return programmaCommessa(pr.dataset.elProgramma) }); return }
    var b = e.target.closest('.el-apri[data-el-piano], .el-apri[data-el-cantiere]')
    if (!b) return
    if (b.dataset.elPiano) { apriCommessa(b.dataset.elPiano); return }
    apriSchedaCommessa(b.dataset.elCantiere)
  })
}

// ── v15 · Home: «⚠️ N lavori da programmare» (Umberto 10.11) ─────────────────
// Numero ben visibile sopra la griglia; clic → Elenco con il filtro «⚠️ Da programmare». N = 0: «✅ Nessun lavoro da programmare».
function disegnaDaProgrammareHome() {
  var b = $('tasto-da-programmare')
  if (!b) return
  var n = datiElenco({ daProgrammare: true, cerca: '' }).nDaProgrammare
  b.className = 'tasto-da-programmare grande' + (n ? ' ci-sono' : ' zero')
  b.textContent = n ? '⚠️ ' + n + (n === 1 ? ' lavoro da programmare' : ' lavori da programmare') : '✅ Nessun lavoro da programmare'
  b.dataset.n = n
}

// ── v15 · Scheda della commessa senza piano (dall'Elenco) ──────────────────────
// Dati di Anagrafiche in sola lettura, lo stato con «✏️ Cambia stato», e «📋 Pianifica nel Calendario».
function cantiereDi(id) { return (ST.dati.cantieri || []).find(function (k) { return k.id === id }) || null }
function apriSchedaCommessa(cantiereId) {
  var k = cantiereDi(cantiereId)
  if (!k) { mostraErrore('Commessa non trovata in Anagrafiche. Ricarica la pagina.'); return null }
  var w = apriFinestra((k.numero_commessa || 'senza numero') + ' · ' + k.nome, { centro: true })
  var cl = C.clienteDi(k, ST.dati.clienti)
  var chiusa = C.statoCommessa(k.stato_commessa).gruppo === 'chiuso'
  w.corpo.innerHTML = '<div class="sezione"><h3>📇 Commessa (da Anagrafiche)</h3><div class="riquadro"><dl>' +
    '<dt>Numero</dt><dd>' + esc(k.numero_commessa || 'senza numero') + '</dd><dt>Nome</dt><dd>' + esc(k.nome) + '</dd>' +
    '<dt>Cliente</dt><dd>' + (cl.testo ? esc(cl.testo) : '<em>non indicato</em>') + '</dd>' +
    '<dt>Indirizzo</dt><dd>' + (C.indirizzoCantiere(k) ? esc(C.indirizzoCantiere(k)) : '<strong>mancante</strong>') + '</dd></dl></div>' +
    bloccoStatoCommessa(k) +
    '<p class="aiuto">Nome, numero, cliente e indirizzo si cambiano in Anagrafiche. Non ancora nel Calendario.</p></div>' +
    '<div class="riga-bottoni">' + (!chiusa && ST.dati.versioneDb >= 2 ? '<button type="button" class="primario grande" id="sk-pianifica">📋 Pianifica nel Calendario</button>' : '') +
    '<button type="button" class="grande" id="sk-chiudi">Chiudi</button></div>'
  w.corpo.querySelector('#sk-chiudi').addEventListener('click', w.chiudi)
  var bp = w.corpo.querySelector('#sk-pianifica')
  if (bp) bp.addEventListener('click', function () { w.chiudi(); esegui(function () { return apriPianifica({ cerca: C.pulito(k.numero_commessa) || C.pulito(k.nome) }) }) })
  return w
}

// ── v15 · «✏️ Cambia stato» (Umberto 10.11, PRIORITÀ 1) ──────────────────────
// La tabella cantieri è di Anagrafiche: il Calendario chiama SOLO la funzione del database
// anag_commessa_cambia_stato (scrive lo stato e lo storico). Mai un update su cantieri.
// ST.statoFunzione: 'manca' (database senza ANAG_12, o funzione non trovata = PGRST202) → tasto disattivato
// con la scritta «Si attiva dopo l'aggiornamento del database», niente errore rosso.
function bloccoStatoCommessa(k) {
  return '<div class="stato-commessa" data-stato-cantiere="' + esc(k.id) + '">' + htmlStatoCommessa(k) + '</div>'
}
function programmaCantiere(k) {
  var p = ST.dati.commesse.find(function (c) { return c.cantiere_id === k.id })
  var d = p ? (ST.assPer[p.id] || []).map(function (a) { return a.data }).sort() : []
  return { tipo: C.programmaDi(C.statoCommessa(k.stato_commessa), d[0] || null), dal: d[0] || null, al: d[d.length - 1] || null }
}
function tagCantiere(k) { var pr = programmaCantiere(k); return tagProgramma(pr.tipo, pr.dal, pr.al, k.periodo_previsto, k.mese_inizio_previsto) }
function htmlStatoCommessa(k) {
  var pr = programmaCantiere(k)
  var h = '<div class="sc-riga"><span class="sc-etichetta">Stato:</span> ' + badgeStato(k.stato_commessa) +
    tagProgramma(pr.tipo, pr.dal, pr.al, k.periodo_previsto, k.mese_inizio_previsto) + '</div>'
  if (C.pulito(k.stato_nota)) h += '<div class="sc-nota">📝 Nota: ' + esc(C.pulito(k.stato_nota)) + '</div>'
  if (C.pulito(k.richiamo_il)) h += '<div class="sc-nota">📞 Richiamare il ' + esc(gAnno(C.pulito(k.richiamo_il).slice(0, 10))) + '</div>'
  if (C.pulito(k.periodo_previsto) || C.pulito(k.mese_inizio_previsto)) h += '<div class="sc-nota">🗓️ Periodo previsto: ' +
    esc([C.pulito(k.periodo_previsto), C.pulito(k.mese_inizio_previsto) ? 'da ' + C.testoMese(k.mese_inizio_previsto) : ''].filter(Boolean).join(' · ')) + '</div>'
  var manca = ST.statoFunzione === 'manca'
  h += '<button type="button" class="tasto-cambia-stato grande" data-cambia-stato="' + esc(k.id) + '"' + (manca ? ' disabled aria-disabled="true"' : '') + '>✏️ Cambia stato</button>'
  if (manca) h += '<p class="aiuto sc-manca">⏳ ' + esc(C.TESTO_FUNZIONE_MANCA) + '.</p>'
  return h
}
function aggiornaBlocchiStato() {
  document.querySelectorAll('[data-stato-cantiere]').forEach(function (el) {
    var k = cantiereDi(el.dataset.statoCantiere)
    if (k) el.innerHTML = htmlStatoCommessa(k)
  })
}
document.addEventListener('click', function (ev) {
  var b = ev.target.closest && ev.target.closest('[data-cambia-stato]')
  if (b && !b.disabled) apriCambiaStato(b.dataset.cambiaStato)
})
function opzioniMeseAnno(iso) {
  var a0 = C.anno(C.oggiIso()), m = iso ? +iso.slice(5, 7) : 0, a = iso ? +iso.slice(0, 4) : 0
  var mesi = '<option value="">— mese —</option>' + C.MESI.slice(1).map(function (n, i) { return '<option value="' + String(i + 1).padStart(2, '0') + '"' + (m === i + 1 ? ' selected' : '') + '>' + esc(n) + '</option>' }).join('')
  var anni = [a0 - 1, a0, a0 + 1, a0 + 2, a0 + 3]
  if (a && anni.indexOf(a) < 0) anni.push(a)
  var anniH = '<option value="">— anno —</option>' + anni.map(function (x) { return '<option value="' + x + '"' + (x === a ? ' selected' : '') + '>' + x + '</option>' }).join('')
  return { mesi: mesi, anni: anniH }
}
function apriCambiaStato(cantiereId) {
  var k = cantiereDi(cantiereId)
  if (!k) { mostraErrore('Commessa non trovata in Anagrafiche. Ricarica la pagina.'); return null }
  if (ST.statoFunzione === 'manca') { toast(C.TESTO_FUNZIONE_MANCA + '.'); return null }
  var attuale = C.statoCommessa(k.stato_commessa)
  var scelta = C.statoPerChiave(attuale.chiave) ? attuale.chiave : null
  var w = apriFinestra('✏️ Cambia stato · ' + (k.numero_commessa || k.nome), { centro: true, proteggi: true })
  var mi = C.pulito(k.mese_inizio_previsto).slice(0, 10), oma = opzioniMeseAnno(/^\d{4}-\d{2}/.test(mi) ? mi : '')
  w.corpo.innerHTML = '<p><strong>' + esc((k.numero_commessa || 'senza numero') + ' · ' + k.nome) + '</strong><br>Stato di adesso: ' + badgeStato(k.stato_commessa) + '</p>' +
    '<p class="aiuto">Scegli il nuovo stato:</p><div class="cs-stati" role="radiogroup" aria-label="Nuovo stato">' + C.STATI_COMMESSA.map(function (s) {
      return '<button type="button" role="radio" aria-checked="' + String(s.chiave === scelta) + '" class="cs-stato sc-' + s.chiave + (s.chiave === scelta ? ' scelto' : '') + '" data-cs="' + s.chiave + '">' +
        '<span class="cs-icona">' + s.icona + '</span> ' + esc(s.parola) + '</button>'
    }).join('') + '</div>' +
    '<div class="campi">' + campo('Nota (facoltativa)', '<input id="cs-nota" type="text" maxlength="500" autocomplete="off" value="' + esc(C.pulito(k.stato_nota)) + '" placeholder="es. attesa licenza edilizia">') + '</div>' +
    '<div class="campi" id="cs-richiamo-campo" hidden>' + campo('Richiamare il', '<input id="cs-richiamo" type="date" value="' + esc(C.pulito(k.richiamo_il).slice(0, 10)) + '">') + '</div>' +
    '<div class="campi" id="cs-periodo-campo" hidden>' +
    campo('Periodo previsto', '<input id="cs-periodo" type="text" maxlength="200" autocomplete="off" value="' + esc(C.pulito(k.periodo_previsto)) + '" placeholder="es. marzo 2027, dicembre o gennaio">') +
    '<div class="campo"><label for="cs-mese">Mese di inizio</label><div class="cs-mese-anno"><select id="cs-mese" aria-label="Mese di inizio">' + oma.mesi + '</select>' +
    '<select id="cs-anno" aria-label="Anno di inizio">' + oma.anni + '</select></div></div></div>' +
    '<div id="cs-esito"></div>' +
    '<div class="riga-bottoni"><button type="button" class="primario grande" id="cs-ok">✔️ Conferma</button><button type="button" class="grande" id="cs-annulla">Annulla</button></div>' +
    '<p class="aiuto">Lo stato lo scrive Anagrafiche (funzione del database) e resta nello storico della commessa: chi, quando, prima → dopo.</p>'
  var q = function (s) { return w.corpo.querySelector(s) }
  function mostraCampi() {
    q('#cs-richiamo-campo').hidden = scelta !== 'rimandata'
    q('#cs-periodo-campo').hidden = scelta !== 'lavoro_da_iniziare'
  }
  mostraCampi()
  w.corpo.querySelectorAll('[data-cs]').forEach(function (b) {
    b.addEventListener('click', function () {
      scelta = b.dataset.cs
      w.sporca = true
      w.corpo.querySelectorAll('[data-cs]').forEach(function (x) { var on = x === b; x.classList.toggle('scelto', on); x.setAttribute('aria-checked', String(on)) })
      mostraCampi()
      q('#cs-esito').innerHTML = ''
    })
  })
  q('#cs-annulla').addEventListener('click', function () { richiediChiusura(w) })
  q('#cs-ok').addEventListener('click', function () {
    esegui(async function () {
      var esito = q('#cs-esito')
      if (!scelta) { esito.innerHTML = '<div class="esito ko">Scegli uno dei 7 stati.</div>'; return }
      var mese = q('#cs-mese').value, annoS = q('#cs-anno').value
      if ((mese && !annoS) || (!mese && annoS)) { esito.innerHTML = '<div class="esito ko">Mese di inizio: scegli il mese e l\'anno (o nessuno dei due).</div>'; return }
      // contratto ANAG_12: la funzione scrive i valori come li riceve → si mandano SEMPRE nota, richiamo, periodo e mese
      // (la finestra parte con quelli di adesso, anche se i campi non si vedono per lo stato scelto)
      var req = C.richiestaCambioStato(k.id, scelta, { nota: q('#cs-nota').value, richiamo: q('#cs-richiamo').value,
        periodo: q('#cs-periodo').value, meseInizio: mese && annoS ? annoS + '-' + mese : '' }, k)
      if (!req.ok) { esito.innerHTML = '<div class="esito ' + (req.niente ? 'attenzione" id="cs-niente' : 'ko') + '">' + esc(req.messaggio) + '</div>'; return }
      var ok = q('#cs-ok')
      ok.disabled = true; ok.textContent = '⏳ Salvo…'
      var r = await D.cambiaStatoCommessa(req.parametri)
      ok.disabled = false; ok.textContent = '✔️ Conferma'
      if (!r.ok) {
        var err = C.erroreCambioStato(r.errore)
        if (err.tipo === 'sessione') { w.sporca = false; mostraLogin(err.testo); return }
        if (err.tipo === 'manca') {
          ST.statoFunzione = 'manca'
          esito.innerHTML = '<div class="esito attenzione" id="cs-manca">⏳ ' + esc(err.testo) + ' Lo stato NON è cambiato.</div>'
          ok.disabled = true
          aggiornaBlocchiStato()
          return
        }
        esito.innerHTML = '<div class="esito ko" id="cs-errore">' + esc(err.testo) + '</div>'
        return
      }
      var rr = C.rispostaCambioStato(r.data, req.parametri)
      if (!rr.ok) { esito.innerHTML = '<div class="esito ko" id="cs-errore">' + esc(rr.errore.testo) + '</div>'; return }
      ST.statoFunzione = 'ok'
      if (!rr.cambiato) {
        Object.assign(k, rr.valori); aggiornaBlocchiStato()          // la copia in memoria = quello che dice il database
        esito.innerHTML = '<div class="esito attenzione" id="cs-niente">' + esc(C.TESTO_NIENTE_DA_CAMBIARE) + ': il database non ha cambiato niente.</div>'
        return
      }
      // il database ha scritto: si aggiorna la copia in memoria con i valori che ha scritto lui (niente ricarica di tutto)
      var prima = C.testoStato(k.stato_commessa)
      Object.assign(k, rr.valori)
      w.sporca = false
      w.chiudi()
      ricostruisci(); disegna(); aggiornaBlocchiStato()
      toast('✔️ ' + (k.numero_commessa || k.nome) + ': stato cambiato · ' + prima + ' → ' + C.testoStato(k.stato_commessa))
    })
  })
  q('#cs-ok').focus()
  return w
}

// ── Trascinare (PC) ─────────────────────────────────────────────────────────
var _trascinato = null
function avviaTrascinamento() {
  document.addEventListener('dragstart', function (e) {
    var t = e.target.closest && e.target.closest('[data-trascina]')
    if (!t) return
    _trascinato = { tipo: t.dataset.trascina, commessa_id: t.dataset.commessa, data: t.dataset.data, ass: t.dataset.ass }
    e.dataTransfer.effectAllowed = 'move'
    try { e.dataTransfer.setData('text/plain', JSON.stringify(_trascinato)) } catch (_) {}
  })
  var griglia = $('griglia')
  griglia.addEventListener('dragover', function (e) {
    var td = e.target.closest('td.cella')
    if (!td || !_trascinato) return
    e.preventDefault()
    griglia.querySelectorAll('.sopra').forEach(function (x) { if (x !== td) x.classList.remove('sopra') })
    td.classList.add('sopra')
  })
  griglia.addEventListener('dragleave', function (e) {
    var td = e.target.closest('td.cella'); if (td) td.classList.remove('sopra')
  })
  griglia.addEventListener('drop', function (e) {
    var td = e.target.closest('td.cella')
    if (!td || !_trascinato) return
    e.preventDefault()
    td.classList.remove('sopra')
    var t = _trascinato; _trascinato = null
    esegui(function () { return lasciaSu(t, td) })
  })
  document.addEventListener('dragend', function () { _trascinato = null; document.querySelectorAll('.sopra').forEach(function (x) { x.classList.remove('sopra') }) })
}
function deltaLavorativi(da, a) {
  if (a === da) return 0
  if (a > da) return C.giorniLavorativiFra(ST.cal, C.aggiungiGiorni(da, 1), a)
  return -C.giorniLavorativiFra(ST.cal, a, C.aggiungiGiorni(da, -1))
}
async function lasciaSu(t, td) {
  var data = td.dataset.data
  if (t.tipo === 'commessa') {
    if (td.dataset.commessa !== t.commessa_id) { toast('Un cantiere si sposta nella sua riga. Per cambiare persona usa la vista Persone.', true); return }
    var n = deltaLavorativi(t.data, data)
    if (!n) return
    var c = ST.perId[t.commessa_id]
    var assD = ST.assPer[c.id] || [], nuoveD = C.pianoSposta(assD, n, ST.cal)
    if (!await confermaSpostamento(c, assD, nuoveD, 'Spostare <strong>' + esc(c.numero + ' ' + c.nome) + '</strong> di <strong>' + n + '</strong> giorni lavorativi? Si saltano weekend, festivi e chiusure.')) return
    await applicaPiano(c.id, nuoveD, 'Spostata di ' + n + ' giorni lavorativi', { spostamento: true })
  } else if (t.tipo === 'ass') {
    var a = ST.dati.assegnazioni.find(function (x) { return x.id === t.ass })
    if (!a || !td.dataset.persona) return
    var k = td.dataset.persona
    // v11: storia intatta, e a chi è in archivio non si dà lavoro nuovo
    if (storica(a)) { toast('Giornata di ' + nomeAss(a) + ', in archivio: resta com\'è.', true); return }
    if (k.indexOf('p:') === 0 && inArch(k.slice(2))) { toast(nomeChiave(k) + ' è in archivio: non si assegna a lavori nuovi.', true); return }
    var campi = { data: data }
    if (k.indexOf('p:') === 0) { campi.persona_id = k.slice(2); campi.segnaposto = null }
    else {
      var p = k.split(':')
      if (p[1] !== a.commessa_id) { toast('Un segnaposto («Persona N, da decidere») vale solo per la sua commessa.', true); return }
      campi.persona_id = null; campi.segnaposto = +p[2]
    }
    if (campi.data === a.data && (campi.persona_id || null) === (a.persona_id || null) && (campi.segnaposto || null) === (a.segnaposto || null)) return
    campi.posizione = prossimaPosizione(campi.persona_id, data, a.id)
    await D.aggiorna('pl_assegnazioni', a.id, campi)
    await ricarica(['assegnazioni'])
    toast('Spostata: ' + (ST.perId[a.commessa_id] || {}).numero + ' · ' + fOre(a.ore) + ' → ' + nomeChiave(k) + ', ' + C.fmtGiorno(data))
  } else if (t.tipo === 'coda') {
    var r = ST.perId[t.commessa_id]
    if (td.dataset.persona && td.dataset.persona.indexOf('p:') === 0 && inArch(td.dataset.persona.slice(2))) {
      toast(nomeChiave(td.dataset.persona) + ' è in archivio: non si assegna a lavori nuovi. Scegli fra chi lavora.', true)
      apriRiempi(r, data)
    } else if (td.dataset.persona && td.dataset.persona.indexOf('p:') === 0 && ST.esterniSet[td.dataset.persona.slice(2)]) {
      // v6: Riempi non usa gli Esterni → si sceglie fra i Dipendenti
      toast('Gli Esterni non entrano in «Riempi»: scegli i Dipendenti. Un Esterno si assegna a mano cliccando la sua cella.', true)
      apriRiempi(r, data)
    } else if (td.dataset.persona && td.dataset.persona.indexOf('p:') === 0) {
      var pid = td.dataset.persona.slice(2)
      var ore = C.oreSquadra(ST.capPer[r.id] || [])
      if (!(ore > 0)) { toast('La riparazione ' + r.numero + ' non ha ore stimate (capitoli): aprila e aggiungile.', true); return }
      if (!await conferma('Pianificare la riparazione <strong>' + esc(r.numero + ' ' + r.nome) + '</strong> (' + fOre(ore) + ') con <strong>' + esc(ST.nomi[pid]) + '</strong> da ' + gAnno(data) + '?')) return
      var piano = C.riempiAutomatico({ oreTotali: ore, dataInizio: data, persone: [{ persona_id: pid }], cal: ST.cal, commessa: r, assenze: ST.dati.assenze, viaggioIncluso: viaggioIncluso(), altreAssegnazioni: ST.dati.assegnazioni })
      if (!piano.assegnazioni.length || piano.oreNonCoperte > 0) { mostraErrore('Non sono riuscito a pianificare tutte le ' + fOre(ore) + ' della riparazione ' + r.numero + ' (assenze o chiusure?). Niente è stato cambiato.'); return }
      await applicaPiano(r.id, piano.assegnazioni, 'Riparazione pianificata', { ripianificato: true })
    } else apriRiempi(r, data)
  }
}
function prossimaPosizione(personaId, data, esclusoId) {
  if (!personaId) return 1
  var p = ST.dati.assegnazioni.filter(function (a) { return a.persona_id === personaId && a.data === data && a.id !== esclusoId })
  return p.reduce(function (m, a) { return Math.max(m, a.posizione || 1) }, 0) + 1
}

// Sostituisce le assegnazioni di una commessa con il piano nuovo:
// PRIMA si inseriscono le nuove, POI si tolgono le vecchie (se l'inserimento
// fallisce, non si è perso niente).
function rigaAss(a) {
  return { data: a.data, persona_id: a.persona_id || null, segnaposto: a.persona_id ? null : (a.segnaposto || null), commessa_id: a.commessa_id, ore: a.ore, posizione: a.posizione || 1, nota: a.nota || null }
}
// opz.spostamento: è uno spostamento (le ore restano): se qualche giorno passa
//   fra estate e inverno si segna periodo_cambiato e compare l'avviso «Ricalcola».
// opz.ripianificato: Riempi o Ricalcola hanno rifatto le ore: si toglie il segno.
async function applicaPiano(commessaId, nuove, messaggio, opz) {
  opz = opz || {}
  // v11: qui passano tutti i piani automatici. Le giornate di chi è in archivio non si toccano e non se ne creano di nuove.
  nuove = nonArchivio(nuove)
  var prima = nonArchivio(ST.assPer[commessaId])
  var vecchie = prima.map(function (a) { return a.id })
  var righe = nuove.map(function (a) { var r = rigaAss(a); r.commessa_id = commessaId; return r })
  var c = ST.perId[commessaId]
  var segno = null
  if (opz.spostamento && C.cambiaPeriodo(prima, nuove, ST.cal)) segno = true
  else if (opz.ripianificato && c && c.periodo_cambiato) segno = false
  if (righe.length) await D.inserisci('pl_assegnazioni', righe)
  try {
    if (vecchie.length) await D.eliminaId('pl_assegnazioni', vecchie)
  } catch (e) {
    await ricarica(['assegnazioni'])
    throw new Error('ATTENZIONE: le assegnazioni nuove sono salvate ma le vecchie NON sono state tolte: ora ci sono doppioni in ' +
      (ST.perId[commessaId] || {}).numero + '. Ricarica la pagina e controlla.\n' + e.message)
  }
  if (segno !== null) {
    await D.aggiorna('pl_commesse', commessaId, { periodo_cambiato: segno })
    await ricarica(['commesse', 'assegnazioni'])
  } else await ricarica(['assegnazioni'])
  if (messaggio) toast(messaggio)
  if (segno === true) toast('Attenzione: ' + c.numero + ' è passata fra estate e inverno. Le ore sono rimaste quelle di prima: vedi Avvisi → «Ricalcola con le ore del nuovo periodo».', true)
}

// ── Pannello "Assegna" ──────────────────────────────────────────────────────
function apriAssegna(p) {
  var data = p.data
  var w = apriFinestra('Assegna · ' + gAnno(data))
  var info = C.infoGiorno(ST.cal, data)
  var statoForm = { ore: null, modo: 'intera' }
  function commesseScelta() {
    return ST.dati.commesse.filter(function (c) { return !C.commessaChiusa(c) || c.id === p.commessa_id })
      .sort(function (a, b) { return a.numero.localeCompare(b.numero) })
  }
  function disegnaPannello() {
    var giaQui = ST.dati.assegnazioni.filter(function (a) {
      if (a.data !== data) return false
      if (p.chiave) return C.chiavePersona(a) === p.chiave
      return a.commessa_id === p.commessa_id
    })
    var h = ''
    var sceltoEsterno = p.chiave && p.chiave.indexOf('p:') === 0 && ST.esterniSet[p.chiave.slice(2)]
    var sceltoArchivio = p.chiave && p.chiave.indexOf('p:') === 0 && inArch(p.chiave.slice(2))
    if (!sceltoArchivio && !info.lavorativo && !(info.tipo === 'chiusura' && sceltoEsterno)) h += '<div class="esito attenzione">⚠️ Giorno non lavorativo: ' + esc(info.etichetta) + '. Puoi assegnare lo stesso: comparirà un avviso.</div>'
    h += '<h3>' + (p.chiave ? 'Già assegnato a ' + esc(nomeChiave(p.chiave)) : 'Già in ' + esc((ST.perId[p.commessa_id] || {}).numero || '')) + '</h3>'
    if (!giaQui.length) h += '<p class="aiuto">Niente, per ora.</p>'
    else h += '<ul class="lista-ass">' + giaQui.map(function (a) {
      var c = ST.perId[a.commessa_id] || {}
      return '<li><span><strong>' + esc(c.numero) + '</strong> ' + esc(c.nome) + ' · ' + esc(nomeAss(a)) + ' · <strong>' + fOre(a.ore) + '</strong>' + (a.nota ? ' · ' + esc(a.nota) : '') + '</span>' +
        (storica(a) ? '<span class="scritta-archivio">🗄️ Storico, non si cambia</span></li>' :
        '<span><button type="button" class="piccolo" data-cambia="' + a.id + '">Ore</button> <button type="button" class="piccolo pericolo" data-togli="' + a.id + '">Togli</button></span></li>')
    }).join('') + '</ul>'
    // v11: riga di chi è in archivio → si legge. La scelta della persona non deve cadere su un altro senza dirlo.
    if (sceltoArchivio) {
      h += '<div class="esito attenzione" id="as-archivio">🗄️ <strong>' + esc(nomeChiave(p.chiave)) + '</strong>: ' + esc(C.testoArchivio(ST.archivioSet[p.chiave.slice(2)], C.oggiIso())) + '. Si legge, ma non si assegna a lavori nuovi.</div>' +
        '<div class="riga-bottoni"><button type="button" class="grande" id="as-chiudi">Chiudi</button></div>'
      w.corpo.innerHTML = h
      w.corpo.querySelector('#as-chiudi').addEventListener('click', w.chiudi)
      collegaRighe()
      return
    }
    var personaSel = p.chiave && p.chiave.indexOf('p:') === 0 ? p.chiave.slice(2) : ''
    h += '<h3>Nuova assegnazione</h3><div class="campi">' +
      '<div class="campo"><label for="as-persona">Persona</label><select id="as-persona">' +
      '<optgroup label="Dipendenti">' +
      ST.persone.map(function (x) { return '<option value="p:' + x.id + '"' + (x.id === personaSel ? ' selected' : '') + '>' + esc(x.nome) + '</option>' }).join('') +
      [1, 2, 3].map(function (n) { return '<option value="s:' + n + '"' + (p.chiave && p.chiave === 's:' + p.commessa_id + ':' + n ? ' selected' : '') + '>Persona ' + n + ' (da decidere)</option>' }).join('') +
      '</optgroup>' +
      (ST.esterni.length ? '<optgroup label="Esterni (altre ditte)">' + ST.esterni.map(function (x) {
        return '<option value="p:' + x.id + '"' + (x.id === personaSel ? ' selected' : '') + '>' + esc(x.nome + ' — ' + x.etichetta) + '</option>'
      }).join('') + '</optgroup>' : '') +
      '</select><span class="etichetta-esterno" id="as-esterno" hidden></span></div>' +
      '<div class="campo"><label for="as-commessa">Commessa</label><select id="as-commessa">' +
      commesseScelta().map(function (c) { return '<option value="' + c.id + '"' + (c.id === (p.commessa_id || (p.chiave && p.chiave.split(':')[1])) ? ' selected' : '') + '>' + esc(c.numero + ' ' + c.nome) + '</option>' }).join('') +
      '</select></div></div>' + bloccoArchivio() +
      '<div class="campo" style="margin-top:10px"><label>Ore</label><div class="rapidi" id="as-rapidi"></div>' +
      '<input id="as-ore" type="text" inputmode="decimal" placeholder="es. 4,5" hidden aria-label="Ore (altro)"></div>' +
      '<div class="riga-bottoni"><button type="button" class="primario grande" id="as-salva">Assegna</button><button type="button" id="as-chiudi">Chiudi</button></div>' +
      '<div id="as-esito"></div>'
    w.corpo.innerHTML = h
    var selC = w.corpo.querySelector('#as-commessa'), selP = w.corpo.querySelector('#as-persona')
    function aggiornaRapidi() {
      var c = ST.perId[selC.value]
      var intera = info.lavorativo ? C.oreCantiere(ST.cal, data, c, viaggioIncluso()) : C.oreGiornataCommessa(ST.cal, data, c)
      var meta = mezzOra(intera / 2)
      var r = w.corpo.querySelector('#as-rapidi')
      r.innerHTML = '<button type="button" data-modo="intera">Giornata intera · ' + fOre(intera) + '</button>' +
        '<button type="button" data-modo="meta">Metà · ' + fOre(meta) + '</button><button type="button" data-modo="altro">Altro…</button>'
      r.querySelectorAll('button').forEach(function (b) {
        b.classList.toggle('attivo', b.dataset.modo === statoForm.modo)
        b.addEventListener('click', function () {
          statoForm.modo = b.dataset.modo
          aggiornaRapidi()
          if (statoForm.modo === 'altro') w.corpo.querySelector('#as-ore').focus()
        })
      })
      statoForm.intera = intera; statoForm.meta = meta
      w.corpo.querySelector('#as-ore').hidden = statoForm.modo !== 'altro'
    }
    selC.addEventListener('change', aggiornaRapidi)
    aggiornaRapidi()
    // v6: Esterno scelto → etichetta con la ditta, ben visibile
    function aggiornaEsterno() {
      var el = w.corpo.querySelector('#as-esterno')
      var est = selP.value.indexOf('p:') === 0 && ST.esterni.find(function (x) { return x.id === selP.value.slice(2) })
      el.hidden = !est
      el.textContent = est ? est.etichetta : ''
    }
    selP.addEventListener('change', aggiornaEsterno)
    aggiornaEsterno()
    w.corpo.querySelector('#as-chiudi').addEventListener('click', w.chiudi)
    w.corpo.querySelector('#as-salva').addEventListener('click', function () {
      esegui(async function () {
        var ore = statoForm.modo === 'intera' ? statoForm.intera : statoForm.modo === 'meta' ? statoForm.meta : numeroCampo(w.corpo.querySelector('#as-ore'))
        if (!(ore > 0)) { esitoTasto(w.corpo.querySelector('#as-esito'), '<div class="esito ko">Scrivi le ore (più di 0).</div>'); return }
        ore = mezzOra(ore)
        if (!(ore > 0)) ore = 0.5
        if (ore > 24) { esitoTasto(w.corpo.querySelector('#as-esito'), '<div class="esito ko">Al massimo 24 h in un giorno.</div>'); return }
        var k = selP.value
        var riga = { data: data, commessa_id: selC.value, ore: ore, persona_id: null, segnaposto: null }
        if (k.indexOf('p:') === 0) riga.persona_id = k.slice(2); else riga.segnaposto = +k.slice(2)
        riga.posizione = prossimaPosizione(riga.persona_id, data)
        await D.inserisci('pl_assegnazioni', riga)
        await ricarica(['assegnazioni'])
        toast('Assegnato: ' + ST.perId[riga.commessa_id].numero + ' · ' + fOre(ore))
        disegnaPannello()
      })
    })
    collegaRighe()
  }
  function collegaRighe() {
    w.corpo.querySelectorAll('[data-togli]').forEach(function (b) {
      b.addEventListener('click', function () {
        esegui(async function () {
          var a = ST.dati.assegnazioni.find(function (x) { return x.id === b.dataset.togli })
          if (!await conferma('Togliere ' + esc(nomeAss(a)) + ' · ' + fOre(a.ore) + ' da ' + esc(ST.perId[a.commessa_id].numero) + ', ' + gAnno(a.data) + '?', { si: 'Togli', pericolo: true, codice: true })) return
          await D.eliminaId('pl_assegnazioni', a.id)
          await ricarica(['assegnazioni'])
          disegnaPannello()
        })
      })
    })
    w.corpo.querySelectorAll('[data-cambia]').forEach(function (b) {
      b.addEventListener('click', function () {
        var a = ST.dati.assegnazioni.find(function (x) { return x.id === b.dataset.cambia })
        var li = b.closest('li')
        li.innerHTML = '<span>' + esc(nomeAss(a)) + ' · ' + esc(ST.perId[a.commessa_id].numero) + '</span><span><input type="text" inputmode="decimal" value="' + f(a.ore, 2) + '" placeholder="es. 8" style="width:90px" aria-label="Ore"> h <button type="button" class="piccolo primario">Salva</button></span>'
        li.querySelector('button').addEventListener('click', function () {
          esegui(async function () {
            var ore = mezzOra(numeroCampo(li.querySelector('input')))
            if (!(ore > 0) || ore > 24) { toast('Ore non valide (fra 0.5 e 24)', true); return }
            await D.aggiorna('pl_assegnazioni', a.id, { ore: ore })
            await ricarica(['assegnazioni'])
            disegnaPannello()
          })
        })
      })
    })
  }
  disegnaPannello()
}

// ── Scheda commessa ─────────────────────────────────────────────────────────
function apriCommessa(id) {
  var c = ST.perId[id]
  if (!c) { mostraErrore('Commessa non trovata nel piano. Ricarica la pagina.'); return null }
  var w = apriFinestra(c.numero + ' · ' + c.nome, { centro: true, proteggi: true })
  w.commessaId = c.id
  disegnaScheda(w, c)
  return w
}

// ── «Pianifica commessa»: si sceglie fra le commesse di Anagrafiche ──────────
// v12 (Umberto 9.11): si vedono subito le commesse di LAVORO (✅ Lavoro da iniziare, 🔨 Lavoro in
// corso) e quelle senza stato; le OFFERTE (📝 da fare, 📤 inviata) solo scrivendo nel campo Cerca.
// Si crea SOLO la riga del piano (cantiere_id, tipo, stato del piano, colore): nome, numero e
// indirizzo restano in Anagrafiche. opz.cerca: testo già scritto nel campo (da «Da pianificare»).
async function apriPianifica(opz) {
  opz = opz || {}
  if (!(ST.dati.versioneDb >= 2)) {
    mostraErrore('«Pianifica commessa» non è ancora disponibile: nel database manca l’SQL PL_02 (commesse da Anagrafiche). Niente è stato creato. Il resto del Calendario funziona.')
    return
  }
  await ricarica(['cantieri', 'commesse'])          // l'elenco più recente di Anagrafiche
  var w = apriFinestra('📋 Pianifica commessa', { centro: true })
  var tipo = 'Cantiere'
  function disegnaElenco() {
    var pc = C.commessePianificabili(ST.dati.cantieri, ST.dati.commesse)
    var testo = (w.corpo.querySelector('#pc-cerca') || {}).value || ''
    var cerca = !!C.pulito(testo)
    var lista = pc.lista.filter(function (k) { return C.cercaCantiere(k, testo) })
    var offerte = cerca ? pc.offerte.concat(pc.rimandate).filter(function (k) { return C.cercaCantiere(k, testo) }) : []
    var el = w.corpo.querySelector('#pc-lista')
    var senza = pc.listaSenzaStato.filter(function (k) { return C.cercaCantiere(k, testo) })
    function voce(k, senzaStato) {
      var ind = C.indirizzoCantiere(k)
      return '<button type="button" class="voce-commessa' + (senzaStato ? ' senza-stato' : '') + '" data-scegli="' + k.id + '">' +
        '<span class="vc-riga"><span class="num">' + esc(k.numero_commessa || 'senza numero') + '</span> <strong>' + esc(k.nome) + '</strong></span>' +
        '<span class="vc-sotto">' + badgeStato(k.stato_commessa) +
        (ind ? ' ' + esc(ind) : ' <em>indirizzo mancante</em>') + '</span></button>'
    }
    if (!pc.lista.length && !pc.listaSenzaStato.length && !offerte.length) el.innerHTML = '<div class="esito attenzione">Nessun lavoro da pianificare: in Anagrafiche non ci sono commesse «✅ Lavoro da iniziare» o «🔨 Lavoro in corso» che non siano già nel Calendario.' +
      (pc.offerte.length && !cerca ? ' Le offerte (📝 / 📤) si trovano scrivendo nel campo Cerca.' : '') + '</div>'
    else if (!lista.length && !senza.length && !offerte.length) el.innerHTML = '<div class="esito attenzione">Nessuna commessa con «' + esc(testo) + '».</div>'
    else el.innerHTML = lista.map(function (k) { return voce(k, false) }).join('') +
      (offerte.length ? '<h4 class="gruppo-offerte">📝 📤 Offerte trovate (' + offerte.length + ')</h4>' + offerte.map(function (k) { return voce(k, false) }).join('') : '') +
      (senza.length ? '<h4 class="gruppo-senza-stato">⚠️ ' + esc(C.TESTO_SENZA_STATO) + ' (' + senza.length + ')</h4>' +
        '<p class="aiuto">Queste commesse non hanno ancora lo stato. Si può pianificarle lo stesso; lo stato si mette in Anagrafiche e poi questo gruppo sparisce da solo.</p>' +
        senza.map(function (k) { return voce(k, true) }).join('') : '')
    w.corpo.querySelector('#pc-nota').textContent = 'Elenco da Anagrafiche: ' + pc.lista.length + ' lavori' + (pc.listaSenzaStato.length ? ' + ' + pc.listaSenzaStato.length + ' senza stato' : '') +
      ' · ' + pc.offerte.length + ' offerte (si vedono cercando)' +
      ' · ' + pc.giaPianificate + ' già nel Calendario' + (pc.altriStati ? ' · ' + pc.altriStati + ' perse o finite (non compaiono)' : '') + '.'
    el.querySelectorAll('[data-scegli]').forEach(function (b) {
      b.addEventListener('click', function () { esegui(function () { return creaPiano(b.dataset.scegli) }) })
    })
  }
  async function creaPiano(cantiereId) {
    var k = ST.dati.cantieri.find(function (x) { return x.id === cantiereId })
    if (!k) return
    if (!await conferma('Pianificare <strong>' + esc((k.numero_commessa || '') + ' ' + k.nome) + '</strong> come <strong>' + esc(tipo) + '</strong>?<br>Il piano parte in «Bozza». Nome, numero e indirizzo restano quelli di Anagrafiche.', { si: 'Pianifica' })) return
    var colore = PALETTE[ST.dati.commesse.length % PALETTE.length]
    var nuova = (await D.inserisci('pl_commesse', { cantiere_id: k.id, tipo: tipo, stato: 'Bozza', colore: colore }))[0]
    w.chiudi()
    await ricarica(['commesse'])
    toast((k.numero_commessa || k.nome) + ': piano creato in Bozza')
    apriCommessa(nuova.id)
  }
  w.corpo.innerHTML = '<p class="aiuto">Le commesse si creano e si cambiano in Anagrafiche. Qui scegli quale pianificare.</p>' +
    '<div class="campi">' + campo('Cerca (numero, nome, località)', '<input id="pc-cerca" type="search" autocomplete="off" placeholder="es. 26-012 o Bellinzona">') +
    '<div class="campo"><label>Tipo di piano</label><div class="rapidi" id="pc-tipo">' +
    '<button type="button" data-tipo="Cantiere" class="attivo">🏗️ Cantiere</button><button type="button" data-tipo="Riparazione">🔧 Riparazione</button></div></div></div>' +
    '<div id="pc-lista" class="lista-commesse"></div><p class="aiuto" id="pc-nota"></p>' +
    '<div class="riga-bottoni"><button type="button" id="pc-chiudi">Chiudi</button></div>'
  w.corpo.querySelector('#pc-cerca').addEventListener('input', disegnaElenco)
  w.corpo.querySelector('#pc-chiudi').addEventListener('click', w.chiudi)
  w.corpo.querySelectorAll('[data-tipo]').forEach(function (b) {
    b.addEventListener('click', function () {
      tipo = b.dataset.tipo
      w.corpo.querySelectorAll('[data-tipo]').forEach(function (x) { x.classList.toggle('attivo', x === b) })
    })
  })
  if (opz.cerca) w.corpo.querySelector('#pc-cerca').value = opz.cerca
  disegnaElenco()
  w.corpo.querySelector('#pc-cerca').focus()
}
function riapriScheda(w) {
  var c = ST.perId[w.commessaId]
  if (!c) { w.chiudi(); return }
  w.el.querySelector('.testata-finestra h2').textContent = c.numero + ' · ' + c.nome
  disegnaScheda(w, c)
}
function opzioniSel(lista, val) { return lista.map(function (x) { return '<option' + (x === val ? ' selected' : '') + '>' + esc(x) + '</option>' }).join('') }
function disegnaScheda(w, c) {
  var rid = Number(c.riduzione_ore || 0)
  var ridStd = [0, 0.5, 1].indexOf(rid) >= 0
  var statiPiano = STATI_PIANO.indexOf(c.stato) >= 0 ? STATI_PIANO : STATI_PIANO.concat([c.stato])   // «In corso» vecchio: resta visibile
  var h = sezioneAnagrafica(c) +
    '<div class="sezione"><h3>🗓️ Piano</h3><div class="campi">' +
    campo('Tipo di piano', '<select id="sc-tipo">' + opzioniSel(['Cantiere', 'Riparazione'], c.tipo) + '</select>') +
    campoOreStimate(c) +
    campo('Stato del piano', '<select id="sc-stato">' + opzioniSel(statiPiano, c.stato) + '</select>') +
    campo('Data inizio prevista', '<input id="sc-inizio" type="date" value="' + esc(c.data_inizio || '') + '">') +
    campo('Persone previste', '<input id="sc-persone" type="text" inputmode="numeric" placeholder="es. 2" value="' + esc(c.persone_previste || '') + '">', 'persone') +
    campo('Colore nel piano', '<input id="sc-colore" type="color" value="' + esc(c.colore || '#2d6a4f') + '">') +
    '</div><p class="aiuto">Stato del piano: Bozza = in preparazione · Confermato = si salva la copia «previsto» · Finito = lavori finiti. Lo stato della commessa (📝 Offerta da fare, 🔨 Lavoro in corso…) si cambia qui sopra con «✏️ Cambia stato» (o in Anagrafiche).</p></div>'

  h += '<div class="sezione"><h3>🚗 Viaggio (andata)</h3><div class="campi">' +
    campo('Minuti di viaggio, andata', '<input id="sc-viaggio" type="text" inputmode="numeric" placeholder="es. 25" value="' + esc(c.viaggio_min_andata === null || c.viaggio_min_andata === undefined ? '' : c.viaggio_min_andata) + '">', 'min') +
    campo('Chilometri', '<input id="sc-km" type="text" inputmode="decimal" placeholder="es. 18" value="' + esc(c.viaggio_km === null || c.viaggio_km === undefined ? '' : f(c.viaggio_km)) + '">', 'km') +
    campo('Fonte', '<input id="sc-fonte" value="' + esc(c.viaggio_fonte || '—') + '" readonly>') +
    '</div><div class="riga-bottoni"><button type="button" id="sc-calcola">🧭 Calcola viaggio</button>' +
    '<a id="sc-mappa" href="' + esc(V.linkMappa(c.indirizzo)) + '" target="_blank" rel="noopener">🗺️ Controlla su mappa (traffico vero) ↗</a></div>' +
    '<p class="aiuto">Arrivo: ' + (c.indirizzo ? esc(c.indirizzo) : '<strong>indirizzo mancante</strong> (si mette in Anagrafiche)') + '. Partenza: ' + esc(V.PARTENZA) + '. Calcolo gratis con OpenStreetMap; minuti × ' + f(ST.dati.imp.fattore_ora_punta, 2) + ' per l\'ora di punta. Se cambi i minuti a mano, vince il tuo valore.</p>' +
    '<div id="sc-viaggio-esito"></div></div>'

  h += '<div class="sezione"><h3>🕘 Giornata</h3><div class="campi">' +
    campo('Riduzione lun-gio', '<select id="sc-rid"><option value="0"' + (rid === 0 ? ' selected' : '') + '>Nessuna</option><option value="0.5"' + (rid === 0.5 ? ' selected' : '') + '>−0.5 h</option><option value="1"' + (rid === 1 ? ' selected' : '') + '>−1 h</option><option value="altro"' + (!ridStd ? ' selected' : '') + '>Altro…</option></select>') +
    campo('Riduzione (altro)', '<input id="sc-rid-altro" type="text" inputmode="decimal" placeholder="es. 0,5" value="' + (ridStd ? '' : f(rid, 2)) + '"' + (ridStd ? ' disabled' : '') + '>', 'h') +
    campo('Venerdì', '<select id="sc-venerdi">' + opzioniSel(["Un'ora in meno", 'Uguale agli altri giorni'], c.venerdi_regola || "Un'ora in meno") + '</select>') +
    '</div><p class="aiuto" id="sc-giornata-anteprima"></p></div>'

  h += '<div class="riga-bottoni"><button type="button" class="primario grande" id="sc-salva">💾 Salva il piano</button><button type="button" id="sc-chiudi">Chiudi</button>' +
    (C.eliminazioneCommessa(c, [], [], []).permessa ? '<button type="button" class="pericolo" id="sc-elimina">🗑️ ' + (c.collegata ? 'Togli dal Calendario' : 'Elimina commessa') + '</button>' : '') +
    '</div><div id="sc-esito"></div>'

  h += sezioneCapitoli(c) + sezioneRiepilogo(c) + sezionePianificazione(c) + sezioneMargini(c)
  w.corpo.innerHTML = h
  w.sporca = false          // v10: appena disegnata = niente da perdere
  collegaScheda(w, c)
}
// Numero, nome, indirizzo e stato: da Anagrafiche, SOLO lettura.
function sezioneAnagrafica(c) {
  var h = '<div class="sezione"><h3>📇 Commessa (da Anagrafiche)</h3>'
  if (c.interna) {
    return h + '<div class="riquadro"><dl><dt>Numero</dt><dd>' + esc(c.numero) + '</dd><dt>Nome</dt><dd>' + esc(c.nome) + '</dd></dl></div>' +
      '<p class="aiuto">Commessa interna del Calendario (ore libere, Magazzino).</p></div>'
  }
  if (c.collegata) {
    return h + '<div class="riquadro"><dl><dt>Numero</dt><dd>' + esc(c.numero) + '</dd><dt>Nome</dt><dd>' + esc(c.nome) + '</dd>' +
      '<dt>Indirizzo</dt><dd>' + (c.indirizzo ? esc(c.indirizzo) : '<strong>mancante</strong>') + '</dd>' +
      '</dl></div>' +
      (c.cantiere_tipo === 'interno' && !c.stato_commessa ? '<p>Stato: interna</p>' : cantiereDi(c.cantiere_id) ? bloccoStatoCommessa(cantiereDi(c.cantiere_id)) : '') +
      '<p class="aiuto">Numero, nome e indirizzo si cambiano in Anagrafiche: il Calendario li legge soltanto. Lo stato si cambia con «✏️ Cambia stato» (lo scrive Anagrafiche, con lo storico).</p></div>'
  }
  // riga vecchia (versione 2) o commessa non più trovata: si collega
  var pc = C.commessePianificabili(ST.dati.cantieri, ST.dati.commesse, { tutti: true })
  h += '<div class="esito attenzione">' + (c.cantiereMancante ? '⚠️ La commessa collegata non si trova più in Anagrafiche.' : '⚠️ Questo piano non è collegato a una commessa di Anagrafiche.') +
    ' Dati vecchi: <strong>' + esc(c.numero + ' ' + c.nome) + '</strong>' + (c.indirizzo ? ' · ' + esc(c.indirizzo) : '') + '.</div>' +
    '<div class="campi" style="margin-top:10px">' + campo('Collega alla commessa di Anagrafiche', '<select id="sc-collega"><option value="">— scegli —</option>' +
      pc.lista.map(function (k) { return '<option value="' + k.id + '">' + esc((k.numero_commessa || 'senza numero') + ' · ' + k.nome + ' (' + C.testoStato(k.stato_commessa) + ')') + '</option>' }).join('') + '</select>') + '</div>' +
    '<div class="riga-bottoni"><button type="button" class="primario" id="sc-collega-ok">🔗 Collega</button></div>' +
    '<p class="aiuto">Dopo il collegamento nome, numero e indirizzo si leggono da Anagrafiche. Il piano (capitoli, giorni, persone) resta uguale.</p></div>'
  return h
}
// Riparazione: «Ore stimate» = un capitolo unico «Riparazione», creato/aggiornato al salvataggio
function campoOreStimate(c) {
  var caps = c.id ? (ST.capPer[c.id] || []) : []
  var stato = C.capitoloRiparazione(caps, NaN)
  var valore = caps.length === 1 && caps[0].nome === 'Riparazione' ? f(caps[0].ore, 2) : caps.length ? f(C.sommaOre(caps), 2) : ''
  return '<div class="campo" id="sc-ore-stimate-campo"' + (c.tipo === 'Riparazione' ? '' : ' hidden') + '><label for="sc-ore-stimate">Ore stimate <span class="unita">(h)</span></label>' +
    '<input id="sc-ore-stimate" inputmode="decimal" value="' + esc(valore) + '"' + (stato.azione === 'bloccata' ? ' disabled title="' + esc(stato.motivo) + '"' : '') + ' placeholder="es. 4,5">' +
    (stato.azione === 'bloccata' ? '<span class="aiuto">' + esc(stato.motivo) + '</span>' : '<span class="aiuto">Diventa il capitolo «Riparazione».</span>') + '</div>'
}
function campo(etichetta, controllo, unita) {
  var m = /id="([^"]+)"/.exec(controllo)
  return '<div class="campo"><label' + (m ? ' for="' + m[1] + '"' : '') + '>' + esc(etichetta) + (unita ? ' <span class="unita">(' + esc(unita) + ')</span>' : '') + '</label>' + controllo + '</div>'
}
// alSalva: frase rossa sotto «Riduzione (altro)» se non si legge (mentre si scrive, per l'anteprima, no)
function leggiRiduzione(w, alSalva) {
  var v = w.corpo.querySelector('#sc-rid').value          // menu: valori fissi 0 / 0.5 / 1
  var campo = w.corpo.querySelector('#sc-rid-altro')
  if (v === 'altro') return alSalva ? numeroCampo(campo) : C.leggiCampoNumero(campo.value).valore
  fraseCampo(campo, '')
  return Number(v)
}
function anteprimaGiornata(w) {
  var finta = { riduzione_ore: leggiRiduzione(w) || 0, venerdi_regola: w.corpo.querySelector('#sc-venerdi').value }
  // un lunedì e un venerdì d'estate e d'inverno qualsiasi, solo per mostrare le ore
  var p = C.periodoInverno(ST.cal, C.anno(C.oggiIso()))
  var inv = p.data_inizio, invVen = C.aggiungiGiorni(inv, 4)
  var est = C.anno(C.oggiIso()) + '-06-01'; while (C.giornoSettimana(est) !== 1) est = C.aggiungiGiorni(est, 1)
  var estVen = C.aggiungiGiorni(est, 4)
  w.corpo.querySelector('#sc-giornata-anteprima').textContent = 'Ore della giornata con queste regole — estate: lun-gio ' + fOre(C.oreGiornataCommessa(ST.cal, est, finta)) +
    ', ven ' + fOre(C.oreGiornataCommessa(ST.cal, estVen, finta)) + ' · inverno: lun-gio ' + fOre(C.oreGiornataCommessa(ST.cal, inv, finta)) +
    ', ven ' + fOre(C.oreGiornataCommessa(ST.cal, invVen, finta)) +
    (viaggioIncluso() ? '. Il viaggio è già compreso nelle ore del preventivo: non si toglie.' : '. Viaggio NON compreso: in cantiere si tolgono andata e ritorno.')
}
function collegaScheda(w, c) {
  var q = function (s) { return w.corpo.querySelector(s) }
  var fonte = c.viaggio_fonte || null
  q('#sc-chiudi').addEventListener('click', function () { richiediChiusura(w) })
  q('#sc-tipo').addEventListener('change', function () { q('#sc-ore-stimate-campo').hidden = q('#sc-tipo').value !== 'Riparazione' })
  if (q('#sc-elimina')) q('#sc-elimina').addEventListener('click', function () {
    esegui(async function () {
      var el = C.eliminazioneCommessa(c, ST.dati.capitoli, ST.dati.assegnazioni, ST.dati.previste)
      if (!el.permessa) { mostraErrore(el.testo); return }
      if (!await conferma(esc(el.testo), { si: c.collegata ? 'Togli dal Calendario' : 'Elimina', pericolo: true, codice: true, titolo: c.collegata ? 'Togli dal Calendario' : 'Elimina commessa' })) return
      await D.eliminaId('pl_commesse', c.id)
      w.chiudi()
      await ricarica(['commesse', 'capitoli', 'assegnazioni', 'previste'])
      toast(c.collegata ? c.numero + ': piano tolto dal Calendario (la commessa resta in Anagrafiche)' : c.numero + ' eliminata')
    })
  })
  q('#sc-rid').addEventListener('change', function () { q('#sc-rid-altro').disabled = q('#sc-rid').value !== 'altro'; anteprimaGiornata(w) })
  q('#sc-rid-altro').addEventListener('input', function () { anteprimaGiornata(w) })
  q('#sc-venerdi').addEventListener('change', function () { anteprimaGiornata(w) })
  anteprimaGiornata(w)
  q('#sc-viaggio').addEventListener('input', function () { fonte = 'A mano'; q('#sc-fonte').value = 'A mano (al salvataggio)' })
  if (q('#sc-collega-ok')) q('#sc-collega-ok').addEventListener('click', function () {
    esegui(async function () {
      var kid = q('#sc-collega').value
      if (!kid) { toast('Scegli la commessa di Anagrafiche', true); return }
      var k = ST.dati.cantieri.find(function (x) { return x.id === kid })
      if (!await conferma('Collegare il piano <strong>' + esc(c.numero + ' ' + c.nome) + '</strong> alla commessa <strong>' + esc((k.numero_commessa || '') + ' ' + k.nome) + '</strong> di Anagrafiche?<br>Da ora nome, numero e indirizzo si leggono da Anagrafiche. Il piano resta uguale.', { si: 'Collega' })) return
      await D.aggiorna('pl_commesse', c.id, { cantiere_id: kid })
      await ricarica(['cantieri', 'commesse'])
      riapriScheda(w)
      toast('Collegata a ' + (k.numero_commessa || k.nome))
    })
  })
  q('#sc-calcola').addEventListener('click', function () {
    esegui(async function () {
      var ind = (c.indirizzo || '').trim()
      var es = q('#sc-viaggio-esito')
      if (!ind) { es.innerHTML = '<div class="esito ko">Manca l\'indirizzo della commessa: va messo in Anagrafiche.</div>'; return }
      q('#sc-calcola').disabled = true
      es.innerHTML = '<div class="esito attenzione">Calcolo in corso… (OpenStreetMap, qualche secondo)</div>'
      var r = await V.calcolaViaggio(ind, { fattore: ST.dati.imp.fattore_ora_punta })
      q('#sc-calcola').disabled = false
      if (!r.ok) { es.innerHTML = '<div class="esito ko">' + esc(r.messaggio) + '</div>'; return }   // niente 0 scritto
      q('#sc-viaggio').value = r.minuti
      q('#sc-km').value = f(r.km)
      q('#sc-fonte').value = 'Calcolato'
      fonte = 'Calcolato'
      var msg = r.minuti + ' min andata (' + r.minutiSenzaTraffico + ' min senza traffico × ' + f(ST.dati.imp.fattore_ora_punta, 2) + ', ai 5 minuti) · ' + f(r.km) + ' km'
      await D.aggiorna('pl_commesse', c.id, V.modificaDaRisultato(r))
      await ricarica(['commesse'])
      es.innerHTML = '<div class="esito ok">Salvato: ' + esc(msg) + '</div>'
    })
  })
  q('#sc-salva').addEventListener('click', function () {
    esegui(async function () {
      var es = q('#sc-esito')
      // 22.12: ogni campo numero letto con numeroCampo; quello che non si legge = frase rossa sotto il campo,
      // messaggio qui sotto il tasto e NIENTE salvato (prima «abc» in persone o km diventava vuoto in silenzio)
      var nonLetti = []
      // minuti interi (come «Calcola viaggio»): «12,5» = frase rossa «qui solo numeri interi», non 13 (riserva R6)
      var viaggio = numeroCampo(q('#sc-viaggio'), { vuoto: null, intero: true })
      if (viaggio !== null && !(viaggio >= 0)) { nonLetti.push('Minuti di viaggio'); if (viaggio < 0) fraseCampo(q('#sc-viaggio'), 'I minuti non possono essere meno di 0.') }
      var rid = leggiRiduzione(w, true)
      if (!(rid >= 0)) { nonLetti.push('Riduzione'); if (rid < 0) fraseCampo(q('#sc-rid-altro'), 'La riduzione non può essere meno di 0.') }
      var pers = numeroCampo(q('#sc-persone'), { vuoto: null, intero: true })
      if (pers !== null && !(pers >= 0)) { nonLetti.push('Persone previste'); if (pers < 0) fraseCampo(q('#sc-persone'), 'Le persone non possono essere meno di 0.') }
      var km = numeroCampo(q('#sc-km'), { vuoto: null })
      if (km !== null && !(km >= 0)) { nonLetti.push('Chilometri'); if (km < 0) fraseCampo(q('#sc-km'), 'I chilometri non possono essere meno di 0.') }
      if (nonLetti.length) { esitoTasto(es, '<div class="esito ko">⚠️ Non salvato: ' + esc(nonLetti.join(', ')) + ' non ' + (nonLetti.length === 1 ? 'leggibile' : 'leggibili') + ' (vedi la scritta rossa sotto il campo).</div>'); return }
      // SOLO dati del piano: numero, nome, indirizzo e stato della commessa stanno in Anagrafiche
      var campi = {
        tipo: q('#sc-tipo').value, stato: q('#sc-stato').value, data_inizio: q('#sc-inizio').value || null,
        persone_previste: pers || null, colore: q('#sc-colore').value,      // 0 persone = non indicato (come prima)
        viaggio_min_andata: viaggio, viaggio_km: km,
        viaggio_fonte: viaggio === null ? null : (fonte || 'A mano'),
        riduzione_ore: rid, venerdi_regola: q('#sc-venerdi').value
      }
      // Riparazione: ore stimate → capitolo unico «Riparazione»
      var oreStimate = NaN
      var inOre = q('#sc-ore-stimate')
      if (campi.tipo === 'Riparazione' && inOre && !inOre.disabled && inOre.value.trim() !== '') {
        oreStimate = numeroCampo(inOre, { ore: true })
        if (!(oreStimate > 0)) { esitoTasto(es, '<div class="esito ko">Ore stimate non leggibili: «' + esc(inOre.value) + '».</div>'); return }
      }
      var diventaConfermato = campi.stato === 'Confermato' && c.stato !== 'Confermato'
      // «Finito» dal menu: si salva il resto, poi si passa da «Finito il…» con la data di oggi,
      // così le assegnazioni dopo oggi si liberano (dopo conferma) e l'avviso 10 funziona.
      var diventaFinito = campi.stato === 'Finito' && c.stato !== 'Finito'
      if (diventaFinito) campi.stato = c.stato || 'Bozza'
      var salvata = await D.aggiorna('pl_commesse', c.id, campi)
      await ricarica(['commesse'])
      if (campi.tipo === 'Riparazione') {
        var cr = C.capitoloRiparazione(ST.capPer[salvata.id] || [], oreStimate)
        if (cr.azione === 'inserisci') await D.inserisci('pl_capitoli', { commessa_id: salvata.id, ordine: 1, nome: 'Riparazione', ore: cr.ore, ubicazione: 'All\'aperto' })
        else if (cr.azione === 'aggiorna') await D.aggiorna('pl_capitoli', cr.id, { ore: cr.ore })
        if (cr.azione === 'inserisci' || cr.azione === 'aggiorna') await ricarica(['capitoli'])
      }
      if (diventaConfermato) await salvaPreviste(salvata.id)
      toast('Piano di ' + c.numero + ' salvato')
      if (diventaFinito) {
        var dataFine = (q('#pi-finito') && q('#pi-finito').value) || C.oggiIso()
        await segnaFinito(ST.perId[salvata.id], dataFine)
      }
      riapriScheda(w)
    })
  })
  collegaCapitoli(w, c)
  collegaPianificazione(w, c)
  collegaMargini(w, c)
}

// Copia del piano al passaggio a "Confermato"
async function salvaPreviste(commessaId) {
  var vecchie = ST.dati.previste.filter(function (a) { return a.commessa_id === commessaId }).map(function (a) { return a.id })
  var copie = (ST.assPer[commessaId] || []).map(rigaAss)
  if (copie.length) await D.inserisci('pl_assegnazioni_previste', copie)
  if (vecchie.length) await D.eliminaId('pl_assegnazioni_previste', vecchie)
  await ricarica(['previste'])
  toast(copie.length ? 'Piano confermato: salvata la copia «previsto» (' + copie.length + ' assegnazioni)' : 'Confermata senza assegnazioni: la copia «previsto» è vuota')
}

// Capitoli
// v7 (PL_03): ogni capitolo è della squadra (🏗️) o degli Esterni (👷). Il totale e la quota all'aperto
// contano solo la squadra; le ore Esterni stanno a parte, con «Assegna a…».
function conPL03() { return ST.dati.versioneDb >= 3 }
function sezioneCapitoli(c) {
  var caps = (ST.capPer[c.id] || []).slice().sort(function (a, b) { return a.ordine - b.ordine })
  var squadra = C.capitoliSquadra(caps)
  var tot = C.sommaOre(squadra), totE = C.oreEsterni(caps)
  var aperto = C.sommaOre(squadra.filter(function (x) { return x.ubicazione !== 'Al coperto' }))
  var pl03 = conPL03()
  var h = '<div class="sezione"><h3>📋 Capitoli del preventivo</h3>'
  if (caps.length) {
    h += '<table class="elenco tab-capitoli"><thead><tr><th>#</th><th>Capitolo</th><th class="num">Ore</th><th>Dove</th>' + (pl03 ? '<th>Chi</th>' : '') + '<th></th></tr></thead><tbody>' +
      caps.map(function (x, i) {
        var cop = x.ubicazione === 'Al coperto'
        var est = x.esterno === true
        return '<tr' + (est ? ' class="cap-esterni"' : '') + '><td>' + (i + 1) + '</td><td><input data-cap-nome="' + x.id + '" value="' + esc(x.nome) + '" aria-label="Nome capitolo"></td>' +
          '<td class="num"><input data-cap-ore="' + x.id + '" value="' + f(x.ore, 2) + '" inputmode="decimal" placeholder="es. 12,5" style="width:90px;text-align:right" aria-label="Ore"> h</td>' +
          '<td><button type="button" class="ubicazione ' + (cop ? 'coperto' : 'aperto') + '" data-cap-ubi="' + x.id + '" aria-label="Ubicazione: ' + esc(x.ubicazione) + ', clic per cambiare">' + (cop ? '🏠 Al coperto' : '☀ All\'aperto') + '</button></td>' +
          (pl03 ? '<td><button type="button" class="chi ' + (est ? 'esterni' : 'squadra') + '" data-cap-chi="' + x.id + '" aria-label="Di chi: ' + (est ? 'Esterni' : 'Squadra') + ', clic per cambiare">' + (est ? '👷 Esterni' : '🏗️ Squadra') + '</button></td>' : '') +
          '<td><button type="button" class="piccolo pericolo" data-cap-togli="' + x.id + '">Togli</button></td></tr>'
      }).join('') + '</tbody><tfoot><tr><th></th><th>Totale squadra</th><th class="num">' + fOre(tot) + '</th><th colspan="' + (pl03 ? 3 : 2) + '">all\'aperto ' + f(tot ? aperto / tot * 100 : 0, 0) + '%</th></tr>' +
      (totE > 0 ? '<tr class="cap-esterni"><th></th><th>👷 Esterni (a parte)</th><th class="num">' + fOre(totE) + '</th><th colspan="' + (pl03 ? 3 : 2) + '">non nel piano della squadra</th></tr>' : '') +
      '</tfoot></table>'
  } else h += '<p class="aiuto">Nessun capitolo. Caricali dall\'offerta Excel qui sotto, o aggiungili uno alla volta.</p>'
  if (!c.interna) h += boxEsterni(c)
  h += '<h3>📄 Carica offerta Excel</h3>' +
    '<p class="aiuto">Scegli il file dell\'offerta (.xlsx o .xls). Si legge solo qui, su questo computer: il file non viene caricato da nessuna parte. Ore di ogni voce = quantità × minuti ÷ 60 (voci «a corpo»: minuti ÷ 60).</p>' +
    '<input type="file" id="off-file" class="file-nascosto" accept=".xlsx,.xlsm,.xls">' +
    '<label for="off-file" class="tasto-file" id="off-tasto">📂 Carica offerta Excel…</label>' +
    '<div id="off-esito">' + (OFF[c.id] ? htmlOfferta(c, OFF[c.id]) : '') + '</div>'
  h += '<h3>Aggiungi un capitolo a mano</h3><div class="campi">' + campo('Capitolo', '<input id="cap-nuovo-nome">') +
    campo('Ore', '<input id="cap-nuovo-ore" inputmode="decimal" placeholder="es. 12,5 o 12:30">', 'h') +
    campo('Dove', '<select id="cap-nuovo-ubi"><option>All\'aperto</option><option>Al coperto</option></select>') +
    (conPL03() ? campo('Di chi', '<select id="cap-nuovo-chi"><option value="squadra">🏗️ Squadra</option><option value="esterni">👷 Esterni (altra ditta)</option></select>') : '') + '</div>' +
    '<div class="riga-bottoni"><button type="button" id="cap-aggiungi">+ Aggiungi capitolo</button></div></div>'
  return h
}

// v7: ore degli Esterni della commessa con «Assegna a…» (senza PL_03 dice cosa manca, niente errori tecnici)
function boxEsterni(c) {
  var e = rie(c).esterni
  var h = '<div class="box-esterni" data-box-esterni="' + c.id + '"><h4>👷 Ore Esterni</h4>'
  if (!conPL03()) h += '<p class="aiuto">Manca l\'aggiornamento del database (PL_03): le ore degli Esterni non si possono ancora tenere a parte dalla squadra.</p>'
  else if (e.nCapitoli) {
    h += '<p class="riga-esterni"><strong>' + fOre(e.orePreventivo) + '</strong> nei capitoli 👷 Esterni · assegnate ' + fOre(e.oreAssegnate) + ' · ' +
      (e.residue > 1e-9 ? '<strong>mancano ' + fOre(e.residue) + '</strong>' : e.residue < -1e-9 ? '⚠️ ' + fOre(-e.residue) + ' oltre' : '✔ tutte assegnate') +
      (e.inizio ? ' · ' + C.fmtGiorno(e.inizio) + (e.fine !== e.inizio ? ' – ' + C.fmtGiorno(e.fine) : '') : '') + '</p>'
  } else {
    h += '<p class="aiuto">Nessun capitolo 👷 Esterni' + (e.oreAssegnate > 0 ? ' (Esterni già assegnati: ' + fOre(e.oreAssegnate) + ')' : '') +
      '. Si creano caricando l\'offerta (voci «' + esc(O.SCRITTA_ESTERNO) + '») o aggiungendo un capitolo con «Di chi: 👷 Esterni».</p>'
  }
  h += '<p class="aiuto">«Riempi» non le dà ai Dipendenti: si assegnano a un Esterno (nome e ditta) con «Assegna a…».</p>' +
    '<div class="riga-bottoni"><button type="button" class="grande" data-assegna-esterni="' + c.id + '">👷 Assegna a…</button></div></div>'
  return h
}

// ── v4–v5 · «Carica offerta Excel» ──────────────────────────────────────────
// L'offerta letta resta qui (per commessa) finché si conferma o si annulla: se la scheda si ridisegna
// (es. cambio di un capitolo) le spunte non si perdono. Il file non lascia mai il browser.
// v5: ogni voce ha il suo tipo di ore (Cantiere di base / Ufficio / Laboratorio). Solo Cantiere diventa
// capitolo; Ufficio e Laboratorio si vedono a parte con il totale. La scelta si ricorda per codice voce
// (colonna A) in questo browser: se il browser non lo permette la pagina funziona lo stesso.
var OFF = {}
var CHIAVE_TIPI = 'calendario_offerta_tipi_v1'
var ICONA_TIPO = { C: '🏗️', U: '🖥️', L: '🔧', E: '👷' }
function memoriaTipi() {
  try { var m = JSON.parse(localStorage.getItem(CHIAVE_TIPI) || '{}'); return m && typeof m === 'object' && !Array.isArray(m) ? m : {} } catch (e) { return {} }
}
function ricordaTipo(codice, tipo) {
  if (!codice) return
  try {
    var m = memoriaTipi()
    if (tipo === 'U' || tipo === 'L') m[codice] = tipo; else delete m[codice]
    localStorage.setItem(CHIAVE_TIPI, JSON.stringify(m))
  } catch (e) { /* senza memoria del browser la scelta vale solo adesso */ }
}
// v7: ore di una voce con le ore scritte a mano (voci esterne senza minuti)
function oreVoceSt(st, v) { return O.oreCon(v, st.oreMano) }
// voce «con ore» per spuntare: minuti, laboratorio, o esterna senza minuti (le ore si scrivono a mano)
function voceConOre(v, st, esterno) {
  if (v.esterno !== esterno) return false
  if (esterno) return v.ore > 0 || v.oreMancanti
  return v.ore > 0 && O.tipoMinuti(v, st.tipi) === 'C'
}
function oreTot(st, cap, esterno) {
  return cap.voci.reduce(function (s, v) { return s + (v.esterno === esterno && st.scelte[v.id] && (esterno || O.tipoMinuti(v, st.tipi) === 'C') ? oreVoceSt(st, v) : 0) }, 0)
}
function htmlTipoVoce(st, v) {
  if (v.esterno || !(v.ore > 0)) return ''
  var t = O.tipoMinuti(v, st.tipi)
  return '<div class="off-tipo" role="group" aria-label="Tipo di ore della riga ' + v.riga + '">' +
    ['C', 'U', 'L'].map(function (k) {
      return '<button type="button" class="off-tipo-btn' + (t === k ? ' attivo' : '') + '" data-off-tipo="' + k + '" data-off-voce-tipo="' + v.id + '" aria-pressed="' + (t === k) + '">' + ICONA_TIPO[k] + ' ' + O.TIPI[k] + '</button>'
    }).join('') + '</div>'
}
// v7: voce esterna con 0 minuti → avviso e campo grande per scrivere le ore (avviso, mai blocco)
function htmlOreMano(st, v) {
  if (!v.oreMancanti) return ''
  var val = st.oreMano[v.id] > 0 ? f(st.oreMano[v.id], 2) : ''
  return '<div class="off-ore-mano"><label for="om-' + v.id + '">✍️ Ore (scrivile tu)</label>' +
    '<input id="om-' + v.id + '" data-off-oremano="' + v.id + '" inputmode="decimal" value="' + esc(val) + '" placeholder="es. 6,5" aria-label="Ore della riga ' + v.riga + ', scritte a mano"> <span>h</span>' +
    '<span class="off-ore-mano-esito" data-off-oremano-esito="' + v.id + '"></span></div>'
}
function htmlVoceOfferta(st, v) {
  var conOre = v.ore > 0 || v.oreLab > 0 || v.oreMancanti
  var calc = v.oreMancanti
    ? (v.q === null ? '—' : f(v.q, 2)) + ' ' + esc(v.unita || '') + ' × ' + (v.minuti === null ? '—' : f(v.minuti, 1)) + ' min: <strong>ore mancanti</strong>'
    : v.aCorpo
      ? 'a corpo: ' + (v.minuti === null ? '—' : f(v.minuti, 1)) + ' min ÷ 60 = <strong>' + fOre(v.ore) + '</strong>'
      : (v.q === null ? '—' : f(v.q, 2)) + ' ' + esc(v.unita || '') + ' × ' + (v.minuti === null ? '—' : f(v.minuti, 1)) + ' min ÷ 60 = <strong>' + fOre(v.ore) + '</strong>'
  if (v.labChf) calc += '<br>🔧 Laboratorio: ' + (v.aCorpo ? '' : (v.q === null ? '—' : f(v.q, 2)) + ' × ') + 'CHF ' + f(v.labChf, 2) + (st.analisi.costoOraLab ? ' ÷ ' + f(st.analisi.costoOraLab, 2) + ' CHF/h' : '') + ' = <strong>' + fOre(v.oreLab) + '</strong>'
  var etich = (v.aCorpo ? ' <span class="off-etichetta">a corpo: i minuti sono il totale</span>' : '') +
    (v.eventuale ? ' <span class="off-etichetta">eventuale</span>' : '') + (v.incluso ? ' <span class="off-etichetta">inclusa</span>' : '')
  return '<div class="off-voce' + (v.avvisi.length ? ' con-avviso' : '') + '">' +
    (conOre
      ? '<label class="off-spunta-voce"><input type="checkbox" data-off-voce="' + v.id + '"' + (st.scelte[v.id] ? ' checked' : '') + '>'
      : '<div class="off-spunta-voce"><span class="off-niente" title="0 ore: niente da spuntare">0 h</span>') +
    '<span class="off-testo">riga ' + v.riga + (v.codice ? ' · ' + esc(v.codice) : '') + ' · ' + esc(v.testo.length > 140 ? v.testo.slice(0, 137) + '…' : v.testo || '(senza descrizione)') + etich + '</span>' +
    (conOre ? '</label>' : '</div>') +
    '<div class="off-calc">' + calc + '</div>' +
    htmlTipoVoce(st, v) +
    v.avvisi.map(function (a) { return '<div class="off-avviso">⚠️ ' + esc(a) + '</div>' }).join('') +
    htmlOreMano(st, v) + '</div>'
}
function htmlCapOfferta(st, cap, esterno) {
  var voci = cap.voci.filter(function (v) { return v.esterno === esterno })
  var tipiCap = { C: 0, U: 0, L: 0, E: 0 }
  voci.forEach(function (v) { var o = O.oreDiTipo(v, st.tipi); for (var k in o) tipiCap[k] += o[k] })
  var tot = esterno ? tipiCap.E : tipiCap.C
  var nAvv = voci.filter(function (v) { return v.avvisi.length }).length
  var nMancanti = voci.filter(function (v) { return v.oreMancanti }).length
  var chiave = cap.id + (esterno ? 'e' : 'i')
  var altri = esterno ? '' : (tipiCap.U > 0 ? ' · 🖥️ Ufficio ' + fOre(tipiCap.U) : '') + (tipiCap.L > 0 ? ' · 🔧 Laboratorio ' + fOre(tipiCap.L) : '')
  var k3 = esterno ? [] : Object.keys(cap.costiSenzaOre || {})
  var h = '<div class="off-cap' + (esterno ? ' esterno' : '') + '" data-off-blocco="' + chiave + '">' +
    '<label class="off-spunta"><input type="checkbox" data-off-cap="' + chiave + '"' + (tot > 0 || nMancanti ? '' : ' disabled') + '>' +
    '<span class="off-nome">' + esc(cap.titolo) + (esterno ? ' <span class="off-etichetta est">👷 ' + esc(O.SCRITTA_ESTERNO) + '</span>' : '') + '</span>' +
    '<span class="off-ore" data-off-ore="' + chiave + '"></span></label>' +
    '<div class="off-sotto">Nell\'offerta: ' + (esterno ? '👷 Esterni ' : '🏗️ Cantiere ') + fOre(tot) + altri + ' · ' + voci.length + (voci.length === 1 ? ' voce' : ' voci') +
    (nMancanti ? ' · <span class="off-avv">✍️ ' + nMancanti + (nMancanti === 1 ? ' voce' : ' voci') + ' con 0 minuti: ore mancanti, scrivile tu</span>' : '') +
    (nAvv - nMancanti > 0 ? ' · <span class="off-avv">⚠️ ' + (nAvv - nMancanti) + (nAvv - nMancanti === 1 ? ' voce' : ' voci') + ' con avvisi</span>' : '') + (tot > 0 || nMancanti ? '' : ' · niente da creare (0 h)') + '</div>' +
    (k3.length ? '<div class="off-sotto">ℹ️ Costi ' + esc(k3.join(' / ')) + ' in CHF senza ore (' + k3.map(function (k) { return cap.costiSenzaOre[k] }).reduce(function (a, b) { return a + b }, 0) + ' voci): non sono nelle ore.</div>' : '') +
    '<details data-off-dettagli="' + chiave + '"' + (nMancanti ? ' open' : '') + '><summary>Vedi le voci (' + voci.length + ')</summary>' +
    voci.map(function (v) { return htmlVoceOfferta(st, v) }).join('') + '</details></div>'
  return h
}
// Gruppi Ufficio / Laboratorio: voci spuntate di quel tipo, con il totale (non creano capitoli)
function htmlAltriTipi(st) {
  var a = st.analisi
  var righe = { U: [], L: [] }, tot = { U: 0, L: 0 }
  a.voci.forEach(function (v) {
    if (!st.scelte[v.id]) return
    var o = O.oreDiTipo(v, st.tipi, st.oreMano)
    ;['U', 'L'].forEach(function (k) { if (o[k] > 0) { tot[k] += o[k]; righe[k].push({ v: v, ore: o[k] }) } })
  })
  var testoVuoto = { U: 'Nessuna voce. Per una voce d\'ufficio apri «Vedi le voci» e premi «🖥️ Ufficio».', L: 'Nessuna voce. Per una voce di laboratorio apri «Vedi le voci» e premi «🔧 Laboratorio».' }
  return ['U', 'L'].map(function (k) {
    return '<div class="off-altro" data-off-altro="' + k + '"><h4>' + ICONA_TIPO[k] + ' ' + O.TIPI[k] + ': <span data-off-altro-tot="' + k + '">' + fOre(tot[k]) + '</span></h4>' +
      (righe[k].length
        ? '<ul>' + righe[k].map(function (x) { return '<li>riga ' + x.v.riga + (x.v.codice ? ' · ' + esc(x.v.codice) : '') + ' · ' + esc(x.v.testo.length > 70 ? x.v.testo.slice(0, 67) + '…' : x.v.testo) + ' · <strong>' + fOre(x.ore) + '</strong></li>' }).join('') + '</ul>'
        : '<p class="aiuto">' + testoVuoto[k] + '</p>') + '</div>'
  }).join('')
}
// v7: i 4 totali separati (squadra / esterni / ufficio / laboratorio)
function htmlQuattroTotali(t, titolo) {
  return '<div class="off-totali" role="list" aria-label="' + esc(titolo) + '">' +
    '<div class="off-totale squadra" role="listitem"><span>🏗️ Ore squadra</span><strong data-off-tot="C">' + fOre(t.C) + '</strong></div>' +
    '<div class="off-totale esterni" role="listitem"><span>👷 Ore esterni</span><strong data-off-tot="E">' + fOre(t.E) + '</strong></div>' +
    '<div class="off-totale" role="listitem"><span>🖥️ Ore ufficio</span><strong data-off-tot="U">' + fOre(t.U) + '</strong></div>' +
    '<div class="off-totale" role="listitem"><span>🔧 Ore laboratorio</span><strong data-off-tot="L">' + fOre(t.L) + '</strong></div></div>'
}
function htmlOfferta(c, st) {
  var a = st.analisi
  var esistenti = (ST.capPer[c.id] || []).slice().sort(function (x, y) { return x.ordine - y.ordine })
  var tt = O.totaliPerTipo(a, st.tipi, null, st.oreMano).tot
  var h = '<div class="esito ok">✔ Offerta letta: <strong>' + esc(st.nomeFile) + '</strong> · ' + a.capitoli.length + ' capitoli · ' +
    '🏗️ Cantiere ' + fOre(tt.C) + (tt.U > 0 ? ' · 🖥️ Ufficio ' + fOre(tt.U) : '') + (tt.L > 0 ? ' · 🔧 Laboratorio ' + fOre(tt.L) : '') + (a.nEsterne ? ' · 👷 esterni ' + fOre(tt.E) : '') + '</div>' +
    (a.fineOfferta && a.fineOfferta.nIgnorate ? '<p class="off-piccolo">Ignorato dopo il prezzo finale (riga ' + a.fineOfferta.riga + '): ' + a.fineOfferta.nIgnorate + (a.fineOfferta.nIgnorate === 1 ? ' riga' : ' righe') + ' (acconti, pagamenti).</p>' : '') +
    st.avvisi.map(function (x) { return '<div class="esito attenzione">⚠️ ' + esc(x) + '</div>' }).join('') +
    '<p class="aiuto">Spunta i capitoli che vuoi nel Calendario. Con «Vedi le voci» spunti o togli le singole voci e scegli il tipo di ore: 🏗️ Cantiere (va nel piano della squadra), 🖥️ Ufficio o 🔧 Laboratorio (si vedono qui sotto, non diventano capitoli). Le voci «eventuale» non sono spuntate: spuntale se il cliente le ha prese.</p>'
  var interni = a.capitoli.filter(function (cap) { return cap.nInterne })
  h += '<div class="off-gruppo">' + interni.map(function (cap) { return htmlCapOfferta(st, cap, false) }).join('') + '</div>'
  h += '<div class="off-altri" id="off-altri"></div>'
  var est = a.capitoli.filter(function (cap) { return cap.nEsterne })
  if (est.length) {
    h += '<div class="off-gruppo esterni"><h4>👷 Esterni — ' + esc(O.SCRITTA_ESTERNO) + '</h4>' +
      '<p class="aiuto">Voci fatte da una ditta esterna (es. lattoniere): minuti senza costo cantiere, oppure costo terzi senza minuti. Nell\'offerta: ' + fOre(a.oreEsterne) +
      (a.nOreMancanti ? ' + ' + a.nOreMancanti + (a.nOreMancanti === 1 ? ' voce' : ' voci') + ' con 0 minuti (ore da scrivere)' : '') + '. Sono spuntate come le altre (le «eventuale» no). ' +
      'Diventano capitoli del gruppo 👷 Esterni («' + esc(O.PREFISSO_ESTERNI) + '…»), <strong>mai del piano della squadra</strong>: «Riempi» non le dà ai Dipendenti. Si assegnano a un Esterno con «👷 Assegna a…» nella scheda.</p>' +
      (conPL03() ? '' : '<div class="esito attenzione">⚠️ Manca l\'aggiornamento del database (PL_03): le ore degli Esterni si vedono qui nel riepilogo, ma non diventano capitoli. I capitoli della squadra si creano normalmente.</div>') +
      est.map(function (cap) { return htmlCapOfferta(st, cap, true) }).join('') + '</div>'
  }
  h += '<div class="off-riepilogo" id="off-riepilogo"></div>'
  if (esistenti.length) {
    h += '<div class="esito attenzione">⚠️ Questa commessa ha già ' + esistenti.length + (esistenti.length === 1 ? ' capitolo' : ' capitoli') + ' (' + fOre(C.sommaOre(esistenti)) + '). Scegli:</div>' +
      '<div class="off-modo" role="radiogroup" aria-label="Capitoli che ci sono già">' +
      '<label class="off-scelta"><input type="radio" name="off-modo" value="aggiungi"' + (st.modo === 'aggiungi' ? ' checked' : '') + '> ➕ Aggiungi in fondo (quelli di adesso restano)</label>' +
      '<label class="off-scelta"><input type="radio" name="off-modo" value="sostituisci"' + (st.modo === 'sostituisci' ? ' checked' : '') + '> 🔁 Sostituisci: si tolgono ' + esc(esistenti.map(function (x) { return x.nome + ' (' + fOre(x.ore) + ')' }).join(', ')) + '</label></div>'
  }
  h += '<div class="riga-bottoni"><button type="button" class="primario grande" id="off-conferma">✔ Crea i capitoli</button><button type="button" class="grande" id="off-annulla">Annulla</button></div><div id="off-conferma-esito"></div>'
  return h
}
// Capitoli da creare: senza PL_03 quelli esterni non si creano (restano solo nel riepilogo)
function capitoliDaCreare(st) {
  var p = O.proponiCapitoli(st.analisi, st.scelte, st.tipi, st.oreMano)
  p.squadra = p.nuovi.filter(function (x) { return !x.esterno })
  p.esterni = p.nuovi.filter(function (x) { return x.esterno })
  p.daCreare = conPL03() ? p.nuovi : p.squadra
  return p
}
// Aggiorna ore, spunte dei capitoli, gruppi Ufficio / Laboratorio e riepilogo dopo ogni clic
function aggiornaOfferta(box, c) {
  var st = OFF[c.id]
  if (!st) return
  st.analisi.capitoli.forEach(function (cap) {
    ;[false, true].forEach(function (esterno) {
      var chiave = cap.id + (esterno ? 'e' : 'i')
      var cb = box.querySelector('[data-off-cap="' + chiave + '"]')
      if (!cb) return
      var conOre = cap.voci.filter(function (v) { return voceConOre(v, st, esterno) })
      var scelte = conOre.filter(function (v) { return st.scelte[v.id] })
      cb.checked = scelte.length > 0
      cb.indeterminate = scelte.length > 0 && scelte.length < conOre.length
      cb.disabled = !conOre.length
      var o = box.querySelector('[data-off-ore="' + chiave + '"]')
      o.textContent = scelte.length ? fOre(oreTot(st, cap, esterno)) : 'non spuntato'
      o.classList.toggle('vuoto', !scelte.length)
      box.querySelector('[data-off-blocco="' + chiave + '"]').classList.toggle('scelto', scelte.length > 0)
    })
  })
  box.querySelectorAll('[data-off-voce]').forEach(function (x) { x.checked = !!st.scelte[x.dataset.offVoce] })
  var altri = box.querySelector('#off-altri')
  if (altri) altri.innerHTML = htmlAltriTipi(st)
  var p = capitoliDaCreare(st)
  var t = O.totaliPerTipo(st.analisi, st.tipi, st.scelte, st.oreMano).tot
  var r = box.querySelector('#off-riepilogo')
  var lista = function (l) { return '<ol>' + l.map(function (x) { return '<li>' + esc(x.nome) + ' · <strong>' + fOre(x.ore) + '</strong></li>' }).join('') + '</ol>' }
  var h = '<h4>Riepilogo delle voci spuntate</h4>' + htmlQuattroTotali(t, 'Ore delle voci spuntate')
  if (p.esterneSenzaOre) h += '<div class="esito attenzione">⚠️ ' + p.esterneSenzaOre + (p.esterneSenzaOre === 1 ? ' voce esterna spuntata ha' : ' voci esterne spuntate hanno') + ' 0 minuti: ore mancanti, scrivile tu (campo ✍️ nella voce). Senza ore non entrano nel totale esterni.</div>'
  h += p.squadra.length
    ? '<p><strong>🏗️ Squadra: si creano ' + p.squadra.length + (p.squadra.length === 1 ? ' capitolo' : ' capitoli') + ', ' + fOre(p.totale) + '</strong> (tutti «All\'aperto», poi li puoi cambiare):</p>' + lista(p.squadra)
    : '<p><strong>🏗️ Squadra:</strong> nessun capitolo spuntato.</p>'
  if (p.esterni.length) {
    h += conPL03()
      ? '<p><strong>👷 Esterni: si ' + (p.esterni.length === 1 ? 'crea 1 capitolo' : 'creano ' + p.esterni.length + ' capitoli') + ', ' + fOre(p.totaleEsterni) + '</strong> (fuori dal piano della squadra):</p>' + lista(p.esterni)
      : '<p><strong>👷 Esterni ' + fOre(p.totaleEsterni) + ':</strong> non diventano capitoli finché manca l\'aggiornamento del database (PL_03).</p>'
  }
  if (!p.daCreare.length) h += '<p><strong>Niente da creare:</strong> spunta almeno un capitolo con ore.</p>'
  r.innerHTML = h
  var b = box.querySelector('#off-conferma')
  b.disabled = !p.daCreare.length
  var totCrea = C.sommaOre(p.daCreare)
  b.textContent = p.daCreare.length ? '✔ Crea ' + p.daCreare.length + (p.daCreare.length === 1 ? ' capitolo' : ' capitoli') + ' (' + fOre(totCrea) + ')' : '✔ Crea i capitoli'
}
// Dopo un cambio di tipo: si ridisegna l'anteprima, con le stesse voci aperte e lo stesso punto della finestra
function ridisegnaOfferta(w, c) {
  var box = w.corpo.querySelector('#off-esito')
  var aperti = Array.from(box.querySelectorAll('details[open]')).map(function (d) { return d.dataset.offDettagli })
  var fin = box.closest('.finestra'), su = fin ? fin.scrollTop : 0, suC = w.corpo.scrollTop
  box.innerHTML = htmlOfferta(c, OFF[c.id])
  box.querySelectorAll('details[data-off-dettagli]').forEach(function (d) { d.open = aperti.indexOf(d.dataset.offDettagli) >= 0 })
  collegaAnteprimaOfferta(w, c)
  if (fin) fin.scrollTop = su
  w.corpo.scrollTop = suC
}
function collegaOfferta(w, c) {
  var q = function (s) { return w.corpo.querySelector(s) }
  var box = q('#off-esito')
  q('#off-file').addEventListener('change', function (e) {
    var file = e.target.files && e.target.files[0]
    e.target.value = ''                                 // lo stesso file si può riscegliere
    if (!file) return
    box.innerHTML = '<div class="esito attenzione">⏳ Lettura di «' + esc(file.name) + '» in corso…</div>'
    esegui(async function () {
      var buf = await file.arrayBuffer()                // dal disco alla memoria del browser: niente rete
      await new Promise(function (r) { setTimeout(r, 30) })   // lascia comparire la scritta
      var ris = O.leggiOfferta(window.XLSX, window.CTImporta, new Uint8Array(buf), file.name, file.size)
      if (!ris.ok) { delete OFF[c.id]; box.innerHTML = '<div class="esito ko">❌ ' + esc(ris.messaggio) + '</div>'; return }
      OFF[c.id] = { nomeFile: file.name, analisi: ris.analisi, avvisi: ris.avvisi, scelte: O.scelteIniziali(ris.analisi), tipi: O.tipiIniziali(ris.analisi, memoriaTipi()), oreMano: {}, modo: null }
      box.innerHTML = htmlOfferta(c, OFF[c.id])
      collegaAnteprimaOfferta(w, c)
    })
  })
  if (OFF[c.id]) collegaAnteprimaOfferta(w, c)
}
function collegaAnteprimaOfferta(w, c) {
  var box = w.corpo.querySelector('#off-esito')
  var st = OFF[c.id]
  box.querySelectorAll('[data-off-voce]').forEach(function (x) {
    x.addEventListener('change', function () { st.scelte[x.dataset.offVoce] = x.checked; aggiornaOfferta(box, c) })
  })
  // v7: ore scritte a mano (voce esterna con 0 minuti). Si aggiorna il riepilogo, la casella resta com'è.
  box.querySelectorAll('[data-off-oremano]').forEach(function (inp) {
    inp.addEventListener('input', function () {
      var id = inp.dataset.offOremano, txt = inp.value.trim()
      var ore = txt === '' ? NaN : C.leggiCampoNumero(txt, { ore: true }).valore   // la frase c'è già qui accanto (es)
      var es = box.querySelector('[data-off-oremano-esito="' + id + '"]')
      if (txt === '') { delete st.oreMano[id]; es.textContent = '' }
      else if (ore > 0 && ore <= 2000) { st.oreMano[id] = Math.round(ore * 100) / 100; es.textContent = '✔ ' + fOre(st.oreMano[id]); if (!st.scelte[id]) st.scelte[id] = true }
      else { delete st.oreMano[id]; es.textContent = '⚠️ ore non leggibili' }
      aggiornaOfferta(box, c)
    })
  })
  // tipo di ore: vale per tutte le voci con lo stesso codice e si ricorda nel browser
  box.querySelectorAll('[data-off-tipo]').forEach(function (b) {
    b.addEventListener('click', function () {
      var v = st.analisi.voci.find(function (x) { return x.id === b.dataset.offVoceTipo })
      var t = b.dataset.offTipo
      st.analisi.voci.forEach(function (x) {
        if (x.esterno || (x !== v && !(v.codiceMemoria && x.codiceMemoria === v.codiceMemoria))) return
        if (t === 'C') delete st.tipi[x.id]; else st.tipi[x.id] = t
      })
      ricordaTipo(v.codiceMemoria, t)
      ridisegnaOfferta(w, c)
    })
  })
  box.querySelectorAll('[data-off-cap]').forEach(function (x) {
    x.addEventListener('change', function () {
      var cap = st.analisi.capitoli.find(function (k) { return k.id === x.dataset.offCap.slice(0, -1) })
      var esterno = x.dataset.offCap.slice(-1) === 'e'
      var conOre = cap.voci.filter(function (v) { return voceConOre(v, st, esterno) })
      var qualcuna = conOre.some(function (v) { return st.scelte[v.id] })
      // spunta: le voci con ore, senza le «eventuale» (se ci sono solo eventuali, anche quelle); togli: tutte
      var daSpuntare = conOre.filter(function (v) { return !v.eventuale })
      if (!daSpuntare.length) daSpuntare = conOre
      conOre.forEach(function (v) { st.scelte[v.id] = false })
      if (!qualcuna) daSpuntare.forEach(function (v) { st.scelte[v.id] = true })
      aggiornaOfferta(box, c)
    })
  })
  box.querySelectorAll('input[name="off-modo"]').forEach(function (x) {
    x.addEventListener('change', function () { st.modo = x.value })
  })
  box.querySelector('#off-annulla').addEventListener('click', function () { delete OFF[c.id]; box.innerHTML = '' })
  box.querySelector('#off-conferma').addEventListener('click', function () {
    esegui(async function () {
      var es = box.querySelector('#off-conferma-esito')
      var p = capitoliDaCreare(st)
      var nuovi = p.daCreare
      if (!nuovi.length) { es.innerHTML = '<div class="esito ko">Niente spuntato: spunta almeno un capitolo.</div>'; return }
      var esistenti = (ST.capPer[c.id] || []).slice()
      if (esistenti.length && st.modo !== 'aggiungi' && st.modo !== 'sostituisci') {
        es.innerHTML = '<div class="esito ko">Questa commessa ha già dei capitoli: scegli sopra «Aggiungi in fondo» o «Sostituisci».</div>'; return
      }
      var totCrea = C.sommaOre(nuovi)
      var sost = esistenti.length > 0 && st.modo === 'sostituisci'
      if (sost && !await conferma('Togliere i ' + esistenti.length + ' capitoli che ci sono adesso (' + esc(esistenti.map(function (x) { return x.nome + ' ' + fOre(x.ore) }).join(', ')) + ') e mettere i ' + nuovi.length + ' dell\'offerta (' + fOre(totCrea) + ')?<br>Le assegnazioni del piano restano come sono.', { si: 'Sostituisci', pericolo: true, codice: true, perCodice: 'Per sostituire i capitoli', titolo: 'Sostituire i capitoli?' })) return
      var base = sost ? 0 : esistenti.reduce(function (m, x) { return Math.max(m, x.ordine) }, 0)
      await D.inserisci('pl_capitoli', nuovi.map(function (x, i) {
        var riga = { commessa_id: c.id, ordine: base + i + 1, nome: x.nome, ore: x.ore, ubicazione: x.ubicazione }
        // con PL_03 «esterno» va su OGNI riga: in un inserimento di più righe PostgREST mette NULL (non il
        // valore di base) dove la colonna manca, e la colonna è obbligatoria. Senza PL_03 non si manda mai.
        if (conPL03()) riga.esterno = !!x.esterno
        return riga
      }))
      if (sost) await D.eliminaId('pl_capitoli', esistenti.map(function (x) { return x.id }))
      delete OFF[c.id]
      await ricarica(['capitoli']); riapriScheda(w)
      var nE = nuovi.filter(function (x) { return x.esterno }).length
      toast(nuovi.length + (nuovi.length === 1 ? ' capitolo creato' : ' capitoli creati') + ' dall\'offerta: squadra ' + fOre(p.totale) +
        (nE ? ', 👷 Esterni ' + fOre(p.totaleEsterni) : '') + (sost ? ', i ' + esistenti.length + ' di prima tolti' : ''))
    })
  })
  aggiornaOfferta(box, c)
}
function collegaCapitoli(w, c) {
  var q = function (s) { return w.corpo.querySelector(s) }
  w.corpo.querySelectorAll('[data-cap-nome]').forEach(function (inp) {
    inp.addEventListener('change', function () {
      esegui(async function () {
        if (!inp.value.trim()) { toast('Il nome non può essere vuoto', true); return }
        await D.aggiorna('pl_capitoli', inp.dataset.capNome, { nome: inp.value.trim() }); await ricarica(['capitoli'])
      })
    })
  })
  w.corpo.querySelectorAll('[data-cap-ore]').forEach(function (inp) {
    inp.addEventListener('change', function () {
      esegui(async function () {
        var ore = numeroCampo(inp, { ore: true })
        if (!(ore > 0)) { toast('Ore non leggibili: «' + inp.value + '»', true); return }
        await D.aggiorna('pl_capitoli', inp.dataset.capOre, { ore: Math.round(ore * 100) / 100 }); await ricarica(['capitoli']); riapriScheda(w)
      })
    })
  })
  w.corpo.querySelectorAll('[data-cap-ubi]').forEach(function (b) {
    b.addEventListener('click', function () {
      esegui(async function () {
        var x = ST.dati.capitoli.find(function (k) { return k.id === b.dataset.capUbi })
        await D.aggiorna('pl_capitoli', x.id, { ubicazione: x.ubicazione === 'Al coperto' ? 'All\'aperto' : 'Al coperto' })
        await ricarica(['capitoli']); riapriScheda(w)
      })
    })
  })
  // v7: capitolo della squadra ↔ degli Esterni (solo con PL_03)
  w.corpo.querySelectorAll('[data-cap-chi]').forEach(function (b) {
    b.addEventListener('click', function () {
      esegui(async function () {
        var x = ST.dati.capitoli.find(function (k) { return k.id === b.dataset.capChi })
        var verso = x.esterno === true ? false : true
        if (!await conferma('Il capitolo «' + esc(x.nome) + '» (' + fOre(x.ore) + ') diventa ' + (verso
          ? '<strong>👷 Esterni</strong>: esce dalle ore della squadra («Riempi», margini) e si assegna a un Esterno con «Assegna a…».'
          : '<strong>🏗️ Squadra</strong>: entra nelle ore della squadra e «Riempi» lo dà ai Dipendenti.'), { si: verso ? 'Esterni' : 'Squadra' })) return
        await D.aggiorna('pl_capitoli', x.id, { esterno: verso })
        await ricarica(['capitoli']); riapriScheda(w)
      })
    })
  })
  w.corpo.querySelectorAll('[data-assegna-esterni]').forEach(function (b) {
    b.addEventListener('click', function () { apriAssegnaEsterni(c, w) })
  })
  w.corpo.querySelectorAll('[data-cap-togli]').forEach(function (b) {
    b.addEventListener('click', function () {
      esegui(async function () {
        var x = ST.dati.capitoli.find(function (k) { return k.id === b.dataset.capTogli })
        if (!await conferma('Togliere il capitolo «' + esc(x.nome) + '» (' + fOre(x.ore) + ')?', { si: 'Togli', pericolo: true, codice: true })) return
        await D.eliminaId('pl_capitoli', x.id); await ricarica(['capitoli']); riapriScheda(w)
      })
    })
  })
  q('#cap-aggiungi').addEventListener('click', function () {
    esegui(async function () {
      var nome = q('#cap-nuovo-nome').value.trim(), ore = numeroCampo(q('#cap-nuovo-ore'), { ore: true })
      if (!nome || !(ore > 0)) { toast('Scrivi nome e ore del capitolo', true); return }
      var ordine = (ST.capPer[c.id] || []).reduce(function (m, x) { return Math.max(m, x.ordine) }, 0) + 1
      var riga = { commessa_id: c.id, ordine: ordine, nome: nome, ore: Math.round(ore * 100) / 100, ubicazione: q('#cap-nuovo-ubi').value }
      if (q('#cap-nuovo-chi')) riga.esterno = q('#cap-nuovo-chi').value === 'esterni'      // il campo c'è solo con PL_03
      await D.inserisci('pl_capitoli', riga)
      await ricarica(['capitoli']); riapriScheda(w)
    })
  })
  collegaOfferta(w, c)
}

// Riepilogo
function sezioneRiepilogo(c) {
  var r = rie(c)
  var h = '<div class="sezione"><h3>📊 Durata (dalle assegnazioni)</h3><div class="riquadro"><dl>' +
    '<dt>Ore preventivo</dt><dd>' + fOre(r.orePreventivo) + '</dd>' +
    '<dt>Ore pianificate</dt><dd>' + fOre(r.oreAssegnate) + '</dd>' +
    '<dt>Residue</dt><dd>' + (r.residue > 1e-9 ? '⚠️ Mancano ' + fOre(r.residue) + ' non pianificate' : r.residue < -1e-9 ? '⚠️ Pianificate ' + fOre(-r.residue) + ' oltre il preventivo' : '✔ 0 h: tutto pianificato') + '</dd>' +
    '<dt>Inizio</dt><dd>' + gAnno(r.inizio) + '</dd><dt>Fine</dt><dd>' + gAnno(r.fine) + '</dd>' +
    '<dt>Giorni di cantiere</dt><dd>' + r.giorni + ' · ' + r.giorniPersona + ' giorni-persona</dd>'
  if (r.ultimoGiorno) {
    var ug = r.ultimoGiorno
    h += '<dt>Ultimo giorno</dt><dd>' + C.fmtGiorno(ug.data) + ': ' + fOre(ug.oreLavoro) + ' di lavoro, ' + fOre(ug.oreLibere) + ' libere</dd>'
  }
  h += '</dl></div>'
  // v7: gli Esterni a parte (capitoli 👷 Esterni contro assegnazioni degli Esterni)
  var e = r.esterni
  if (e.nCapitoli || e.oreAssegnate > 0) {
    h += '<h3>👷 Esterni (a parte, non nella squadra)</h3><div class="riquadro"><dl>' +
      '<dt>Ore Esterni</dt><dd>' + fOre(e.orePreventivo) + '</dd>' +
      '<dt>Assegnate</dt><dd>' + fOre(e.oreAssegnate) + '</dd>' +
      '<dt>Residue</dt><dd>' + (e.residue > 1e-9 ? '⚠️ Mancano ' + fOre(e.residue) + ' da assegnare' : e.residue < -1e-9 ? '⚠️ Assegnate ' + fOre(-e.residue) + ' oltre le ore Esterni' : '✔ 0 h: tutto assegnato') + '</dd>' +
      (e.inizio ? '<dt>Giorni</dt><dd>' + e.giorni + ' · ' + gAnno(e.inizio) + (e.fine !== e.inizio ? ' – ' + gAnno(e.fine) : '') + '</dd>' : '') +
      '</dl></div>'
  }
  var v = Number(c.viaggio_min_andata || 0)
  h += '<h3>🚗 Di cui viaggio</h3><div class="riquadro"><dl>' +
    '<dt>Ore preventivo</dt><dd>' + fOre(r.orePreventivo) + '</dd>' +
    '<dt>Di cui viaggio</dt><dd>' + fOre(r.oreViaggio) + ' <span class="aiuto">(' + r.giorniPersona + ' giorni-persona × 2 × ' + v + ' min)</span></dd>' +
    '<dt>Restano in cantiere</dt><dd>' + fOre(r.oreInCantiere) + '</dd>' +
    '<dt>% viaggio</dt><dd>' + f(r.pctViaggio, 1) + '%</dd></dl></div>' +
    '<p class="aiuto">Solo informazione. Un giorno parziale conta come un viaggio intero.' + (c.viaggio_min_andata === null || c.viaggio_min_andata === undefined ? ' Minuti di viaggio non ancora inseriti.' : '') + '</p></div>'
  return h
}

// Pianificazione: riempi, sposta, finito
function sezionePianificazione(c) {
  if (c.interna) return '<div class="sezione"><h3>🗓️ Pianificazione</h3><p class="aiuto">Commessa interna: si assegna cella per cella.</p></div>'
  var r = rie(c)
  var h = '<div class="sezione"><h3>🗓️ Riempi automaticamente</h3>' +
    '<p class="aiuto">Crea le assegnazioni giorno per giorno da questa data, saltando weekend, festivi, chiusure e assenze, finché le ' + fOre(r.orePreventivo) + ' della squadra sono coperte. Solo Dipendenti: le ore 👷 Esterni si assegnano con «Assegna a…». Poi correggi a mano.</p>' +
    '<button type="button" class="primario" id="pi-riempi">Riempi automaticamente…</button>' +
    '<h3>↔️ Sposta di N giorni lavorativi</h3><div class="campi">' + campo('Giorni lavorativi (negativo = indietro)', '<span class="con-segno"><input id="pi-n" inputmode="numeric" value="1" placeholder="es. 2">' +
      '<button type="button" class="segno" id="pi-segno" title="Avanti ↔ indietro: mette o toglie il meno">± Segno</button></span>', 'giorni') + '</div>' +
    '<div class="riga-bottoni"><button type="button" id="pi-sposta">Sposta</button></div>' +
    '<h3>✅ Finito il…</h3><div class="campi">' + campo('Data di fine lavori', '<input id="pi-finito" type="date" value="' + esc(c.finito_il || '') + '">') + '</div>' +
    '<div class="riga-bottoni"><button type="button" id="pi-segna-finito">Segna finito</button></div></div>'
  return h
}
function collegaPianificazione(w, c) {
  if (c.interna) return
  var q = function (s) { return w.corpo.querySelector(s) }
  q('#pi-riempi').addEventListener('click', function () { apriRiempi(c, null, w) })
  q('#pi-segno').addEventListener('click', function () { cambiaSegno(q('#pi-n')) })
  q('#pi-sposta').addEventListener('click', function () {
    esegui(async function () {
      var n = numeroCampo(q('#pi-n'), { intero: true })
      if (isNaN(n)) { toast('Giorni non leggibili: scrivi un numero intero (con «± Segno» per andare indietro)', true); return }
      if (!n) { toast('Scrivi un numero di giorni diverso da 0', true); return }
      var ass = ST.assPer[c.id] || []
      if (!ass.length) { toast('Nessuna assegnazione da spostare', true); return }
      var nuoveS = C.pianoSposta(ass, n, ST.cal)
      if (!await confermaSpostamento(c, ass, nuoveS, 'Spostare <strong>' + esc(c.numero) + '</strong> di ' + n + ' giorni lavorativi (' + ass.length + ' assegnazioni)? Si saltano weekend, festivi e chiusure.')) return
      await applicaPiano(c.id, nuoveS, 'Spostata di ' + n + ' giorni lavorativi', { spostamento: true })
      riapriScheda(w)
    })
  })
  q('#pi-segna-finito').addEventListener('click', function () {
    esegui(async function () {
      var d = q('#pi-finito').value
      if (!d) { toast('Scegli la data di fine', true); return }
      await segnaFinito(c, d)
      riapriScheda(w)
    })
  })
}
async function segnaFinito(c, data) {
  var ass = ST.assPer[c.id] || []
  var pf = C.pianoFinitoIl(ass, data)
  pf.liberate = pf.liberate.filter(function (a) { return !storica(a) })   // v11: la storia di chi è in archivio resta
  var fineP = ass.length ? ass.map(function (a) { return a.data }).sort().pop() : null
  var testo = 'Segnare <strong>' + esc(c.numero + ' ' + c.nome) + '</strong> finito il ' + gAnno(data) + '?'
  if (pf.liberate.length) testo += '<br>Le <strong>' + pf.liberate.length + '</strong> assegnazioni dopo questa data vengono tolte e quei giorni tornano liberi.'
  // v19 (Umberto 28.11, RISPOSTE_1925 p.2): codice da ricopiare anche qui (tasto «Finito il…» e «Finito» dal menu Stato)
  // rosso se toglie assegnazioni (come gli altri tasti che tolgono)
  if (!await conferma(testo, { codice: true, si: 'Segna finito', perCodice: 'Per segnare finito', titolo: 'Segnare finito?', pericolo: pf.liberate.length > 0 })) return
  if (pf.liberate.length) await D.eliminaId('pl_assegnazioni', pf.liberate.map(function (a) { return a.id }))
  await D.aggiorna('pl_commesse', c.id, { stato: 'Finito', finito_il: data, fine_pianificata: fineP })
  await ricarica(['commesse', 'assegnazioni'])
  toast(c.numero + ' segnata finita' + (pf.liberate.length ? ': guarda gli avvisi per usare i giorni liberati' : ''))
}
function apriRiempi(c, dataProposta, schedaW) {
  var r = rie(c)
  var w = apriFinestra('Riempi automaticamente · ' + c.numero, { centro: true, piccola: true })
  var inizio = dataProposta || c.data_inizio || C.spostaLavorativi(ST.cal, C.oggiIso(), 0)
  var ore = r.orePreventivo             // v7: solo la squadra (capitoli non esterni)
  var oreEst = r.esterni.orePreventivo
  w.corpo.innerHTML = '<p>Ore da coprire: <strong>' + fOre(ore) + '</strong> (preventivo della squadra' + (oreEst > 0 ? '; le ' + fOre(oreEst) + ' 👷 Esterni sono a parte' : '') + ').</p><div class="campi">' +
    campo('Data inizio', '<input id="ri-data" type="date" value="' + esc(inizio) + '">') + '</div>' +
    '<h3>Persone</h3><p><label><input type="radio" name="ri-modo" value="nomi" checked> Con nome</label> &nbsp; <label><input type="radio" name="ri-modo" value="numero"> Solo il numero (nomi da decidere)</label></p>' +
    '<div id="ri-nomi">' + ST.persone.map(function (p) { return '<p><label><input type="checkbox" value="' + p.id + '"> ' + esc(p.nome) + '</label></p>' }).join('') + bloccoArchivio('dipendente') +
    (ST.esterni.length || oreEst > 0 ? '<div class="nota-esterni" id="ri-nota-esterni"><p class="aiuto">👷 Gli Esterni' + (ST.esterni.length ? ' (' + ST.esterni.length + ')' : '') + ' non sono in questo elenco: «Riempi» usa solo i Dipendenti e copre solo le ore della squadra. ' +
      'Un Esterno si assegna con «Assegna a…» qui accanto' + (ST.esterni.length ? ', o a mano cliccando la sua cella nella vista Persone' : '') + '.</p>' +
      '<button type="button" class="grande" id="ri-assegna-esterni">👷 Assegna a…</button></div>' : '') + '</div>' +
    '<div id="ri-numero" hidden>' + campo('Quante persone', '<input id="ri-quante" inputmode="numeric" placeholder="es. 2" value="' + (c.persone_previste || 2) + '">', 'persone') + '</div>' +
    '<p class="esito attenzione" id="ri-sostituisce" hidden></p>' +
    '<div class="riga-bottoni"><button type="button" class="primario" id="ri-vai">Riempi</button><button type="button" id="ri-annulla">Annulla</button></div><div id="ri-esito"></div>'
  var q = function (s) { return w.corpo.querySelector(s) }
  // Le assegnazioni PRIMA della data d'inizio restano (lavoro già fatto o già deciso);
  // da quella data in poi si rifà tutto e si coprono solo le ore che mancano.
  // v7: le righe degli Esterni restano TUTTE (anche dopo la data) e non contano nelle ore della squadra
  function divisione(data) {
    var tutte = ST.assPer[c.id] || []
    var conArchivio = C.senzaEsterni(tutte, ST.esterniSet)
    var squadra = nonArchivio(conArchivio)
    var esterni = C.soloEsterni(tutte, ST.esterniSet)
    var tenute = squadra.filter(function (a) { return a.data < data })
    // v11: le giornate di chi è in archivio restano; quelle già lavorate contano nelle ore fatte
    var archivio = conArchivio.filter(function (a) { return inArch(a.persona_id) })
    var oreArchivio = C.sommaOre(archivio.filter(storica))
    return { tenute: tenute, esterni: esterni, archivio: archivio, sostituite: squadra.length - tenute.length, daCoprire: Math.round((ore - C.sommaOre(tenute) - oreArchivio) * 1000) / 1000 }
  }
  function aggiornaNota() {
    var d = q('#ri-data').value, el = q('#ri-sostituisce')
    if (!d) { el.hidden = true; return }
    var dv = divisione(d)
    el.hidden = !dv.sostituite && !dv.tenute.length
    el.textContent = (dv.sostituite ? 'Le ' + dv.sostituite + ' assegnazioni di ' + c.numero + ' dal ' + gAnno(d) + ' in poi vengono sostituite. ' : '') +
      (dv.tenute.length ? 'Le ' + dv.tenute.length + ' prima di questa data restano (' + fOre(C.sommaOre(dv.tenute)) + '): si coprono le ' + fOre(dv.daCoprire) + ' che mancano.' : '') +
      (dv.esterni.length ? ' Le ' + dv.esterni.length + ' righe degli Esterni restano come sono.' : '') +
      (dv.archivio.length ? ' 🗄️ Le ' + dv.archivio.length + ' righe di chi è in archivio restano come sono.' : '')
    el.hidden = el.hidden && !dv.esterni.length && !dv.archivio.length
  }
  q('#ri-data').addEventListener('change', aggiornaNota)
  aggiornaNota()
  w.corpo.querySelectorAll('[name="ri-modo"]').forEach(function (x) {
    x.addEventListener('change', function () { var nomi = q('[name="ri-modo"]:checked').value === 'nomi'; q('#ri-nomi').hidden = !nomi; q('#ri-numero').hidden = nomi })
  })
  q('#ri-annulla').addEventListener('click', w.chiudi)
  if (q('#ri-assegna-esterni')) q('#ri-assegna-esterni').addEventListener('click', function () { w.chiudi(); apriAssegnaEsterni(c, schedaW) })
  q('#ri-vai').addEventListener('click', function () {
    esegui(async function () {
      var es = q('#ri-esito')
      if (!(ore > 0)) { esitoTasto(es, '<div class="esito ko">La commessa non ha ore nei capitoli: aggiungili prima.</div>'); return }
      var data = q('#ri-data').value
      if (!data) { esitoTasto(es, '<div class="esito ko">Scegli la data di inizio.</div>'); return }
      var persone
      if (q('[name="ri-modo"]:checked').value === 'nomi') {
        persone = Array.from(w.corpo.querySelectorAll('#ri-nomi input:checked')).map(function (x) { return { persona_id: x.value } })
        if (!persone.length) { esitoTasto(es, '<div class="esito ko">Scegli almeno una persona, o «Solo il numero».</div>'); return }
      } else {
        var n = numeroCampo(q('#ri-quante'), { intero: true })
        if (!(n >= 1 && n <= 20)) { esitoTasto(es, '<div class="esito ko">Numero di persone fra 1 e 20.</div>'); return }
        persone = []; for (var i = 1; i <= n; i++) persone.push({ segnaposto: i })
      }
      var dv = divisione(data)
      if (!(dv.daCoprire > 0)) { esitoTasto(es, '<div class="esito ko">Prima del ' + gAnno(data) + ' sono già pianificate tutte le ore del preventivo: niente da riempire.</div>'); return }
      var altre = ST.dati.assegnazioni.filter(function (a) { return a.commessa_id !== c.id })
      var p = { oreTotali: dv.daCoprire, dataInizio: data, persone: persone, cal: ST.cal, commessa: c, assenze: ST.dati.assenze, viaggioIncluso: viaggioIncluso(), altreAssegnazioni: altre }
      var piano = C.riempiAutomatico(p)
      if (!piano.assegnazioni.length) { esitoTasto(es, '<div class="esito ko">Nessun giorno disponibile trovato.</div>'); return }
      // Il periodo attraversa una chiusura? PRIMA di riempire si chiede cosa fare.
      var gestite = {}
      for (var giro = 0; giro < 12; giro++) {
        var ch = C.chiusureNelPeriodo(ST.cal, p.dataInizio, piano.fine).filter(function (x) { return !gestite[x.dal + '|' + x.al] })[0]
        if (!ch) break
        gestite[ch.dal + '|' + ch.al] = 1
        var scelta = await sceltaChiusura(c, ch, piano)
        if (!scelta) { esitoTasto(es, '<div class="esito attenzione">Annullato: niente è stato cambiato.</div>'); return }
        if (scelta.id === 'sposta_dopo') {
          piano = C.riempiConChiusura(p, ch, 'sposta_dopo')
          p.dataInizio = piano.assegnazioni.length ? piano.assegnazioni[0].data : p.dataInizio
        } else if (scelta.id === 'lavora_durante') {
          var lista = C.pianoLavoraDurante({ assCommessa: piano.assegnazioni, chiusura: ch, personeScelte: scelta.persone, cal: ST.cal, commessa: c, viaggioIncluso: viaggioIncluso(), assenze: ST.dati.assenze, esterni: ST.esterniSet })
          piano = { assegnazioni: lista, fine: lista.map(function (a) { return a.data }).sort().pop(), oreNonCoperte: piano.oreNonCoperte }
        }
      }
      if (piano.oreNonCoperte > 0) { esitoTasto(es, '<div class="esito ko">Non sono riuscito a coprire ' + fOre(piano.oreNonCoperte) + ' (troppe assenze o chiusure?).</div>'); return }
      w.chiudi()
      await applicaPiano(c.id, dv.esterni.concat(dv.tenute, piano.assegnazioni), c.numero + ': pianificata da ' + C.fmtGiorno(piano.assegnazioni.map(function (a) { return a.data }).sort()[0]) + ' a ' + C.fmtGiorno(piano.fine), { ripianificato: true })
      if (schedaW && _finestre.indexOf(schedaW) >= 0) riapriScheda(schedaW)
    })
  })
}

// ── v7 · «👷 Assegna a…»: le ore Esterni a un Esterno, le celle si riempiono da sole ──
// Si sceglie l'Esterno (nome + ditta), la data d'inizio e i giorni (o le ore al giorno): proposta dalle ore
// Esterni ancora da assegnare. Giorni: lun-ven senza festivi; le chiusure aziendali NON si saltano e NON si
// avvisano (v8: gli Esterni non hanno le nostre ferie). Se l'Esterno ha già lavoro in quei giorni: avviso e
// scelta («aggiungi lo stesso» / «salta quei giorni»), mai sovrascrivere. Prima di creare: riepilogo.
function apriAssegnaEsterni(c, schedaW) {
  if (!conPL03()) { mostraErrore('«Assegna a…» non è ancora disponibile: manca l\'aggiornamento del database (PL_03). Niente è stato creato. Il resto del Calendario funziona.'); return }
  if (!ST.esterni.length) { mostraErrore('Nessun Esterno attivo in Anagrafiche. Un Esterno si aggiunge in Anagrafiche › Persone (Rapporto = Esterno, con la ditta). Niente è stato creato.'); return }
  var r = rie(c), e = r.esterni
  var oggi = C.oggiIso()
  var daAssegnare = e.residue > 1e-9 ? Math.round(e.residue * 100) / 100 : 0
  // data proposta: dopo gli Esterni già messi, se no dopo la squadra, se no l'inizio previsto (mai prima di oggi)
  var base = (e.fine && C.aggiungiGiorni(e.fine, 1)) || (r.fine && C.aggiungiGiorni(r.fine, 1)) || c.data_inizio || oggi
  if (base < oggi) base = oggi
  var dal0 = C.primoGiornoEsterno(ST.cal, base)
  var giornata = C.oreBase(ST.cal, dal0) || 8
  var giorni0 = daAssegnare ? Math.max(1, Math.ceil(daAssegnare / giornata - 1e-9)) : 1
  var stato = { persona: ST.esterni.length === 1 ? ST.esterni[0].id : null, conflitti: null, piano: null }
  var w = apriFinestra('👷 Assegna a… · ' + c.numero, { centro: true, piccola: true })
  w.corpo.innerHTML = '<p>Ore 👷 Esterni di <strong>' + esc(c.numero + ' ' + c.nome) + '</strong>: ' +
    (e.nCapitoli ? fOre(e.orePreventivo) + ' · già assegnate ' + fOre(e.oreAssegnate) + ' · <strong>da assegnare ' + fOre(daAssegnare) + '</strong>'
      : '<strong>nessun capitolo 👷 Esterni</strong>: scrivi tu le ore.') + '</p>' +
    '<h3>Esterno</h3><div class="lista-esterni" role="radiogroup" aria-label="Esterno">' + ST.esterni.map(function (x) {
      return '<label class="voce-esterno"><input type="radio" name="ae-persona" value="' + x.id + '"' + (x.id === stato.persona ? ' checked' : '') + '>' +
        '<span><strong>' + esc(x.nome) + '</strong> <span class="etichetta-esterno">' + esc(x.etichetta) + '</span></span></label>'
    }).join('') + '</div>' + bloccoArchivio('esterno') +
    '<div class="campi">' + campo('Data inizio', '<input id="ae-dal" type="date" value="' + esc(dal0) + '">') +
    campo('Ore da assegnare', '<input id="ae-ore" inputmode="decimal" value="' + esc(daAssegnare ? f(daAssegnare, 2) : '') + '" placeholder="es. 21,5">', 'h') + '</div>' +
    '<h3>Come</h3><div class="ae-modi">' +
    '<label class="off-scelta"><input type="radio" name="ae-modo" value="giorni" checked> In <input id="ae-giorni" inputmode="numeric" placeholder="es. 3" value="' + giorni0 + '" aria-label="Numero di giorni"> giorni (ore divise uguali)</label>' +
    '<label class="off-scelta"><input type="radio" name="ae-modo" value="oregiorno"> <input id="ae-oregiorno" inputmode="decimal" placeholder="es. 8,5" value="' + esc(f(giornata, 2)) + '" aria-label="Ore al giorno"> ore al giorno</label></div>' +
    '<div id="ae-anteprima" class="ae-anteprima" aria-live="polite"></div>' +
    '<div id="ae-conflitti" class="esito attenzione" hidden></div>' +
    '<div class="riga-bottoni"><button type="button" class="primario grande" id="ae-vai">✔ Continua…</button><button type="button" class="grande" id="ae-annulla">Annulla</button></div><div id="ae-esito"></div>'
  var q = function (s) { return w.corpo.querySelector(s) }
  function esterno() { return ST.esterni.find(function (x) { return x.id === stato.persona }) || null }
  function calcola() {
    var modo = q('[name="ae-modo"]:checked').value
    var p = {
      // vuoto: NaN senza frase rossa (il messaggio «Scrivi le ore…» lo dà l'anteprima qui sotto)
      cal: ST.cal, dal: q('#ae-dal').value, ore: numeroCampo(q('#ae-ore'), { ore: true, vuoto: NaN }), persona_id: stato.persona, commessa_id: c.id,
      assTutte: ST.dati.assegnazioni, conflitti: stato.conflitti || 'aggiungi', fineRapporto: esterno() && esterno().data_fine_rapporto
    }
    // giorni interi: «1,5» NON diventa 2 (frase rossa); ogni campo letto solo se è il modo scelto
    if (modo === 'oregiorno') { p.oreGiorno = numeroCampo(q('#ae-oregiorno'), { ore: true, vuoto: NaN }); fraseCampo(q('#ae-giorni'), '') }
    else { p.giorni = numeroCampo(q('#ae-giorni'), { intero: true, vuoto: NaN }); fraseCampo(q('#ae-oregiorno'), '') }
    var an = q('#ae-anteprima'), cf = q('#ae-conflitti')
    if (!stato.persona) { stato.piano = null; an.innerHTML = '<p class="aiuto">Scegli l\'Esterno.</p>'; cf.hidden = true; return }
    var pe = C.pianoEsterno(p)
    stato.piano = pe.ok ? pe : null
    if (!pe.ok) { an.innerHTML = '<div class="esito ko">' + esc(pe.messaggio) + '</div>'; cf.hidden = true; return }
    var h = '<p><strong>' + pe.giorni + (pe.giorni === 1 ? ' giorno' : ' giorni') + ', ' + fOre(pe.ore) + '</strong>: ' +
      pe.assegnazioni.map(function (a) { return C.fmtGiorno(a.data) + ' ' + fOre(a.ore) }).join(' · ') + '</p>'
    if (pe.festiviSaltati.length) h += '<p class="aiuto">ℹ️ Festivo saltato: ' + pe.festiviSaltati.map(function (x) { return C.fmtGiorno(x.data) + ' ' + x.nome }).join(', ') + '.</p>'
    if (pe.oltreFineRapporto.length) h += '<div class="esito attenzione">⚠️ Dopo la fine del rapporto (' + gAnno(esterno().data_fine_rapporto) + '): ' + pe.oltreFineRapporto.map(C.fmtGiorno).join(', ') + '.</div>'
    an.innerHTML = h
    // giorni in cui l'Esterno ha già lavoro: avviso e scelta (mai sovrascrivere)
    if (pe.occupati.length) {
      cf.hidden = false
      cf.innerHTML = '⚠️ ' + esc(esterno().nome) + ' ha già lavoro ' + pe.occupati.map(function (x) { return C.fmtGiorno(x.data) + ' (' + fOre(x.ore) + ')' }).join(', ') + '. Cosa vuoi fare?' +
        '<label class="off-scelta"><input type="radio" name="ae-conflitti" value="aggiungi"' + (stato.conflitti === 'aggiungi' ? ' checked' : '') + '> ➕ Aggiungi lo stesso (il lavoro di prima resta)</label>' +
        '<label class="off-scelta"><input type="radio" name="ae-conflitti" value="salta"' + (stato.conflitti === 'salta' ? ' checked' : '') + '> ⏭️ Salta quei giorni (usa i giorni liberi dopo)</label>'
      cf.querySelectorAll('[name="ae-conflitti"]').forEach(function (x) { x.addEventListener('change', function () { stato.conflitti = x.value; calcola() }) })
    } else { cf.hidden = true; cf.innerHTML = '' }
  }
  w.corpo.querySelectorAll('[name="ae-persona"]').forEach(function (x) { x.addEventListener('change', function () { stato.persona = x.value; stato.conflitti = null; calcola() }) })
  w.corpo.querySelectorAll('[name="ae-modo"]').forEach(function (x) { x.addEventListener('change', calcola) })
  ;['#ae-dal', '#ae-ore', '#ae-giorni', '#ae-oregiorno'].forEach(function (s) { q(s).addEventListener('input', calcola); q(s).addEventListener('change', calcola) })
  q('#ae-giorni').addEventListener('focus', function () { q('[name="ae-modo"][value="giorni"]').checked = true; calcola() })
  q('#ae-oregiorno').addEventListener('focus', function () { q('[name="ae-modo"][value="oregiorno"]').checked = true; calcola() })
  q('#ae-annulla').addEventListener('click', w.chiudi)
  q('#ae-vai').addEventListener('click', function () {
    esegui(async function () {
      var es = q('#ae-esito')
      calcola()
      if (!stato.persona) { esitoTasto(es, '<div class="esito ko">Scegli l\'Esterno.</div>'); return }
      var pe = stato.piano
      if (!pe) { esitoTasto(es, '<div class="esito ko">Controlla data, ore e giorni.</div>'); return }
      if (pe.occupati.length && !stato.conflitti) { esitoTasto(es, '<div class="esito ko">L\'Esterno ha già lavoro in quei giorni: scegli sopra «Aggiungi lo stesso» o «Salta quei giorni».</div>'); return }
      es.innerHTML = ''
      var x = esterno()
      var o = ST.dati.operai.find(function (k) { return k.id === x.id })
      var testo = '<strong>' + esc(x.nome) + ' (' + esc(C.dittaDi(o, ST.dati.ditte)) + ')</strong>, ' + pe.giorni + (pe.giorni === 1 ? ' giorno' : ' giorni') + ' dal ' + gAnno(pe.dal) +
        (pe.al !== pe.dal ? ' al ' + gAnno(pe.al) : '') + ', <strong>' + fOre(pe.ore) + '</strong> su ' + esc(c.numero + ' ' + c.nome) + '.<br>' +
        pe.assegnazioni.map(function (a) { return C.fmtGiorno(a.data) + ' ' + fOre(a.ore) }).join(' · ') +
        (stato.conflitti === 'aggiungi' && pe.occupati.length ? '<br>➕ Nei giorni già occupati si aggiunge: il lavoro di prima resta.' : '') +
        (stato.conflitti === 'salta' && pe.occupati.length ? '<br>⏭️ Saltati i giorni già occupati: ' + pe.occupati.map(function (k) { return C.fmtGiorno(k.data) }).join(', ') + '.' : '')
      if (!await conferma(testo, { si: 'Assegna', titolo: '👷 Assegna a ' + x.nome })) return
      await D.inserisci('pl_assegnazioni', pe.assegnazioni.map(rigaAss))
      w.chiudi()
      await ricarica(['assegnazioni'])
      toast(x.nome + ': ' + pe.giorni + (pe.giorni === 1 ? ' giorno' : ' giorni') + ' dal ' + C.fmtGiorno(pe.dal) + ', ' + fOre(pe.ore) + ' su ' + c.numero)
      if (schedaW && _finestre.indexOf(schedaW) >= 0) riapriScheda(schedaW)
    })
  })
  calcola()
}

// Riempi: il periodo attraversa una chiusura → le 3 scelte. Restituisce
// { id: 'sposta_dopo'|'interrompi'|'lavora_durante', persone:[persona_id] } oppure null (annullato).
function sceltaChiusura(c, ch, piano) {
  return new Promise(function (risolvi) {
    var fatto = false
    var w = apriFinestra('Chiusura nel periodo · ' + c.numero, { centro: true, piccola: true, onChiudi: function () { if (!fatto) risolvi(null) } })
    var ripresa = C.spostaLavorativi(ST.cal, C.aggiungiGiorni(ch.al, 1), 0)
    w.corpo.innerHTML = '<p>Il lavoro di <strong>' + esc(c.numero + ' ' + c.nome) + '</strong> attraversa la chiusura ' + (ch.motivo ? '<strong>«' + esc(ch.motivo) + '»</strong> ' : '') +
      'dal ' + gAnno(ch.dal) + ' al ' + gAnno(ch.al) + '. Cosa vuoi fare?</p>' +
      '<div class="azioni-avviso" style="display:flex;flex-direction:column;gap:8px">' +
      '<button type="button" data-scelta="sposta_dopo">Sposta tutto dopo la chiusura (inizio ' + gAnno(ripresa) + ')</button>' +
      '<button type="button" data-scelta="interrompi">Interrompi e riprendi dopo (' + gAnno(ripresa) + ')</button>' +
      '<button type="button" data-scelta="lavora_durante">Qualcuno lavora durante la chiusura (ferie da recuperare)</button></div>' +
      '<div id="sc-chi" hidden><h3>Chi lavora durante la chiusura?</h3>' + ST.persone.map(function (p) { return '<p><label><input type="checkbox" value="' + p.id + '"> ' + esc(p.nome) + '</label></p>' }).join('') + bloccoArchivio('dipendente') +
      '<div class="riga-bottoni"><button type="button" class="primario" data-ok>Continua</button></div><div data-esito></div></div>' +
      '<div class="riga-bottoni"><button type="button" data-no>Annulla</button></div>'
    var fine = function (v) { fatto = true; w.chiudi(); risolvi(v) }
    w.corpo.querySelectorAll('[data-scelta]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.dataset.scelta === 'lavora_durante') { w.corpo.querySelector('#sc-chi').hidden = false; return }
        fine({ id: b.dataset.scelta, persone: [] })
      })
    })
    w.corpo.querySelector('[data-ok]').addEventListener('click', function () {
      var l = Array.from(w.corpo.querySelectorAll('#sc-chi input:checked')).map(function (x) { return x.value })
      if (!l.length) { w.corpo.querySelector('[data-esito]').innerHTML = '<div class="esito ko">Scegli almeno una persona.</div>'; return }
      fine({ id: 'lavora_durante', persone: l })
    })
    w.corpo.querySelector('[data-no]').addEventListener('click', w.chiudi)
  })
}

// Margini
function nomeStazione() { return STAZIONI[ST.dati.imp.stazione_meteo] || ST.dati.imp.stazione_meteo }
function calcolaMargini(c) {
  var r = rie(c)
  var imp = ST.dati.imp
  return {
    pioggia: C.marginePioggia({ date: r.date, meteo: ST.meteoMap, recupero: imp.recupero_pioggia, quotaAperto: r.quotaAperto, stazione: nomeStazione() }),
    malattia: C.margineMalattia({ assegnazioni: ST.assPer[c.id] || [], cal: ST.cal, giorniAnno: imp.malattia_giorni_anno, quotaInverno: imp.malattia_quota_inverno, esterni: ST.esterniSet })
  }
}
function sezioneMargini(c) {
  if (c.interna) return ''
  var m = calcolaMargini(c)
  var ma = c.margini_accettati || {}
  var h = '<div class="sezione"><h3>🧮 Margini — proposti, mai aggiunti da soli</h3>'
  if (!rie(c).orePreventivo) return h + '<p class="aiuto">Mancano i capitoli del preventivo: margini non calcolabili.</p></div>'
  function scheda(tipo, icona, nome, x) {
    if (x.nessuno && tipo === 'pioggia' && /coperto/.test(x.motivo)) return ''        // tutto al coperto: nessuna scheda
    var salvato = ma[tipo] || {}
    var s = '<div class="scheda-margine"><div><strong>' + icona + ' ' + nome + '</strong></div>'
    if (x.mancanoDati) return s + '<div class="esito ko">' + esc(x.motivo) + '</div></div>'
    if (x.nessuno) return s + '<p class="aiuto">' + esc(x.motivo) + '</p></div>'
    s += '<div class="giorni">' + C.fmtGiorni(x.giorni) + '</div><p>' + esc(x.motivo) + '</p>'
    s += '<p class="stato-margine">Stato: ' + (salvato.stato ? esc(salvato.stato) + (salvato.stato === 'Aggiunto' ? ' (' + C.fmtGiorni(salvato.giorni) + ')' : '') : 'da decidere') + '</p>'
    if (salvato.stato === 'Aggiunto' && Math.abs(Number(salvato.giorni) - x.giorni) > 1e-9) s += '<p class="esito attenzione">Il calcolo adesso dice ' + C.fmtGiorni(x.giorni) + ': premi «Aggiungi» per aggiornare.</p>'
    s += '<div class="riga-bottoni"><button type="button" class="primario" data-margine="' + tipo + '" data-azione="Aggiunto">➕ Aggiungi</button>' +
      '<button type="button" data-margine="' + tipo + '" data-azione="Non aggiunto">Non aggiungere</button></div></div>'
    return s
  }
  h += scheda('pioggia', '🌧️', 'Pioggia (solo capitoli all\'aperto)', m.pioggia)
  h += scheda('malattia', '🤒', 'Malattia', m.malattia)
  h += '<div class="scheda-margine"><strong>📝 Margine libero</strong><div class="campi">' +
    campo('Giorni', '<input id="mx-giorni" inputmode="decimal" value="' + (Number(c.margine_x_giorni) ? esc(f(c.margine_x_giorni, 1)) : '') + '" placeholder="es. 0">', 'giorni') +
    campo('Nota (facoltativa)', '<input id="mx-nota" value="' + esc(c.margine_x_nota || '') + '">') + '</div>' +
    '<div class="riga-bottoni"><button type="button" id="mx-salva">Salva margine libero</button></div></div></div>'
  return h
}
function collegaMargini(w, c) {
  if (c.interna) return
  w.corpo.querySelectorAll('[data-margine]').forEach(function (b) {
    b.addEventListener('click', function () {
      esegui(async function () {
        var m = calcolaMargini(c)[b.dataset.margine]
        var ma = JSON.parse(JSON.stringify(c.margini_accettati || {}))
        ma[b.dataset.margine] = { stato: b.dataset.azione, giorni: m.giorni, motivo: m.motivo, il: C.oggiIso() }
        await D.aggiorna('pl_commesse', c.id, { margini_accettati: ma })
        await ricarica(['commesse']); riapriScheda(w)
        toast(b.dataset.azione === 'Aggiunto' ? 'Margine aggiunto: compare tratteggiato dopo la fine' : 'Margine non aggiunto')
      })
    })
  })
  var mxSalva = w.corpo.querySelector('#mx-salva')
  if (!mxSalva) return           // senza capitoli la sezione margini non ha campi
  mxSalva.addEventListener('click', function () {
    esegui(async function () {
      var g = numeroCampo(w.corpo.querySelector('#mx-giorni'), { vuoto: 0 })   // vuoto = nessun margine libero (regola dell'11.12)
      if (!(g >= 0)) { if (g < 0) fraseCampo(w.corpo.querySelector('#mx-giorni'), 'I giorni non possono essere meno di 0.'); toast('Giorni non leggibili', true); return }
      await D.aggiorna('pl_commesse', c.id, { margine_x_giorni: C.perEccessoMezzo(g), margine_x_nota: w.corpo.querySelector('#mx-nota').value.trim() || null })
      await ricarica(['commesse']); riapriScheda(w)
      toast('Margine libero salvato')
    })
  })
}

// ── Avvisi ──────────────────────────────────────────────────────────────────
var _finestraAvvisi = null
function apriAvvisi() {
  if (_finestraAvvisi && _finestre.indexOf(_finestraAvvisi) >= 0) { disegnaAvvisi(); return }
  _finestraAvvisi = apriFinestra('🔔 Avvisi', { onChiudi: function () { _finestraAvvisi = null } })
  disegnaAvvisi()
}
function disegnaAvvisi() {
  var w = _finestraAvvisi
  if (!w) return
  var attivi = ST.avvisi.filter(function (a) { return !a.ignorato })
  var ignorati = ST.avvisi.length - attivi.length
  var h = '<p class="aiuto">Gli avvisi non bloccano niente. «Vai» porta al punto nel piano, «Ignora» lo toglie dall\'elenco.</p>'
  if (!attivi.length) h += '<div class="esito ok">✔ Nessun avviso aperto.</div>'
  h += attivi.map(function (a, i) {
    var s = '<div class="avviso"><div class="tipo">' + a.icona + ' ' + esc(a.etichetta) + '</div>' +
      (a.data ? '<div class="data">' + gAnno(a.data) + '</div>' : '') + '<div>' + esc(a.testo) + '</div>'
    if (a.azioni && a.azioni.length) {
      s += '<div class="azioni-avviso">' + a.azioni.map(function (z, j) {
        return '<button type="button" data-az="' + i + ':' + j + '"' + (z.id === 'anticipa' && !z.commessa_id ? ' disabled' : '') + '>' + esc(z.etichetta) + '</button>'
      }).join('') + '</div>'
    }
    s += '<div class="riga-bottoni"><button type="button" class="piccolo primario" data-vai="' + i + '">➜ Vai</button><button type="button" class="piccolo" data-ignora="' + i + '">Ignora</button></div></div>'
    return s
  }).join('')
  if (ignorati) h += '<p class="aiuto">' + ignorati + ' avvisi ignorati non sono mostrati.</p>'
  w.corpo.innerHTML = h
  w.corpo.querySelectorAll('[data-vai]').forEach(function (b) { b.addEventListener('click', function () { vaiAAvviso(attivi[+b.dataset.vai]) }) })
  w.corpo.querySelectorAll('[data-ignora]').forEach(function (b) {
    b.addEventListener('click', function () {
      esegui(async function () {
        await D.inserisci('pl_avvisi_ignorati', { chiave: attivi[+b.dataset.ignora].chiave })
        await ricaricaIgnorati(); disegnaAvvisi()
      })
    })
  })
  w.corpo.querySelectorAll('[data-az]').forEach(function (b) {
    b.addEventListener('click', function () {
      var p = b.dataset.az.split(':')
      var a = attivi[+p[0]]
      esegui(function () { return azioneAvviso(a, a.azioni[+p[1]]) })
    })
  })
}
function vaiAAvviso(a) {
  if (_finestraAvvisi) _finestraAvvisi.chiudi()
  ST.ancora = a.data || C.oggiIso()
  naviga('piano', a.persona_id ? 'persone' : 'cantieri')
  var chiave = a.persona_id ? 'p:' + a.persona_id : a.commessa_id
  var tr = chiave && document.querySelector('tr[data-riga="' + chiave + '"]')
  if (tr) { tr.classList.add('lampeggia'); tr.scrollIntoView({ block: 'center' }); setTimeout(function () { tr.classList.remove('lampeggia') }, 2600) }
  else if (a.commessa_id && ST.perId[a.commessa_id]) apriCommessa(a.commessa_id)
}
async function azioneAvviso(a, z) {
  var c = ST.perId[a.commessa_id]
  var ass = c ? (ST.assPer[c.id] || []) : []
  if (a.tipo === 'periodo' && z.id === 'ricalcola') {
    // v11: chi è in archivio resta fuori dal nuovo calcolo; le sue giornate già lavorate contano come ore fatte
    var assTutte = ass
    ass = nonArchivio(ass)
    var orePrev = rie(c).orePreventivo - C.sommaOre(C.senzaEsterni(assTutte.filter(storica), ST.esterniSet))
    if (!ass.length) { mostraErrore(c.numero + ': in questa commessa restano solo persone in archivio. «Ricalcola» rifà il piano con le stesse persone: usa «Riempi» e scegli chi lavora.'); return }
    if (!(orePrev > 0)) { mostraErrore(c.numero + ' non ha ore nei capitoli: non si può ricalcolare.'); return }
    var nuovo = C.pianoRicalcola(ass, { oreTotali: orePrev, cal: ST.cal, commessa: c, assenze: ST.dati.assenze, viaggioIncluso: viaggioIncluso(),
      altreAssegnazioni: ST.dati.assegnazioni.filter(function (x) { return x.commessa_id !== c.id }), esterni: ST.esterniSet })
    if (nuovo.soloEsterni) { mostraErrore(c.numero + ' ha solo Esterni: «Ricalcola» usa solo i Dipendenti. Le ore degli Esterni si cambiano a mano.'); return }
    if (!await conferma('Ricalcolare <strong>' + esc(c.numero + ' ' + c.nome) + '</strong> con le ore del nuovo periodo? Si rifà «Riempi» con le stesse persone dal ' +
      gAnno(ass.map(function (x) { return x.data }).sort()[0]) + ': nuova fine ' + gAnno(nuovo.fine) + '.<br><strong>Le modifiche fatte a mano su questa commessa si perdono.</strong>' +
      (ass.some(function (x) { return x.persona_id && ST.esterniSet[x.persona_id] }) ? '<br>Le righe degli Esterni restano come sono.' : ''), { si: 'Ricalcola' })) return
    await applicaPiano(c.id, nuovo.assegnazioni, c.numero + ' ricalcolata: fine ' + C.fmtGiorno(nuovo.fine), { ripianificato: true })
  } else if (a.tipo === 6) {
    var ch = a.chiusura
    if (z.id === 'sposta_dopo') {
      var nuoveC = C.pianoSpostaDopoChiusura(ass, ch, ST.cal)
      if (!await confermaSpostamento(c, ass, nuoveC, 'Spostare tutta <strong>' + esc(c.numero) + '</strong> dopo la chiusura (dal ' + gAnno(C.spostaLavorativi(ST.cal, C.aggiungiGiorni(ch.al, 1), 0)) + ')?')) return
      await applicaPiano(c.id, nuoveC, c.numero + ' spostata dopo la chiusura', { spostamento: true })
    } else if (z.id === 'interrompi') {
      // v8: le righe degli Esterni restano dove sono (non hanno le nostre chiusure)
      if (!await conferma('Interrompere ' + esc(c.numero) + ' durante la chiusura e riprendere subito dopo? Quel che sta prima resta com\'è.')) return
      await applicaPiano(c.id, C.pianoInterrompi(C.senzaEsterni(ass, ST.esterniSet), ch, ST.cal).concat(C.soloEsterni(ass, ST.esterniSet)), c.numero + ': interrotta e ripresa dopo la chiusura', { spostamento: true })
    } else if (z.id === 'lavora_durante') {
      var scelte = await scegliPersone('Chi lavora durante la chiusura?', 'Le ore lavorate in chiusura avranno la nota «ferie da recuperare».')
      if (!scelte || !scelte.length) return
      // v7: le righe degli Esterni restano come sono (le loro ore non le coprono i Dipendenti)
      var piano = C.pianoLavoraDurante({ assCommessa: C.senzaEsterni(nonArchivio(ass), ST.esterniSet), chiusura: ch, personeScelte: scelte, cal: ST.cal, commessa: c, viaggioIncluso: viaggioIncluso(), assenze: ST.dati.assenze, esterni: ST.esterniSet })
        .concat(C.soloEsterni(ass, ST.esterniSet))
      var inCh = piano.filter(function (x) { return x.nota === 'ferie da recuperare' })
      if (!await conferma(esc(scelte.map(function (s) { return ST.nomi[s] }).join(', ')) + ' lavora su ' + esc(c.numero) + ' durante la chiusura: ' + inCh.length + ' giornate, ' + fOre(C.sommaOre(inCh)) + ' (ferie da recuperare). Confermi?')) return
      await applicaPiano(c.id, piano, 'Piano aggiornato: ferie da recuperare segnate')
    }
  } else if (a.tipo === 8) {
    var r = rie(c), ug = r.ultimoGiorno
    var liberi = ug.persone.filter(function (p) { return p.libere > 1e-9 && !inArch(p.persona_id) })
    if (z.id === 'magazzino') {
      if (!ST.magazzino) { mostraErrore('Commessa Magazzino non trovata (numero 00-000). È nello SQL PL_01: rilancialo.'); return }
      if (!await conferma('Assegnare le ore libere di ' + C.fmtGiorno(ug.data) + ' al Magazzino? (' + liberi.map(function (p) { return esc(nomeChiave(p.chiave)) + ' ' + fOre(p.libere) }).join(', ') + ')')) return
      var righe = liberi.filter(function (p) { return p.persona_id }).map(function (p) { return { data: ug.data, persona_id: p.persona_id, commessa_id: ST.magazzino.id, ore: mezzOra(p.libere) || 0.5, posizione: prossimaPosizione(p.persona_id, ug.data) } })
      if (!righe.length) { toast('Le persone dell\'ultimo giorno sono ancora «da decidere»: assegna prima i nomi.', true); return }
      await D.inserisci('pl_assegnazioni', righe); await ricarica(['assegnazioni']); toast('Ore libere al Magazzino')
    } else if (z.id === 'riparazione') {
      var rip = ST.perId[z.commessa_id]
      var resto = C.oreSquadra(ST.capPer[rip.id] || [])
      if (!await conferma('Mettere la riparazione ' + esc(rip.numero + ' ' + rip.nome) + ' (' + fOre(resto) + ') nelle ore libere di ' + C.fmtGiorno(ug.data) + '?')) return
      var nuove = []
      liberi.forEach(function (p) {
        if (resto <= 1e-9 || !p.persona_id) return
        var o = Math.min(p.libere, resto)
        nuove.push({ data: ug.data, persona_id: p.persona_id, commessa_id: rip.id, ore: o, posizione: prossimaPosizione(p.persona_id, ug.data) })
        resto -= o
      })
      if (!nuove.length) { toast('Le persone dell\'ultimo giorno sono ancora «da decidere»: assegna prima i nomi.', true); return }
      await D.inserisci('pl_assegnazioni', nuove); await ricarica(['assegnazioni'])
      toast(resto > 1e-9 ? 'Riparazione messa; restano ' + fOre(resto) + ' da pianificare' : 'Riparazione pianificata nelle ore libere')
    } else if (z.id === 'anticipa') {
      await anticipaSuccessiva(ST.perId[z.commessa_id], C.spostaLavorativi(ST.cal, ug.data, 1))
    }
  } else if (a.tipo === 9) {
    if (z.id === 'opzione_a') {
      await D.inserisci('pl_avvisi_ignorati', { chiave: a.chiave })
      await ricaricaIgnorati(); toast('Tenuto il giorno in più (opzione A)')
    } else if (z.id === 'opzione_b') {
      var B = a.opzioni.B
      if (!await conferma('<strong>Eccezione:</strong> ' + esc(B.testo) + '.<br>Giorni allungati: ' + B.giorni.map(C.fmtGiorno).join(', ') + '. L\'ultimo giorno corto sparisce. La base resta ' + fOre(C.eInverno(ST.cal, B.giorni[0]) ? ST.dati.imp.ore_inverno_lungio : ST.dati.imp.ore_estate_lungio) + ' lun-gio e ' + fOre(C.eInverno(ST.cal, B.giorni[0]) ? ST.dati.imp.ore_inverno_ven : ST.dati.imp.ore_estate_ven) + ' ven: le giornate lunghe valgono solo per questi giorni.', { si: 'Applica l\'eccezione' })) return
      await applicaPiano(c.id, B.nuoveAssegnazioni, 'Eccezione applicata: ' + B.nGiorni + ' giorni da ' + fOre(B.oreGiornata))
    }
  } else if (a.tipo === 10) {
    var dopo = C.spostaLavorativi(ST.cal, c.finito_il, 1)
    if (z.id === 'anticipa') await anticipaSuccessiva(ST.perId[z.commessa_id], dopo)
    else if (z.id === 'magazzino') { if (_finestraAvvisi) _finestraAvvisi.chiudi(); apriAssegna({ data: dopo, commessa_id: ST.magazzino && ST.magazzino.id }) }
    else if (z.id === 'riparazione') {
      if (_finestraAvvisi) _finestraAvvisi.chiudi()
      ST.ancora = dopo; naviga('piano', 'persone')
      $('coda').scrollIntoView({ block: 'start' })
      toast(ST.coda.length ? 'Trascina una riparazione dalla coda nella cella libera di ' + C.fmtGiorno(dopo) : 'Nessuna riparazione in coda', !ST.coda.length)
    }
  }
  disegnaAvvisi()
}
// La commessa successiva comincia dal giorno indicato (se comincia dopo)
async function anticipaSuccessiva(s, primoGiorno) {
  if (!s) return
  var ass = ST.assPer[s.id] || []
  var inizio = ass.map(function (a) { return a.data }).sort()[0]
  if (!inizio || inizio <= primoGiorno) { toast(s.numero + ' comincia già ' + (inizio ? C.fmtGiorno(inizio) : '—') + ': niente da anticipare', true); return }
  var n = -C.giorniLavorativiFra(ST.cal, primoGiorno, C.aggiungiGiorni(inizio, -1))
  if (!n) { toast('Niente da anticipare', true); return }
  var nuoveA = C.pianoSposta(ass, n, ST.cal)
  if (!await confermaSpostamento(s, ass, nuoveA, 'Anticipare <strong>' + esc(s.numero + ' ' + s.nome) + '</strong> di ' + (-n) + ' giorni lavorativi (inizio ' + gAnno(primoGiorno) + ')?')) return
  await applicaPiano(s.id, nuoveA, s.numero + ' anticipata di ' + (-n) + ' giorni lavorativi', { spostamento: true })
}
function scegliPersone(titolo, nota) {
  return new Promise(function (risolvi) {
    var fatto = false
    var w = apriFinestra(titolo, { centro: true, piccola: true, onChiudi: function () { if (!fatto) risolvi(null) } })
    w.corpo.innerHTML = (nota ? '<p class="aiuto">' + esc(nota) + '</p>' : '') + ST.persone.map(function (p) { return '<p><label><input type="checkbox" value="' + p.id + '"> ' + esc(p.nome) + '</label></p>' }).join('') + bloccoArchivio('dipendente') +
      '<div class="riga-bottoni"><button type="button" class="primario" data-ok>Continua</button><button type="button" data-no>Annulla</button></div>'
    w.corpo.querySelector('[data-ok]').addEventListener('click', function () {
      fatto = true
      var l = Array.from(w.corpo.querySelectorAll('input:checked')).map(function (x) { return x.value })
      w.chiudi(); risolvi(l)
    })
    w.corpo.querySelector('[data-no]').addEventListener('click', w.chiudi)
  })
}

// ── Impostazioni ────────────────────────────────────────────────────────────
var _annoFestivi = C.anno(C.oggiIso())
function disegnaImpostazioni() {
  var imp = ST.dati.imp
  var el = $('pagina-impostazioni')
  H.impSporche = false      // v10: appena disegnata = niente da perdere
  var h = '<h1>⚙️ Impostazioni</h1>'
  // Valori
  h += '<div class="sezione"><h2>Giornata, limiti e calcoli</h2><div class="campi">' +
    campo('Estate: lun-gio', inNum('ore_estate_lungio', imp), 'h') + campo('Estate: venerdì', inNum('ore_estate_ven', imp), 'h') +
    campo('Inverno: lun-gio', inNum('ore_inverno_lungio', imp), 'h') + campo('Inverno: venerdì', inNum('ore_inverno_ven', imp), 'h') +
    campo('Massimo settimanale', inNum('max_settimanale', imp), 'h') + campo('Soglia giornata piena', inNum('soglia_giornata_piena', imp), 'h') +
    campo('Viaggio incluso nelle ore del preventivo', '<select id="im-viaggio_incluso"><option value="true"' + (imp.viaggio_incluso !== false ? ' selected' : '') + '>Sì (default)</option><option value="false"' + (imp.viaggio_incluso === false ? ' selected' : '') + '>No: si toglie andata e ritorno</option></select>') +
    campo('Fattore ora di punta', inNum('fattore_ora_punta', imp), '× minuti senza traffico') +
    campo('Giorni di malattia per anno e persona', inNum('malattia_giorni_anno', imp), 'giorni') +
    campo('Quota malattia nov-feb', inNum('malattia_quota_inverno', imp), '%') +
    campo('Recupero pioggia', inNum('recupero_pioggia', imp), '%') +
    campo('Stazione meteo', '<select id="im-stazione_meteo">' + Object.keys(STAZIONI).map(function (k) { return '<option value="' + k + '"' + (k === imp.stazione_meteo ? ' selected' : '') + '>' + k + ' · ' + STAZIONI[k] + '</option>' }).join('') + '</select>') +
    campo('Persone per le medie (riquadro Squadra)', inNum('persone_medie', imp), 'persone') +
    '</div><div class="riga-bottoni"><button type="button" class="primario" id="im-salva">💾 Salva impostazioni</button></div></div>'

  // Squadra
  var sq = C.squadraMalattia(Number(imp.persone_medie), Number(imp.malattia_giorni_anno), Number(imp.malattia_quota_inverno))
  h += '<div class="sezione"><h2>🤒 Squadra: giorni di malattia attesi per mese</h2><p class="aiuto">Squadra di ' + imp.persone_medie + ' persone, ' + f(imp.malattia_giorni_anno) + ' giorni l\'anno a testa, ' + f(imp.malattia_quota_inverno) + '% fra novembre e febbraio.</p>' +
    '<table class="elenco"><thead><tr>' + sq.map(function (x) { return '<th class="num">' + x.nome.slice(0, 3) + '</th>' }).join('') + '<th class="num">Anno</th></tr></thead><tbody><tr>' +
    sq.map(function (x) { return '<td class="num">' + f(x.giorni, 1) + '</td>' }).join('') + '<td class="num"><strong>' + f(sq.reduce(function (s, x) { return s + x.giorni }, 0), 1) + '</strong></td></tr></tbody></table></div>'

  // Periodi inverno
  var anniPeriodi = ST.dati.periodi.map(function (p) { return p.anno })
  h += '<div class="sezione"><h2>❄️ Periodi inverno</h2><p class="aiuto">Una riga per anno (l\'anno in cui l\'inverno comincia). Proposta: dal primo lunedì di novembre all\'ultimo venerdì di marzo.</p>' +
    '<table class="elenco"><thead><tr><th>Anno</th><th>Dal</th><th>Al</th><th></th></tr></thead><tbody>' +
    ST.dati.periodi.map(function (p) {
      return '<tr><td>' + p.anno + '/' + String(p.anno + 1).slice(2) + '</td><td><input type="date" data-inv-dal="' + p.anno + '" value="' + p.data_inizio + '"></td><td><input type="date" data-inv-al="' + p.anno + '" value="' + p.data_fine + '"></td>' +
        '<td><button type="button" class="piccolo" data-inv-salva="' + p.anno + '">Salva</button></td></tr>'
    }).join('') + '</tbody></table>' +
    '<div class="riga-bottoni"><button type="button" id="inv-aggiungi">+ Aggiungi anno ' + (anniPeriodi.length ? Math.max.apply(null, anniPeriodi) + 1 : C.anno(C.oggiIso())) + '</button></div></div>'

  // Festivi
  var fest = C.festiviAnno(ST.cal, _annoFestivi)
  h += '<div class="sezione"><h2>🎉 Festivi Ticino</h2><div class="riga-bottoni"><button type="button" id="fe-prima">◀ ' + (_annoFestivi - 1) + '</button><strong style="align-self:center;font-size:1.2rem">' + _annoFestivi + '</strong><button type="button" id="fe-dopo">' + (_annoFestivi + 1) + ' ▶</button></div>' +
    '<p class="aiuto">I 15 festivi ticinesi, calcolati per ogni anno. Venerdì Santo in Ticino è lavorativo. Togli la spunta per lavorare quel giorno.</p>' +
    '<table class="elenco"><thead><tr><th>Data</th><th>Festivo</th><th>Attivo</th></tr></thead><tbody>' +
    fest.map(function (x) {
      return '<tr><td>' + C.GIORNI_LUNGHI[C.giornoSettimana(x.data)] + ' ' + C.fmtDataAnno(x.data) + '</td><td>' + esc(x.nome) + '</td>' +
        '<td><label><input type="checkbox" data-festivo="' + x.data + '" data-nome="' + esc(x.nome) + '"' + (x.attivo ? ' checked' : '') + '> ' + (x.attivo ? 'Attivo (non si lavora)' : 'Disattivato (si lavora)') + '</label></td></tr>'
    }).join('') + '</tbody></table></div>'

  // Chiusure
  h += '<div class="sezione"><h2>🏭 Chiusure aziendali</h2>' +
    (ST.dati.chiusure.length ? '<table class="elenco"><thead><tr><th>Dal</th><th>Al</th><th>Motivo</th><th></th></tr></thead><tbody>' +
      ST.dati.chiusure.map(function (x) { return '<tr><td>' + gAnno(x.dal) + '</td><td>' + gAnno(x.al) + '</td><td>' + esc(x.motivo || '') + '</td><td><button type="button" class="piccolo pericolo" data-chiusura-togli="' + x.id + '">Togli</button></td></tr>' }).join('') +
      '</tbody></table>' : '<p class="aiuto">Nessuna chiusura.</p>') +
    '<h3>Nuova chiusura</h3><div class="campi">' + campo('Dal', '<input type="date" id="ch-dal">') + campo('Al', '<input type="date" id="ch-al">') +
    campo('Motivo', '<input id="ch-motivo" placeholder="es. Ferie estive, Natale">') + '</div><div class="riga-bottoni"><button type="button" id="ch-aggiungi">+ Aggiungi chiusura</button></div></div>'

  // Assenze
  // v11: le assenze di chi è in archivio si vedono solo con «Mostra archivio», in sola lettura
  var assAttive = ST.dati.assenze.filter(function (x) { return !inArch(x.persona_id) })
  var assArchivio = ST.dati.assenze.filter(function (x) { return inArch(x.persona_id) })
  h += '<div class="sezione"><h2>🚫 Assenze delle persone</h2>' +
    (assAttive.length ? '<table class="elenco"><thead><tr><th>Persona</th><th>Dal</th><th>Al</th><th>Tipo</th><th>Nota</th><th></th></tr></thead><tbody>' +
      assAttive.map(function (x) { return '<tr><td>' + esc(ST.nomi[x.persona_id] || 'Persona sconosciuta') + '</td><td>' + gAnno(x.dal) + '</td><td>' + gAnno(x.al) + '</td><td>' + esc(x.tipo) + '</td><td>' + esc(x.nota || '') + '</td><td><button type="button" class="piccolo pericolo" data-assenza-togli="' + x.id + '">Togli</button></td></tr>' }).join('') +
      '</tbody></table>' : '<p class="aiuto">Nessuna assenza.</p>') +
    bloccoArchivio('dipendente', assArchivio.length ? '<h3>Assenze di chi è in archivio</h3><table class="elenco"><thead><tr><th>Persona</th><th>Dal</th><th>Al</th><th>Tipo</th><th>Nota</th></tr></thead><tbody>' +
      assArchivio.map(function (x) { return '<tr><td>' + esc(ST.nomi[x.persona_id]) + '</td><td>' + gAnno(x.dal) + '</td><td>' + gAnno(x.al) + '</td><td>' + esc(x.tipo) + '</td><td>' + esc(x.nota || '') + '</td></tr>' }).join('') + '</tbody></table>' : '') +
    '<h3>Nuova assenza</h3><div class="campi">' +
    campo('Persona', '<select id="as-p">' + ST.persone.map(function (p) { return '<option value="' + p.id + '">' + esc(p.nome) + '</option>' }).join('') + '</select>') +
    campo('Dal', '<input type="date" id="as-dal">') + campo('Al', '<input type="date" id="as-al">') +
    campo('Tipo', '<select id="as-tipo"><option>Ferie</option><option>Malattia</option><option>Altro</option></select>') +
    campo('Nota', '<input id="as-nota">') + '</div><div class="riga-bottoni"><button type="button" id="as-aggiungi">+ Aggiungi assenza</button></div></div>'

  // Meteo (sola lettura)
  var righeMeteo = ST.dati.meteo.filter(function (r) { return r.stazione === imp.stazione_meteo })
  h += '<div class="sezione"><h2>🌧️ Dati pioggia</h2>' + (righeMeteo.length
    ? '<p class="aiuto">MeteoSvizzera, valori normali 1991-2020: giorni con precipitazione ≥ 1 mm, media del mese. Stazione ' + esc(imp.stazione_meteo + ' · ' + nomeStazione()) + '.</p><table class="elenco"><thead><tr>' +
      righeMeteo.map(function (r) { return '<th class="num">' + C.MESI[r.mese].slice(0, 3) + '</th>' }).join('') + '</tr></thead><tbody><tr>' + righeMeteo.map(function (r) { return '<td class="num">' + f(r.giorni_pioggia, 1) + '</td>' }).join('') + '</tr></tbody></table>'
    : '<div class="esito ko">Dati pioggia mancanti per la stazione ' + esc(imp.stazione_meteo) + '. Il margine pioggia non si calcola.</div>') + '</div>'

  h += '<p class="aiuto">Utente: ' + esc(ST.email) + ' · ruolo ' + esc((ST.profilo && ST.profilo.ruolo) || '') + ' · versione ' + PL_CONFIG.VERSIONE + '</p>'
  el.innerHTML = h
  collegaImpostazioni(el)
}
// esempi grigi dei campi numero delle Impostazioni (si vedono solo se il campo è vuoto)
var ESEMPI_IMP = { ore_estate_lungio: '9', ore_estate_ven: '8', ore_inverno_lungio: '8', ore_inverno_ven: '7', max_settimanale: '45', soglia_giornata_piena: '8',
  fattore_ora_punta: '1,3', malattia_giorni_anno: '8', malattia_quota_inverno: '60', recupero_pioggia: '50', persone_medie: '4' }
function inNum(k, imp) {
  var v = imp[k] === null || imp[k] === undefined || imp[k] === '' ? '' : f(imp[k], 2)   // vuoto = vuoto, mai «–» dentro il campo
  return '<input id="im-' + k + '" inputmode="decimal" value="' + esc(v) + '" placeholder="es. ' + (ESEMPI_IMP[k] || '0') + '">'
}
function collegaImpostazioni(el) {
  var q = function (s) { return el.querySelector(s) }
  q('#im-salva').addEventListener('click', function () {
    esegui(async function () {
      // limiti uguali a quelli dello SQL PL_01 (così il messaggio è chiaro, non un errore del database)
      var LIMITI = {
        ore_estate_lungio: [0, 24, 'Estate lun-gio (h)'], ore_estate_ven: [0, 24, 'Estate venerdì (h)'],
        ore_inverno_lungio: [0, 24, 'Inverno lun-gio (h)'], ore_inverno_ven: [0, 24, 'Inverno venerdì (h)'],
        max_settimanale: [0.5, 168, 'Massimo settimanale (h)'], soglia_giornata_piena: [0.5, 24, 'Soglia giornata piena (h)'],
        fattore_ora_punta: [1, 3, 'Fattore ora di punta'], malattia_giorni_anno: [0, 365, 'Giorni di malattia per anno'],
        malattia_quota_inverno: [0, 100, 'Quota malattia nov-feb (%)'], recupero_pioggia: [0, 100, 'Recupero pioggia (%)'],
        persone_medie: [1, 50, 'Persone per le medie']
      }
      var campi = {}, errori = []
      Object.keys(LIMITI).forEach(function (k) {
        var l = LIMITI[k]
        var el = q('#im-' + k)
        var v = numeroCampo(el, { intero: k === 'persone_medie' })     // «2,5» persone NON diventa 3
        if (!isNaN(v) && (v < l[0] || v > l[1])) fraseCampo(el, 'Fra ' + f(l[0], 2) + ' e ' + f(l[1], 2) + '.')
        if (isNaN(v) || v < l[0] || v > l[1]) errori.push(l[2] + ': fra ' + f(l[0], 2) + ' e ' + f(l[1], 2) + (k === 'persone_medie' ? ', numero intero' : '')); else campi[k] = v
      })
      if (errori.length) { mostraErrore('Valori non accettati, niente è stato salvato:\n' + errori.join('\n')); return }
      campi.viaggio_incluso = q('#im-viaggio_incluso').value === 'true'
      campi.stazione_meteo = q('#im-stazione_meteo').value
      await D.aggiorna('pl_impostazioni', 1, campi)
      await ricaricaImpostazioni()
      toast('Impostazioni salvate')
    })
  })
  el.querySelectorAll('[data-inv-salva]').forEach(function (b) {
    b.addEventListener('click', function () {
      esegui(async function () {
        var anno = +b.dataset.invSalva
        var dal = el.querySelector('[data-inv-dal="' + anno + '"]').value, al = el.querySelector('[data-inv-al="' + anno + '"]').value
        if (!dal || !al || al <= dal) { mostraErrore('Date del periodo inverno non valide.'); return }
        await D.aggiorna('pl_periodi_inverno', anno, { data_inizio: dal, data_fine: al }, 'anno')
        await ricarica(['periodi']); toast('Periodo inverno ' + anno + ' salvato')
      })
    })
  })
  q('#inv-aggiungi').addEventListener('click', function () {
    esegui(async function () {
      var anni = ST.dati.periodi.map(function (p) { return p.anno })
      var a = anni.length ? Math.max.apply(null, anni) + 1 : C.anno(C.oggiIso())
      await D.inserisci('pl_periodi_inverno', C.periodoInvernoProposto(a))
      await ricarica(['periodi'])
    })
  })
  q('#fe-prima').addEventListener('click', function () { _annoFestivi--; disegnaImpostazioni() })
  q('#fe-dopo').addEventListener('click', function () { _annoFestivi++; disegnaImpostazioni() })
  // v17: la spunta mostra sempre quello che è salvato. Salvataggio non riuscito (errore o 0 righe) → la spunta e la
  // scritta tornano come nel calcolo (= database), poi compare l'errore. Prima restava tolta: festivo che sembrava spento.
  var mostraFestivo = function (x, attivo) {
    x.checked = attivo
    var t = x.nextSibling
    if (t && t.nodeType === 3) t.textContent = ' ' + (attivo ? 'Attivo (non si lavora)' : 'Disattivato (si lavora)')
  }
  el.querySelectorAll('[data-festivo]').forEach(function (x) {
    x.addEventListener('change', function () {
      esegui(async function () {
        var voluto = x.checked
        try {
          await D.salvaUpsert('pl_festivi', { data: x.dataset.festivo, nome: x.dataset.nome, attivo: voluto }, 'data')
        } catch (e) {
          var f = C.festivo(ST.cal, x.dataset.festivo)
          mostraFestivo(x, f ? f.attivo : !voluto)
          throw e
        }
        await ricarica(['festivi'])
        mostraFestivo(x, voluto)
        toast(x.dataset.nome + ': ' + (voluto ? 'attivo' : 'disattivato'))
      })
    })
  })
  el.querySelectorAll('[data-chiusura-togli]').forEach(function (b) {
    b.addEventListener('click', function () {
      esegui(async function () {
        if (!await conferma('Togliere questa chiusura?', { si: 'Togli', pericolo: true, codice: true })) return
        await D.eliminaId('pl_chiusure', b.dataset.chiusuraTogli); await ricarica(['chiusure'])
      })
    })
  })
  q('#ch-aggiungi').addEventListener('click', function () {
    esegui(async function () {
      var dal = q('#ch-dal').value, al = q('#ch-al').value
      if (!dal || !al || al < dal) { mostraErrore('Scegli «dal» e «al» (al non prima di dal).'); return }
      await D.inserisci('pl_chiusure', { dal: dal, al: al, motivo: q('#ch-motivo').value.trim() || null })
      await ricarica(['chiusure']); toast('Chiusura aggiunta: controlla gli avvisi')
    })
  })
  el.querySelectorAll('[data-assenza-togli]').forEach(function (b) {
    b.addEventListener('click', function () {
      esegui(async function () {
        if (!await conferma('Togliere questa assenza?', { si: 'Togli', pericolo: true, codice: true })) return
        await D.eliminaId('pl_assenze', b.dataset.assenzaTogli); await ricarica(['assenze'])
      })
    })
  })
  q('#as-aggiungi').addEventListener('click', function () {
    esegui(async function () {
      var p = q('#as-p').value, dal = q('#as-dal').value, al = q('#as-al').value
      if (!p) { mostraErrore('Nessuna persona attiva nella tabella operai.'); return }
      if (!dal || !al || al < dal) { mostraErrore('Scegli «dal» e «al» (al non prima di dal).'); return }
      await D.inserisci('pl_assenze', { persona_id: p, dal: dal, al: al, tipo: q('#as-tipo').value, nota: q('#as-nota').value.trim() || null })
      await ricarica(['assenze']); toast('Assenza aggiunta')
    })
  })
}

// ── Barra comandi e avvio ───────────────────────────────────────────────────
function collegaBarra() {
  hCollega()
  // Vista e Impostazioni sono passi della cronologia (Indietro); zoom e periodo no
  document.querySelectorAll('[data-vista]').forEach(function (b) {
    b.addEventListener('click', function () { conControlloImpostazioni(function () { naviga('piano', b.dataset.vista) }) })
  })
  document.querySelectorAll('[data-zoom]').forEach(function (b) {
    b.addEventListener('click', function () { conControlloImpostazioni(function () { ST.zoom = b.dataset.zoom; naviga('piano') }) })
  })
  $('btn-indietro').addEventListener('click', function () { conControlloImpostazioni(function () { ST.ancora = C.spostaVista(ST.zoom, ST.ancora, -1); naviga('piano') }) })
  $('btn-avanti').addEventListener('click', function () { conControlloImpostazioni(function () { ST.ancora = C.spostaVista(ST.zoom, ST.ancora, 1); naviga('piano') }) })
  $('btn-oggi').addEventListener('click', function () { conControlloImpostazioni(function () { ST.ancora = C.oggiIso(); naviga('piano') }) })
  $('pagina-impostazioni').addEventListener('input', function () { H.impSporche = true })
  $('btn-pianifica').addEventListener('click', function () { esegui(apriPianifica) })
  $('btn-avvisi').addEventListener('click', apriAvvisi)
  $('btn-impostazioni').addEventListener('click', function () { naviga('impostazioni') })
  $('btn-esci').addEventListener('click', function () { esegui(async function () { await D.esci(); mostraLogin('Sei uscito.') }) })
  $('blocco-esci').addEventListener('click', function () { esegui(async function () { await D.esci(); mostraLogin() }) })
  $('blocco-riprova').addEventListener('click', function () { entraNellApp() })
  // Login: Invio (sull'email o sulla password) = tasto «Entra», una volta sola. Il form è novalidate: se manca
  // qualcosa il messaggio è nostro (uguale per Invio e per «Entra»), niente bolla del browser.
  var loginInCorso = false
  $('form-login').addEventListener('submit', function (e) {
    e.preventDefault()
    if (loginInCorso) return                 // doppio Invio / doppio clic: il secondo non fa niente
    var m = $('login-messaggio'), email = $('login-email').value.trim(), pw = $('login-password').value
    m.hidden = true
    if (!email || !pw) {
      m.hidden = false; m.textContent = 'Scrivi email e password.'
      ;(email ? $('login-password') : $('login-email')).focus()
      return
    }
    loginInCorso = true
    var tasto = $('form-login').querySelector('button[type="submit"]')
    tasto.disabled = true
    D.entra(email, pw)
      .then(function () { $('login-password').value = ''; return entraNellApp() })
      .catch(function (err) { m.hidden = false; m.textContent = err.message })
      .then(function () { loginInCorso = false; tasto.disabled = false })
  })
  // v11: il tasto dell'archivio è in più punti (barra, finestre, Impostazioni)
  document.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('.tasto-archivio')) cambiaArchivio() })
  // Clic nella griglia: cella → Assegna; testata → scheda commessa
  $('griglia').addEventListener('click', function (e) {
    var b = e.target.closest('[data-apri-commessa]')
    if (b) { apriCommessa(b.dataset.apriCommessa); return }
    var td = e.target.closest('td.cella')
    if (!td) return
    if (td.dataset.commessa) apriAssegna({ data: td.dataset.data, commessa_id: td.dataset.commessa })
    else if (td.dataset.persona) {
      var k = td.dataset.persona
      apriAssegna({ data: td.dataset.data, chiave: k, commessa_id: k.indexOf('s:') === 0 ? k.split(':')[1] : null })
    }
  })
  // v12: «📋 Da pianificare» (ricerca: anche le offerte)
  $('dp-cerca').addEventListener('input', disegnaDaPianificare)
  $('dp-lista').addEventListener('click', function (e) {
    var b = e.target.closest('[data-dp-cantiere]')
    if (!b || b.disabled) return
    if (b.dataset.dpPiano) { apriCommessa(b.dataset.dpPiano); return }
    var k = ST.dati.cantieri.find(function (x) { return x.id === b.dataset.dpCantiere })
    if (k) esegui(function () { return apriPianifica({ cerca: C.pulito(k.numero_commessa) || C.pulito(k.nome) }) })
  })
  $('coda-lista').addEventListener('click', function (e) {
    var cc = e.target.closest('[data-commessa]'); if (cc) apriCommessa(cc.dataset.commessa)
  })
  collegaElenco()                 // v14: vista «📋 Elenco»
  $('tasto-da-programmare').addEventListener('click', apriDaProgrammare)      // v15
  $('coda-lista').addEventListener('keydown', function (e) {
    if (e.key !== 'Enter') return
    var cc = e.target.closest('[data-commessa]'); if (cc) apriCommessa(cc.dataset.commessa)
  })
  avviaTrascinamento()
}
// ── Nuova versione (v13) ────────────────────────────────────────────────────
// Regola di Umberto (9.11.2026): mai versioni vecchie bloccate. aggiorna.js (uguale in tutte le app, NON si
// modifica) legge versione.json e mostra in alto «🔄 Nuova versione: aggiorna». Qui solo le due cose del Calendario:
// 1. «Aggiorna» con dati non salvati (una finestra aperta: scheda commessa, Pianifica, Assegna, conferme…;
//    oppure Impostazioni toccate) prima avvisa «Hai dati non salvati: salvali prima.».
//    Avviso, non blocco: «Aggiorna lo stesso» ricarica (quello non salvato si perde).
// 2. L'altezza della fascia va in --ct-agg-h: barra comandi e finestre scendono sotto la fascia (css, v13).
var AGG = { lasciaPassare: false, w: null }
function datiNonSalvati() {
  if (!$('app') || $('app').hidden) return false          // login o schermata di blocco: niente da perdere
  if (_finestre.length) return true
  return ST.pagina === 'impostazioni' && H.impSporche
}
function avvisoAggiorna(tasto) {
  if (AGG.w && _finestre.indexOf(AGG.w) >= 0) return     // l'avviso è già aperto
  var w = AGG.w = apriFinestra('Nuova versione', { centro: true, piccola: true })
  w.corpo.innerHTML = '<p class="agg-avviso"><strong>Hai dati non salvati: salvali prima.</strong></p>' +
    '<p>Se aggiorni adesso, quello che non hai salvato si perde.</p>' +
    '<div class="riga-bottoni"><button type="button" class="primario" data-agg-torna>✍️ Torno a salvarli</button>' +
    '<button type="button" class="pericolo" data-agg-lo-stesso>🔄 Aggiorna lo stesso</button></div>'
  w.corpo.querySelector('[data-agg-torna]').addEventListener('click', function () { w.chiudi() })
  w.corpo.querySelector('[data-agg-lo-stesso]').addEventListener('click', function () {
    w.corpo.querySelectorAll('button').forEach(function (b) { b.disabled = true })
    w.corpo.querySelector('[data-agg-lo-stesso]').textContent = '🔄 Aggiorno…'
    AGG.lasciaPassare = true
    tasto.click()                                          // lo stesso tasto di aggiorna.js: questa volta passa
  })
  w.corpo.querySelector('[data-agg-torna]').focus()        // Invio = tornare a salvare, mai perdere i dati per sbaglio
}
// Fase di cattura su window: arriva prima del tasto di aggiorna.js. Senza dati non salvati non fa niente.
window.addEventListener('click', function (e) {
  var tasto = e.target && e.target.closest ? e.target.closest('#ct-aggiorna-tasto') : null
  if (!tasto) return
  if (AGG.lasciaPassare) { AGG.lasciaPassare = false; return }
  if (!datiNonSalvati()) return
  e.stopImmediatePropagation(); e.preventDefault()
  avvisoAggiorna(tasto)
}, true)
function misuraFasciaAgg() {
  var b = document.getElementById('ct-aggiorna')
  document.documentElement.style.setProperty('--ct-agg-h', (b ? b.offsetHeight : 0) + 'px')
}
if (window.MutationObserver && document.body) new MutationObserver(misuraFasciaAgg).observe(document.body, { childList: true })
window.addEventListener('resize', misuraFasciaAgg)

async function avvio() {
  // v6: la scritta del login segue sempre PL_CONFIG (nella v5 era rimasta «versione 4»)
  document.querySelectorAll('.piccola-versione').forEach(function (p) { p.textContent = 'versione ' + PL_CONFIG.VERSIONE })
  collegaBarra()
  D.sb.auth.onAuthStateChange(function (evento) {
    if (evento === 'SIGNED_OUT' && ST.dati) mostraLogin('Sessione chiusa: entra di nuovo.')
  })
  var s = await D.sessione()
  if (!s) { mostraLogin(); return }
  await entraNellApp()
}
if (!window.PL_SENZA_AVVIO) avvio()
