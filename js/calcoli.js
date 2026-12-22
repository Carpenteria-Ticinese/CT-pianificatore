/* ═══════════════════════════════════════════════════════════════════════════
   Calendario (pianificatore cantieri) — CALCOLI
   Solo funzioni pure: niente pagina (DOM), niente Supabase, niente rete.
   Le usa l'app nel browser (window.PLC) e le prove in tests/ con node.

   Convenzioni
   - Le date sono testi 'AAAA-MM-GG' (come arrivano da Supabase). I conti sulle
     date si fanno in UTC, così l'ora legale non sposta mai un giorno.
   - Le ore sono numeri (9, 4.5). Si lavora con ore, non con orari.
   - Una "persona" in un'assegnazione è persona_id (operai.id) oppure, se i nomi
     non sono ancora decisi, un segnaposto numerato (1, 2, 3) della commessa.
   ═══════════════════════════════════════════════════════════════════════════ */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory()
  else root.PLC = factory()
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict'

  // ── Date ──────────────────────────────────────────────────────────────────
  function aData(iso) {
    var p = String(iso).slice(0, 10).split('-')
    return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]))
  }
  function aIso(d) {
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' +
           String(d.getUTCDate()).padStart(2, '0')
  }
  function isoDa(anno, mese, giorno) { return aIso(new Date(Date.UTC(anno, mese - 1, giorno))) }
  function aggiungiGiorni(iso, n) { var d = aData(iso); d.setUTCDate(d.getUTCDate() + n); return aIso(d) }
  // 1 = lunedì … 7 = domenica
  function giornoSettimana(iso) { var g = aData(iso).getUTCDay(); return g === 0 ? 7 : g }
  function anno(iso) { return +String(iso).slice(0, 4) }
  function mese(iso) { return +String(iso).slice(5, 7) }
  function giorniNelMese(a, m) { return new Date(Date.UTC(a, m, 0)).getUTCDate() }
  function lunediDi(iso) { return aggiungiGiorni(iso, 1 - giornoSettimana(iso)) }
  function differenzaGiorni(da, a) { return Math.round((aData(a) - aData(da)) / 86400000) }
  // v11: il giorno è sempre quello svizzero, non quello del computer né UTC (mezzanotte a Zurigo).
  function oggiIso(d) {
    d = d || new Date()
    try {
      var v = {}
      new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit' })
        .formatToParts(d).forEach(function (x) { v[x.type] = x.value })
      return v.year + '-' + v.month + '-' + v.day
    } catch (_) { return isoDa(d.getFullYear(), d.getMonth() + 1, d.getDate()) }
  }

  var GIORNI_BREVI = ['', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom']
  var GIORNI_LUNGHI = ['', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica']
  var MESI = ['', 'gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio',
              'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre']

  // ── Numeri (formato svizzero) ─────────────────────────────────────────────
  // 1234.5 → "1'234.5"; al massimo `dec` decimali, senza zeri inutili.
  function fmtNum(n, dec) {
    if (n === null || n === undefined || isNaN(n)) return '–'
    if (dec === undefined) dec = 1
    var f = Math.pow(10, dec)
    var r = Math.round(Number(n) * f) / f
    var neg = r < 0; r = Math.abs(r)
    var parti = r.toFixed(dec).split('.')
    var intero = parti[0].replace(/\B(?=(\d{3})+(?!\d))/g, "'")
    var decimali = parti[1] ? parti[1].replace(/0+$/, '') : ''
    return (neg ? '−' : '') + intero + (decimali ? '.' + decimali : '')
  }
  function fmtOre(n) { return fmtNum(n, 2) + ' h' }
  function fmtGiorni(n) { return fmtNum(n, 1) + (Math.abs(n) === 1 ? ' giorno' : ' giorni') }
  function fmtGiorniLavorativi(n) { return fmtNum(n, 1) + (Math.abs(n) === 1 ? ' giorno lavorativo' : ' giorni lavorativi') }
  // "mar 12.01"
  function fmtGiorno(iso) {
    return GIORNI_BREVI[giornoSettimana(iso)] + ' ' + iso.slice(8, 10) + '.' + iso.slice(5, 7)
  }
  // "12.01.2027"
  function fmtDataAnno(iso) { return iso ? iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(0, 4) : '' }

  // Numero scritto a mano: accetta virgola e punto, apostrofi e spazi delle migliaia.
  // 22.12: «−» (meno tipografico, come lo scrive fmtNum) e «–» valgono come meno; «1,» (mentre si scrive) = 1.
  // Mai indovinare: «1.234,5», «12,5,0», «abc» → NaN.
  function leggiNumero(s) {
    if (typeof s === 'number') return s
    if (s === null || s === undefined) return NaN
    var t = String(s).trim().replace(/['’\s]/g, '').replace(/^[−–]/, '-').replace(',', '.')
    if (t === '' || !/^[-+]?(\d+\.?\d*|\.\d+)$/.test(t)) return NaN
    return Number(t)
  }
  // ── Campi numero: UNA funzione per leggere quello che una persona scrive (22.12.2026) ──
  // Perché: in Safari (iPhone/iPad) un campo type="number" con «12,50» dà 1250 o vuoto. Nel Calendario tutti i campi
  // sono type="text" con inputmode="decimal" (o "numeric" per gli interi) e la lettura la fa solo questa funzione.
  // opz: { ore: true (accetta anche «12:30»), intero: true (niente virgola: «1,5» NON diventa 2),
  //        vuoto: valore da dare al campo vuoto (es. null); senza «vuoto» il campo vuoto è un errore }
  // Restituisce { ok: true, valore, vuoto } oppure { ok: false, errore } (frase da mostrare vicino al campo).
  // Mai uno 0 o un numero arrotondato inventato: quello che non si legge è un errore.
  function leggiCampoNumero(testo, opz) {
    opz = opz || {}
    var t = testo === null || testo === undefined ? '' : String(testo).trim()
    if (t === '') return 'vuoto' in opz ? { ok: true, valore: opz.vuoto, vuoto: true } : { ok: false, errore: 'Scrivi un numero.' }
    var v = opz.ore ? leggiOre(t) : leggiNumero(t)
    if (!isFinite(v)) return { ok: false, errore: '«' + t + '» non è un numero. Scrivi per esempio ' + (opz.intero ? '2' : opz.ore ? '12,5 o 12:30' : '12,5') + '.' }
    if (opz.intero && Math.abs(v - Math.round(v)) > 1e-9) return { ok: false, errore: '«' + t + '»: qui solo numeri interi, senza virgola (per esempio 2).' }
    return { ok: true, valore: v }
  }
  // Ore: "12.5", "12,5", "12:30", "12 h"
  function leggiOre(s) {
    var t = String(s === null || s === undefined ? '' : s).trim().replace(/\s*(h|ore)$/i, '')
    var m = /^(\d+):(\d{1,2})$/.exec(t)
    if (m) {
      var min = +m[2]
      if (min >= 60) return NaN
      return +m[1] + min / 60
    }
    return leggiNumero(t)
  }

  // Arrotondamenti a mezze unità
  function perEccessoMezzo(x) { return x <= 0 ? 0 : Math.ceil(x * 2 - 1e-9) / 2 }
  function perDifettoMezzo(x) { return x <= 0 ? 0 : Math.floor(x * 2 + 1e-9) / 2 }
  function arrotonda5(min) { return Math.round(min / 5) * 5 }

  // ── Festivi Ticino ────────────────────────────────────────────────────────
  // Pasqua (calendario gregoriano, algoritmo anonimo di Meeus/Jones/Butcher)
  function pasqua(a) {
    var A = a % 19, b = Math.floor(a / 100), c = a % 100, d = Math.floor(b / 4), e = b % 4
    var f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3)
    var h = (19 * A + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4
    var l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((A + 11 * h + 22 * l) / 451)
    var mese = Math.floor((h + l - 7 * m + 114) / 31), giorno = ((h + l - 7 * m + 114) % 31) + 1
    return isoDa(a, mese, giorno)
  }
  // I 15 festivi del Ticino. Venerdì Santo NON c'è: in Ticino è lavorativo.
  function festiviTicino(a) {
    var p = pasqua(a)
    var l = [
      [isoDa(a, 1, 1), 'Capodanno'],
      [isoDa(a, 1, 6), 'Epifania'],
      [isoDa(a, 3, 19), 'San Giuseppe'],
      [aggiungiGiorni(p, 1), 'Lunedì di Pasqua'],
      [isoDa(a, 5, 1), 'Festa del lavoro'],
      [aggiungiGiorni(p, 39), 'Ascensione'],
      [aggiungiGiorni(p, 50), 'Lunedì di Pentecoste'],
      [aggiungiGiorni(p, 60), 'Corpus Domini'],
      [isoDa(a, 6, 29), 'SS. Pietro e Paolo'],
      [isoDa(a, 8, 1), 'Festa nazionale'],
      [isoDa(a, 8, 15), 'Assunzione'],
      [isoDa(a, 11, 1), 'Ognissanti'],
      [isoDa(a, 12, 8), 'Immacolata'],
      [isoDa(a, 12, 25), 'Natale'],
      [isoDa(a, 12, 26), 'Santo Stefano']
    ]
    return l.map(function (x) { return { data: x[0], nome: x[1] } })
      .sort(function (x, y) { return x.data < y.data ? -1 : 1 })
  }

  // Periodo inverno proposto: dal primo lunedì di novembre dell'anno all'ultimo
  // venerdì di marzo dell'anno dopo.
  function periodoInvernoProposto(a) {
    var inizio = isoDa(a, 11, 1)
    while (giornoSettimana(inizio) !== 1) inizio = aggiungiGiorni(inizio, 1)
    var fine = isoDa(a + 1, 3, 31)
    while (giornoSettimana(fine) !== 5) fine = aggiungiGiorni(fine, -1)
    return { anno: a, data_inizio: inizio, data_fine: fine }
  }

  // ── Calendario ────────────────────────────────────────────────────────────
  var IMPOSTAZIONI_BASE = {
    ore_estate_lungio: 9, ore_estate_ven: 8, ore_inverno_lungio: 8, ore_inverno_ven: 7,
    max_settimanale: 45, soglia_giornata_piena: 6, viaggio_incluso: true,
    fattore_ora_punta: 1.25, malattia_giorni_anno: 5, malattia_quota_inverno: 50,
    recupero_pioggia: 50, stazione_meteo: 'MAG', persone_medie: 3
  }

  // dati: { imp, periodiInverno:[{anno,data_inizio,data_fine}], festivi:[{data,nome,attivo}] (le
  //         righe salvate: valgono come interruttori), chiusure:[{dal,al,motivo}] }
  function creaCalendario(dati) {
    dati = dati || {}
    var imp = {}
    Object.keys(IMPOSTAZIONI_BASE).forEach(function (k) {
      var v = dati.imp && dati.imp[k]
      imp[k] = (v === null || v === undefined) ? IMPOSTAZIONI_BASE[k] : v
    })
    var periodi = {}
    ;(dati.periodiInverno || []).forEach(function (p) { periodi[p.anno] = p })
    var interruttori = {}
    ;(dati.festivi || []).forEach(function (f) { interruttori[f.data] = f })
    return {
      imp: imp, periodi: periodi, interruttori: interruttori,
      chiusure: (dati.chiusure || []).slice(), _festivi: {}
    }
  }
  function periodoInverno(cal, a) { return cal.periodi[a] || periodoInvernoProposto(a) }
  function eInverno(cal, iso) {
    var a = anno(iso)
    return [a - 1, a].some(function (x) {
      var p = periodoInverno(cal, x)
      return iso >= p.data_inizio && iso <= p.data_fine
    })
  }
  // Festivo di quel giorno, con l'interruttore salvato (default: attivo)
  function festivo(cal, iso) {
    var a = anno(iso)
    if (!cal._festivi[a]) {
      var m = {}
      festiviTicino(a).forEach(function (f) { m[f.data] = f })
      cal._festivi[a] = m
    }
    var f = cal._festivi[a][iso]
    if (!f) return null
    var s = cal.interruttori[iso]
    return { data: iso, nome: f.nome, attivo: s ? s.attivo !== false : true }
  }
  function festiviAnno(cal, a) {
    return festiviTicino(a).map(function (f) { return festivo(cal, f.data) })
  }
  function chiusuraDi(cal, iso) {
    for (var i = 0; i < cal.chiusure.length; i++) {
      var c = cal.chiusure[i]
      if (iso >= c.dal && iso <= c.al) return c
    }
    return null
  }
  // { lavorativo, tipo: null|'weekend'|'festivo'|'chiusura', etichetta }
  function infoGiorno(cal, iso) {
    var g = giornoSettimana(iso)
    if (g === 6) return { lavorativo: false, tipo: 'weekend', etichetta: 'Sabato' }
    if (g === 7) return { lavorativo: false, tipo: 'weekend', etichetta: 'Domenica' }
    var f = festivo(cal, iso)
    if (f && f.attivo) return { lavorativo: false, tipo: 'festivo', etichetta: 'Festivo · ' + f.nome }
    var c = chiusuraDi(cal, iso)
    if (c) return { lavorativo: false, tipo: 'chiusura', etichetta: 'Chiusura' + (c.motivo ? ' · ' + c.motivo : ''), chiusura: c }
    return { lavorativo: true, tipo: null, etichetta: '' }
  }
  function eLavorativo(cal, iso) { return infoGiorno(cal, iso).lavorativo }

  // Ore della giornata da calendario (estate/inverno, venerdì), senza riduzioni.
  function oreBase(cal, iso) {
    var inv = eInverno(cal, iso), ven = giornoSettimana(iso) === 5
    if (inv) return ven ? +cal.imp.ore_inverno_ven : +cal.imp.ore_inverno_lungio
    return ven ? +cal.imp.ore_estate_ven : +cal.imp.ore_estate_lungio
  }
  // Ore della giornata per una commessa: riduzione su lun-gio, regola del venerdì.
  function oreGiornataCommessa(cal, iso, commessa) {
    var rid = Number((commessa && commessa.riduzione_ore) || 0)
    var inv = eInverno(cal, iso)
    var lungio = (inv ? +cal.imp.ore_inverno_lungio : +cal.imp.ore_estate_lungio) - rid
    if (giornoSettimana(iso) !== 5) return Math.max(0, lungio)
    if (commessa && commessa.venerdi_regola === 'Uguale agli altri giorni') return Math.max(0, lungio)
    // "Un'ora in meno" (default): il venerdì del calendario, ridotto come gli altri giorni
    var ven = (inv ? +cal.imp.ore_inverno_ven : +cal.imp.ore_estate_ven) - rid
    return Math.max(0, ven)
  }
  // Ore di lavoro in cantiere per persona in quel giorno.
  // viaggioIncluso = true (default): il viaggio sta già nelle ore del preventivo, non si toglie.
  // false: si tolgono andata e ritorno; il risultato si arrotonda per difetto alla mezz'ora.
  function oreCantiere(cal, iso, commessa, viaggioIncluso) {
    if (!eLavorativo(cal, iso)) return 0
    var ore = oreGiornataCommessa(cal, iso, commessa)
    if (viaggioIncluso === undefined) viaggioIncluso = cal.imp.viaggio_incluso !== false
    if (!viaggioIncluso) {
      var v = Number((commessa && commessa.viaggio_min_andata) || 0)
      ore = perDifettoMezzo(ore - 2 * v / 60)
    }
    return Math.max(0, ore)
  }
  // Sposta di n giorni lavorativi (n anche negativo). n = 0: se il giorno non è
  // lavorativo, il primo lavorativo dopo.
  function spostaLavorativi(cal, iso, n) {
    var d = iso, passo = n < 0 ? -1 : 1, conta = Math.abs(n)
    if (n === 0) {
      var giri0 = 0
      while (!eLavorativo(cal, d) && giri0++ < 800) d = aggiungiGiorni(d, 1)
      return d
    }
    var giri = 0
    while (conta > 0 && giri++ < 5000) {
      d = aggiungiGiorni(d, passo)
      if (eLavorativo(cal, d)) conta--
    }
    return d
  }
  // Giorni lavorativi in [da, a] compresi
  function giorniLavorativiFra(cal, da, a) {
    var n = 0
    for (var d = da; d <= a; d = aggiungiGiorni(d, 1)) if (eLavorativo(cal, d)) n++
    return n
  }

  // ── Persone e assenze ─────────────────────────────────────────────────────
  function chiavePersona(a) {
    return a.persona_id ? 'p:' + a.persona_id : 's:' + a.commessa_id + ':' + a.segnaposto
  }
  function assenzaDi(assenze, personaId, iso) {
    if (!personaId) return null
    for (var i = 0; i < (assenze || []).length; i++) {
      var x = assenze[i]
      if (x.persona_id === personaId && iso >= x.dal && iso <= x.al) return x
    }
    return null
  }

  // (v4: il vecchio «Incolla dal foglio» è stato tolto: ora c'è «Carica offerta Excel», js/offerta_ore.js)

  // ── Riempi automaticamente ────────────────────────────────────────────────
  // Divide `resto` ore fra n persone in passi da mezz'ora, il più equo possibile.
  function dividiInMezzore(resto, n) {
    var unita = Math.floor(resto * 2 + 1e-9)
    var frazione = Math.round((resto - unita / 2) * 1000) / 1000
    var base = Math.floor(unita / n), extra = unita % n
    var out = []
    for (var i = 0; i < n; i++) out.push((base + (i < extra ? 1 : 0)) / 2)
    out[0] += frazione
    return out
  }
  // p: { oreTotali, dataInizio, persone:[{persona_id}|{segnaposto}], cal, commessa,
  //      assenze, viaggioIncluso, altreAssegnazioni (per la posizione nel giorno) }
  // Crea le assegnazioni giorno per giorno, saltando giorni non lavorativi e
  // assenze, finché le ore sono coperte. Le ore dell'ultimo giorno si dividono
  // in parti uguali fra le persone presenti.
  function riempiAutomatico(p) {
    var resto = Number(p.oreTotali) || 0
    var out = []
    var occupate = {}
    ;(p.altreAssegnazioni || []).forEach(function (a) {
      if (!a.persona_id) return
      var k = a.persona_id + '|' + a.data
      occupate[k] = Math.max(occupate[k] || 0, a.posizione || 1)
    })
    if (resto <= 0 || !p.persone || !p.persone.length) return { assegnazioni: out, fine: null, oreNonCoperte: Math.max(0, resto) }
    var d = p.dataInizio, giri = 0
    while (resto > 1e-9 && giri++ < 800) {
      var cap = oreCantiere(p.cal, d, p.commessa, p.viaggioIncluso)
      if (cap > 0) {
        var presenti = p.persone.filter(function (x) { return !assenzaDi(p.assenze, x.persona_id, d) })
        if (presenti.length) {
          var quote
          if (resto >= cap * presenti.length - 1e-9) quote = presenti.map(function () { return cap })
          else quote = dividiInMezzore(resto, presenti.length)
          presenti.forEach(function (x, i) {
            var ore = Math.min(cap, quote[i])
            if (ore <= 0) return
            var pos = x.persona_id ? (occupate[x.persona_id + '|' + d] || 0) + 1 : 1
            out.push({
              data: d, persona_id: x.persona_id || null, segnaposto: x.persona_id ? null : (x.segnaposto || null),
              commessa_id: p.commessa && p.commessa.id, ore: Math.round(ore * 1000) / 1000, posizione: pos
            })
            resto -= ore
          })
        }
      }
      d = aggiungiGiorni(d, 1)
    }
    var fine = out.length ? out[out.length - 1].data : null
    return { assegnazioni: out, fine: fine, oreNonCoperte: Math.max(0, Math.round(resto * 1000) / 1000) }
  }

  // ── Riepilogo di una commessa (la durata si legge dalle assegnazioni) ────
  function sommaOre(l) { return Math.round(l.reduce(function (s, x) { return s + Number(x.ore || 0) }, 0) * 1000) / 1000 }

  // assTutte: tutte le assegnazioni (servono per le ore libere dell'ultimo giorno:
  // se una persona ha già un'altra commessa quel giorno, quelle ore non sono libere)
  // v7 (PL_03): capitoli con esterno = true sono ore degli Esterni (gruppo «👷 Esterni»): fuori dalle
  // ore della squadra (preventivo, Riempi, Ricalcola, margini, avvisi). esterni = insiemeEsterni(operai):
  // se c'è, le assegnazioni degli Esterni contano SOLO contro i capitoli Esterni (r.esterni) e non entrano
  // nei numeri della squadra (ore pianificate, giorni-persona del viaggio, ultimo giorno, date).
  // Senza `esterni` le assegnazioni contano tutte per la squadra (come fino alla v6).
  function riepilogoCommessa(commessa, capitoli, assTutte, cal, viaggioIncluso, esterni) {
    var tutti = (capitoli || []).filter(function (c) { return c.commessa_id === commessa.id || c.commessa_id === undefined })
    var caps = capitoliSquadra(tutti), capsE = capitoliEsterni(tutti)
    var assC = (assTutte || []).filter(function (a) { return a.commessa_id === commessa.id })
    var ass = senzaEsterni(assC, esterni)
    var assE = soloEsterni(assC, esterni)
    var orePrev = sommaOre(caps)
    var oreAperto = sommaOre(caps.filter(function (c) { return c.ubicazione !== 'Al coperto' }))
    var oreAss = sommaOre(ass)
    var date = Array.from(new Set(ass.map(function (a) { return a.data }))).sort()
    var dateTutte = Array.from(new Set(assC.map(function (a) { return a.data }))).sort()
    var giorniPersona = new Set(ass.map(function (a) { return a.data + '|' + chiavePersona(a) })).size
    var dateE = Array.from(new Set(assE.map(function (a) { return a.data }))).sort()
    var orePrevE = sommaOre(capsE), oreAssE = sommaOre(assE)
    var r = {
      orePreventivo: orePrev, oreAssegnate: oreAss,
      residue: Math.round((orePrev - oreAss) * 1000) / 1000,
      quotaAperto: orePrev > 0 ? oreAperto / orePrev : 0,
      inizio: date[0] || null, fine: date[date.length - 1] || null,
      date: date, giorni: date.length, giorniPersona: giorniPersona, ultimoGiorno: null,
      // tutta la commessa (squadra + Esterni): per ordinare le righe e per «nessuno in cantiere»
      dateTutte: dateTutte, inizioTutte: dateTutte[0] || null, fineTutte: dateTutte[dateTutte.length - 1] || null,
      nCapitoliSquadra: caps.length,
      esterni: {
        nCapitoli: capsE.length, orePreventivo: orePrevE, oreAssegnate: oreAssE,
        residue: Math.round((orePrevE - oreAssE) * 1000) / 1000,
        inizio: dateE[0] || null, fine: dateE[dateE.length - 1] || null, giorni: dateE.length
      }
    }
    // Di cui viaggio: ogni giorno-persona è un viaggio di andata e ritorno
    var v = Number(commessa.viaggio_min_andata || 0)
    r.oreViaggio = Math.round(giorniPersona * 2 * v / 60 * 100) / 100
    r.oreInCantiere = Math.round((orePrev - r.oreViaggio) * 100) / 100
    r.pctViaggio = orePrev > 0 ? r.oreViaggio / orePrev * 100 : 0

    if (r.fine) {
      var g = r.fine
      var cap = oreCantiere(cal, g, commessa, viaggioIncluso)
      var perPersona = {}
      ass.filter(function (a) { return a.data === g }).forEach(function (a) {
        var k = chiavePersona(a)
        if (!perPersona[k]) perPersona[k] = { chiave: k, persona_id: a.persona_id || null, segnaposto: a.segnaposto || null, lavoro: 0, altro: 0 }
        perPersona[k].lavoro += Number(a.ore)
      })
      Object.keys(perPersona).forEach(function (k) {
        var pp = perPersona[k]
        if (pp.persona_id) {
          pp.altro = sommaOre((assTutte || []).filter(function (a) {
            return a.persona_id === pp.persona_id && a.data === g && a.commessa_id !== commessa.id
          }))
        }
        pp.capacita = cap
        pp.libere = Math.max(0, Math.round((cap - pp.lavoro - pp.altro) * 1000) / 1000)
      })
      var lista = Object.keys(perPersona).map(function (k) { return perPersona[k] })
      r.ultimoGiorno = {
        data: g, capacita: cap, persone: lista,
        oreLavoro: sommaOre(lista.map(function (x) { return { ore: x.lavoro } })),
        oreLibere: sommaOre(lista.map(function (x) { return { ore: x.libere } }))
      }
    }
    return r
  }

  // ── Margine pioggia ───────────────────────────────────────────────────────
  // meteo: { 1: giorni con pioggia ≥ 1 mm, …, 12: … } (valori normali della stazione)
  function nomiPeriodo(mesiOrdinati) {
    if (mesiOrdinati.length === 1) return 'A ' + MESI[mesiOrdinati[0]]
    return 'Fra ' + MESI[mesiOrdinati[0]] + ' e ' + MESI[mesiOrdinati[mesiOrdinati.length - 1]]
  }
  function articoloPct(n) {
    var s = String(Math.round(n))
    return (s === '1' || s === '11' || s.charAt(0) === '8') ? 'l\'' : 'il '
  }
  function marginePioggia(p) {
    // p: { date:[iso giorni di lavoro], meteo, recupero (%), quotaAperto (0-1), stazione }
    if (!p.quotaAperto || p.quotaAperto <= 0) return { nessuno: true, motivo: 'Tutto il lavoro è al coperto: nessun margine per la pioggia.' }
    var meteo = p.meteo || {}
    if (!Object.keys(meteo).length) return { mancanoDati: true, motivo: 'Dati pioggia mancanti: margine non calcolabile.' }
    var date = Array.from(new Set(p.date || [])).sort()
    if (!date.length) return { nessuno: true, motivo: 'Nessun giorno pianificato: margine non calcolabile.' }
    var attesi = 0, mesiVisti = []
    for (var i = 0; i < date.length; i++) {
      var a = anno(date[i]), m = mese(date[i])
      if (meteo[m] === undefined || meteo[m] === null) return { mancanoDati: true, motivo: 'Dati pioggia mancanti per ' + MESI[m] + '.' }
      attesi += Number(meteo[m]) / giorniNelMese(a, m)
      var chiaveMese = a * 100 + m
      if (mesiVisti.indexOf(chiaveMese) < 0) mesiVisti.push(chiaveMese)
    }
    var recupero = (p.recupero === undefined ? 50 : Number(p.recupero)) / 100
    var grezzo = attesi * (1 - recupero) * p.quotaAperto
    var giorni = perEccessoMezzo(grezzo)
    var pctAperto = Math.round(p.quotaAperto * 100)
    var testoRecupero = Math.round(recupero * 100) === 50 ? 'metà si recupera'
      : Math.round(recupero * 100) === 0 ? 'non se ne recupera niente'
      : 'se ne recupera ' + articoloPct(recupero * 100) + Math.round(recupero * 100) + '%'
    var motivo = nomiPeriodo(mesiVisti.map(function (x) { return x % 100 })) + ' a ' + (p.stazione || 'Magadino') +
      ' piove in media ' + fmtNum(attesi, 1) + ' giorni lavorativi; ' + testoRecupero + '; ' +
      articoloPct(pctAperto) + pctAperto + '% del lavoro è all\'aperto → ' + fmtGiorni(giorni)
    return { giorni: giorni, attesi: attesi, grezzo: grezzo, motivo: motivo }
  }

  // ── Margine malattia ──────────────────────────────────────────────────────
  var MESI_INVERNO_MALATTIA = [11, 12, 1, 2]
  // Giorni di malattia attesi in un mese, per una persona
  function malattiaMese(m, giorniAnno, quotaInverno) {
    var q = (quotaInverno === undefined ? 50 : quotaInverno) / 100
    if (MESI_INVERNO_MALATTIA.indexOf(m) >= 0) return giorniAnno * q / 4
    return giorniAnno * (1 - q) / 8
  }
  // Giorni lavorativi del mese per il tasso giornaliero: lun-ven meno i festivi attivi
  // (le chiusure aziendali non contano: non sono giorni in cui ci si ammala di meno).
  function giorniLavorativiMese(cal, a, m) {
    var n = 0
    for (var g = 1; g <= giorniNelMese(a, m); g++) {
      var iso = isoDa(a, m, g), gs = giornoSettimana(iso)
      if (gs >= 6) continue
      var f = festivo(cal, iso)
      if (f && f.attivo) continue
      n++
    }
    return n
  }
  // p: { assegnazioni (della commessa), cal, giorniAnno, quotaInverno, esterni }
  // v6: i giorni degli Esterni (esterni = insiemeEsterni) non contano: si ammalano
  // per la loro ditta, non per noi.
  function margineMalattia(p) {
    var tutte = p.assegnazioni || []
    var ass = senzaEsterni(tutte, p.esterni)
    if (!ass.length && tutte.length) return { nessuno: true, soloEsterni: true, motivo: 'Pianificati solo Esterni: il margine malattia conta solo i Dipendenti.' }
    var gp = {}
    ass.forEach(function (a) { gp[a.data + '|' + chiavePersona(a)] = a.data })
    var giorniPersona = Object.keys(gp).map(function (k) { return gp[k] })
    if (!giorniPersona.length) return { nessuno: true, motivo: 'Nessun giorno pianificato: margine non calcolabile.' }
    var giorniAnno = p.giorniAnno === undefined ? 5 : Number(p.giorniAnno)
    var attesi = 0
    giorniPersona.forEach(function (d) {
      var a = anno(d), m = mese(d)
      var wd = giorniLavorativiMese(p.cal, a, m)
      if (wd > 0) attesi += malattiaMese(m, giorniAnno, p.quotaInverno) / wd
    })
    var date = Array.from(new Set(giorniPersona)).sort()
    var personeMedie = giorniPersona.length / date.length
    var grezzo = attesi / personeMedie
    var giorni = perEccessoMezzo(grezzo)
    var mesi = []
    date.forEach(function (d) { var k = anno(d) * 100 + mese(d); if (mesi.indexOf(k) < 0) mesi.push(k) })
    var pm = Math.round(personeMedie * 10) / 10
    var motivo = nomiPeriodo(mesi.map(function (x) { return x % 100 })) + ', con ' + fmtNum(pm, 1) +
      (pm === 1 ? ' persona' : ' persone') + ' per ' + date.length + (date.length === 1 ? ' giorno' : ' giorni') +
      ', la media dice ' + fmtGiorni(giorni) + ' di assenza. Il rischio vero è un\'assenza di una settimana: tieni una riparazione pronta'
    return { giorni: giorni, attesiGiorniPersona: attesi, personeMedie: personeMedie, grezzo: grezzo, motivo: motivo }
  }
  // Riquadro Squadra: giorni di malattia attesi per mese per una squadra di n persone
  function squadraMalattia(n, giorniAnno, quotaInverno) {
    var out = []
    for (var m = 1; m <= 12; m++) out.push({ mese: m, nome: MESI[m], giorni: n * malattiaMese(m, giorniAnno, quotaInverno) })
    return out
  }

  // ── Piani di modifica (l'app li applica dopo conferma) ────────────────────
  // Ogni piano restituisce la NUOVA lista di assegnazioni della commessa.
  function copia(a, cambi) {
    var o = {}
    Object.keys(a).forEach(function (k) { if (k !== 'id' && k !== 'created_at' && k !== 'updated_at') o[k] = a[k] })
    Object.keys(cambi || {}).forEach(function (k) { o[k] = cambi[k] })
    return o
  }
  // Rimette i giorni della commessa in fila da `primoNuovo`, tenendo l'ordine e
  // le pause: fra due giorni vecchi ci sono k giorni lavorativi (almeno 1), fra i
  // nuovi altrettanti. Due giorni diversi non finiscono mai sulla stessa data,
  // nemmeno se uno era su un giorno non lavorativo.
  function rimappa(assCommessa, primoNuovo, cal) {
    var date = Array.from(new Set(assCommessa.map(function (a) { return a.data }))).sort()
    var mappa = {}
    if (!date.length) return []
    mappa[date[0]] = spostaLavorativi(cal, primoNuovo, 0)
    for (var i = 1; i < date.length; i++) {
      var k = Math.max(1, giorniLavorativiFra(cal, aggiungiGiorni(date[i - 1], 1), date[i]))
      mappa[date[i]] = spostaLavorativi(cal, mappa[date[i - 1]], k)
    }
    return assCommessa.map(function (a) { return copia(a, { data: mappa[a.data] }) })
  }
  // Sposta di n giorni lavorativi (salta weekend, festivi, chiusure)
  function pianoSposta(assCommessa, n, cal) {
    if (!assCommessa.length) return []
    var primo = assCommessa.map(function (a) { return a.data }).sort()[0]
    var base = eLavorativo(cal, primo) ? primo : spostaLavorativi(cal, primo, 0)
    return rimappa(assCommessa, spostaLavorativi(cal, base, n), cal)
  }
  // Avviso 6, scelta 1: tutta la commessa riparte dopo la chiusura
  function pianoSpostaDopoChiusura(assCommessa, chiusura, cal) {
    if (!assCommessa.length) return []
    var date = assCommessa.map(function (a) { return a.data }).sort()
    var primo = date[0]
    var obiettivo = spostaLavorativi(cal, aggiungiGiorni(chiusura.al, 1), 0)
    if (primo >= obiettivo) return assCommessa.map(function (a) { return copia(a) })
    return rimappa(assCommessa, obiettivo, cal)
  }
  // v9 · riepilogo di uno spostamento di tutta la commessa (squadra ED Esterni si muovono insieme, stesso scarto:
  // l'ordine fra le fasi non cambia, nessun riconoscimento per nome). prima[i] e dopo[i] sono la stessa riga.
  // p: { prima, dopo, esterni (insiemeEsterni), assTutte (tutte le assegnazioni), commessaId }
  // → { persone:[{chiave, persona_id, esterno, dalPrima, alPrima, dalDopo, alDopo, righe, ore}],
  //     conflitti:[{persona_id, data, oreAltre, oreQui}] } : conflitti = giorni in cui un ESTERNO, dopo lo
  //     spostamento, ha già lavoro su altre commesse (niente si sovrascrive: lo dice la finestra).
  function riepilogoSpostamento(p) {
    var prima = p.prima || [], dopo = p.dopo || [], es = p.esterni || {}
    var per = {}, ordine = [], altre = {}, qui = {}, conf = []
    ;(p.assTutte || []).forEach(function (a) {
      if (!a.persona_id || !es[a.persona_id] || a.commessa_id === p.commessaId) return
      var k = a.persona_id + '|' + a.data
      altre[k] = (altre[k] || 0) + Number(a.ore || 0)
    })
    prima.forEach(function (a, i) {
      var d = dopo[i]
      if (!d) return
      var k = chiavePersona(a), x = per[k]
      if (!x) {
        x = per[k] = { chiave: k, persona_id: a.persona_id || null, esterno: !!(a.persona_id && es[a.persona_id]), dalPrima: a.data, alPrima: a.data, dalDopo: d.data, alDopo: d.data, righe: 0, ore: 0 }
        ordine.push(k)
      }
      x.righe++; x.ore += Number(a.ore || 0)
      if (a.data < x.dalPrima) x.dalPrima = a.data
      if (a.data > x.alPrima) x.alPrima = a.data
      if (d.data < x.dalDopo) x.dalDopo = d.data
      if (d.data > x.alDopo) x.alDopo = d.data
      if (x.esterno) { var kk = a.persona_id + '|' + d.data; qui[kk] = (qui[kk] || 0) + Number(a.ore || 0) }
    })
    Object.keys(qui).forEach(function (kk) {
      if (altre[kk] > 0) { var q = kk.split('|'); conf.push({ persona_id: q[0], data: q[1], oreAltre: Math.round(altre[kk] * 1000) / 1000, oreQui: Math.round(qui[kk] * 1000) / 1000 }) }
    })
    conf.sort(function (a, b) { return a.data < b.data ? -1 : a.data > b.data ? 1 : 0 })
    return { persone: ordine.map(function (k) { per[k].ore = Math.round(per[k].ore * 1000) / 1000; return per[k] }), conflitti: conf }
  }
  // Avviso 6, scelta 2: quel che sta prima resta; i giorni dentro la chiusura
  // vanno subito dopo, e tutto quello che segue scala degli stessi giorni.
  function pianoInterrompi(assCommessa, chiusura, cal) {
    var dentro = Array.from(new Set(assCommessa.filter(function (a) {
      return a.data >= chiusura.dal && a.data <= chiusura.al
    }).map(function (a) { return a.data }))).sort()
    var m = dentro.length
    var ripresa = spostaLavorativi(cal, aggiungiGiorni(chiusura.al, 1), 0)
    return assCommessa.map(function (a) {
      if (a.data < chiusura.dal) return copia(a)
      if (a.data <= chiusura.al) return copia(a, { data: spostaLavorativi(cal, ripresa, dentro.indexOf(a.data)) })
      return copia(a, { data: m ? spostaLavorativi(cal, a.data, m) : a.data })
    })
  }
  // Avviso 6, scelta 3: chi è scelto lavora durante la chiusura (ferie da
  // recuperare). Le ore lavorate in chiusura si tolgono dalla fine della commessa.
  function pianoLavoraDurante(p) {
    // p: { assCommessa, chiusura, personeScelte:[persona_id], cal, commessa, viaggioIncluso, assenze, esterni }
    // In chiusura si lavora solo per le ore che mancano dopo quello che si fa prima.
    var ch = p.chiusura
    var fuori = p.assCommessa.filter(function (a) { return a.data < ch.dal || a.data > ch.al }).map(function (a) { return copia(a) })
    var tolte = sommaOre(p.assCommessa.filter(function (a) { return a.data >= ch.dal && a.data <= ch.al }))
    var mancano = sommaOre(p.assCommessa) - sommaOre(p.assCommessa.filter(function (a) { return a.data < ch.dal }))
    var date = p.assCommessa.map(function (a) { return a.data }).sort()
    var inizio = date[0] > ch.dal ? date[0] : ch.dal
    var nuove = []
    for (var d = inizio; d <= ch.al && mancano > 1e-9; d = aggiungiGiorni(d, 1)) {
      var gs = giornoSettimana(d)
      if (gs >= 6) continue
      var f = festivo(p.cal, d)
      if (f && f.attivo) continue
      var oreGiorno = oreGiornataCommessa(p.cal, d, p.commessa)
      if (p.viaggioIncluso === false) oreGiorno = perDifettoMezzo(oreGiorno - 2 * Number(p.commessa.viaggio_min_andata || 0) / 60)
      if (oreGiorno <= 0) continue
      var presenti = p.personeScelte.filter(function (pid) { return !assenzaDi(p.assenze, pid, d) })
      if (!presenti.length) continue
      var quote = mancano >= oreGiorno * presenti.length - 1e-9
        ? presenti.map(function () { return oreGiorno }) : dividiInMezzore(mancano, presenti.length)
      presenti.forEach(function (pid, i) {
        var ore = Math.min(oreGiorno, quote[i])
        if (ore <= 0) return
        nuove.push({ data: d, persona_id: pid, segnaposto: null, commessa_id: p.commessa.id, ore: ore, posizione: 1, nota: 'ferie da recuperare' })
        mancano -= ore
      })
    }
    var aggiunte = sommaOre(nuove)
    var delta = Math.round((aggiunte - tolte) * 1000) / 1000
    var lista = fuori.concat(nuove).sort(function (x, y) { return x.data < y.data ? -1 : x.data > y.data ? 1 : 0 })
    if (delta > 0) {
      // si toglie dalla fine
      for (var i = lista.length - 1; i >= 0 && delta > 1e-9; i--) {
        if (lista[i].nota === 'ferie da recuperare') continue
        var t = Math.min(delta, Number(lista[i].ore))
        lista[i].ore = Math.round((Number(lista[i].ore) - t) * 1000) / 1000
        delta -= t
      }
      lista = lista.filter(function (a) { return a.ore > 1e-9 })
    } else if (delta < 0) {
      // mancano ore: si aggiungono dopo la fine, con le persone dell'ultimo giorno
      var fine = lista.length ? lista[lista.length - 1].data : ch.al
      var ultime = lista.filter(function (a) { return a.data === fine })
      // v6: gli Esterni non entrano nel riempimento automatico (p.esterni)
      var persone = senzaEsterni(ultime, p.esterni).map(function (a) { return a.persona_id ? { persona_id: a.persona_id } : { segnaposto: a.segnaposto } })
      if (!persone.length) persone = p.personeScelte.map(function (pid) { return { persona_id: pid } })
      var r = riempiAutomatico({ oreTotali: -delta, dataInizio: aggiungiGiorni(fine, 1), persone: persone, cal: p.cal, commessa: p.commessa, assenze: p.assenze, viaggioIncluso: p.viaggioIncluso })
      lista = lista.concat(r.assegnazioni)
    }
    return lista
  }
  // "Finito il …" prima del previsto: si liberano le assegnazioni dopo quella data
  function pianoFinitoIl(assCommessa, finitoIl) {
    return {
      restano: assCommessa.filter(function (a) { return a.data <= finitoIl }),
      liberate: assCommessa.filter(function (a) { return a.data > finitoIl })
    }
  }

  // Chiusure che toccano il periodo [dal, al]
  function chiusureNelPeriodo(cal, dal, al) {
    if (!dal || !al) return []
    return cal.chiusure.filter(function (ch) { return ch.dal <= al && ch.al >= dal })
      .sort(function (x, y) { return x.dal < y.dal ? -1 : 1 })
  }
  // «Riempi automaticamente» quando il periodo attraversa una chiusura.
  // scelta: 'sposta_dopo' | 'interrompi' | 'lavora_durante' (con personeScelte)
  // p: gli stessi parametri di riempiAutomatico
  function riempiConChiusura(p, chiusura, scelta, personeScelte) {
    if (scelta === 'sposta_dopo') {
      var q = {}
      Object.keys(p).forEach(function (k) { q[k] = p[k] })
      q.dataInizio = spostaLavorativi(p.cal, aggiungiGiorni(chiusura.al, 1), 0)
      return riempiAutomatico(q)
    }
    var base = riempiAutomatico(p)          // salta già la chiusura: è «interrompi e riprendi»
    if (scelta !== 'lavora_durante') return base
    var lista = pianoLavoraDurante({ assCommessa: base.assegnazioni, chiusura: chiusura, personeScelte: personeScelte || [], cal: p.cal,
      commessa: p.commessa, viaggioIncluso: p.viaggioIncluso, assenze: p.assenze })
    var date = lista.map(function (a) { return a.data }).sort()
    return { assegnazioni: lista, fine: date[date.length - 1] || null, oreNonCoperte: base.oreNonCoperte }
  }
  // Lo spostamento ha portato almeno un giorno dall'estate all'inverno (o viceversa)?
  // vecchie e nuove nello stesso ordine (i piani di spostamento lo mantengono).
  function cambiaPeriodo(vecchie, nuove, cal) {
    for (var i = 0; i < Math.min(vecchie.length, nuove.length); i++) {
      if (eInverno(cal, vecchie[i].data) !== eInverno(cal, nuove[i].data)) return true
    }
    return false
  }
  // «Ricalcola con le ore del nuovo periodo»: rifà Riempi con le stesse persone
  // (in ordine di comparsa) e la data d'inizio di adesso. Le modifiche a mano si perdono.
  // v6: le righe degli Esterni (p.esterni) restano com'erano (sono messe a mano); Riempi usa solo gli altri.
  // v7: p.oreTotali sono le ore della SQUADRA (capitoli non esterni): le ore degli Esterni contano contro i
  // capitoli Esterni e NON si tolgono più da quelle da coprire (i Dipendenti non coprono ore esterne, e
  // gli Esterni non coprono ore della squadra).
  function pianoRicalcola(assCommessa, p) {
    if (p.esterni) {
      var est = assCommessa.filter(function (a) { return a.persona_id && p.esterni[a.persona_id] })
      if (est.length) {
        var altre = senzaEsterni(assCommessa, p.esterni)
        var tenute = est.map(function (a) { return copia(a) })
        var q = {}
        Object.keys(p).forEach(function (k) { q[k] = p[k] })
        q.esterni = null
        q.oreTotali = Math.max(0, Math.round(Number(p.oreTotali) * 1000) / 1000)
        if (!altre.length) return { assegnazioni: tenute, fine: tenute.map(function (a) { return a.data }).sort().pop() || null, oreNonCoperte: q.oreTotali, soloEsterni: true }
        var r = pianoRicalcola(altre, q)
        var tutte = tenute.concat(r.assegnazioni)
        var dd = tutte.map(function (a) { return a.data }).sort()
        return { assegnazioni: tutte, fine: dd[dd.length - 1] || null, oreNonCoperte: r.oreNonCoperte }
      }
    }
    var ordinate = assCommessa.slice().sort(function (x, y) { return x.data < y.data ? -1 : x.data > y.data ? 1 : (x.posizione || 1) - (y.posizione || 1) })
    var viste = {}, persone = []
    ordinate.forEach(function (a) {
      var k = a.persona_id ? 'p:' + a.persona_id : 's:' + a.segnaposto
      if (viste[k]) return
      viste[k] = 1
      persone.push(a.persona_id ? { persona_id: a.persona_id } : { segnaposto: a.segnaposto })
    })
    if (!ordinate.length) return { assegnazioni: [], fine: null, oreNonCoperte: p.oreTotali }
    return riempiAutomatico({ oreTotali: p.oreTotali, dataInizio: ordinate[0].data, persone: persone, cal: p.cal, commessa: p.commessa,
      assenze: p.assenze, viaggioIncluso: p.viaggioIncluso, altreAssegnazioni: p.altreAssegnazioni })
  }

  // v19 · CODICE DA RICOPIARE per OGNI «Togli»: piano, assegnazione, assenza, chiusura, capitolo (Umberto 28.11.2026:
  // niente password, al posto della sola conferma un codice brevissimo; Direttore 28.11 p.3: una regola sola). Caratteri che non si confondono con gli occhiali:
  // niente 0/O, 1/I/L, e neanche 2/Z, 5/S, 8/B, 6/G, U/V, Q.
  var CARATTERI_CODICE = 'ACDEFHJKMNPRTWXY34679'
  // caso: funzione che dà un numero in [0, 1) (di base crypto del browser, se c'è); diversoDa: il codice di prima,
  // il nuovo non è mai uguale (codice nuovo a ogni apertura).
  function codiceTogli(caso, diversoDa) {
    caso = caso || casoSicuro
    var s = ''
    for (var t = 0; t < 20; t++) {
      s = ''
      for (var i = 0; i < 4; i++) s += CARATTERI_CODICE.charAt(Math.min(CARATTERI_CODICE.length - 1, Math.floor(caso() * CARATTERI_CODICE.length)))
      if (s !== diversoDa) return s
    }
    // il caso ripete sempre: si cambia l'ultimo carattere
    var k = (CARATTERI_CODICE.indexOf(s.charAt(3)) + 1) % CARATTERI_CODICE.length
    return s.slice(0, 3) + CARATTERI_CODICE.charAt(k)
  }
  function casoSicuro() {
    var c = (typeof crypto !== 'undefined' && crypto && crypto.getRandomValues) ? crypto : null
    if (c) { var a = new Uint32Array(1); c.getRandomValues(a); return a[0] / 4294967296 }
    return Math.random()
  }
  // scritto contro codice: spazi e minuscole non contano. Codice vuoto non vale mai.
  function codiceGiusto(scritto, codice) {
    if (!codice) return false
    return String(scritto == null ? '' : scritto).replace(/\s+/g, '').toUpperCase() === String(codice).toUpperCase()
  }

  // «Elimina commessa»: solo in Bozza. Dice cosa sparisce.
  function eliminazioneCommessa(c, capitoli, assegnazioni, previste) {
    if (!c || !c.id || c.stato !== 'Bozza' || c.interna) return { permessa: false, testo: 'Si elimina solo una commessa in stato Bozza. Le altre si mettono «Finito».' }
    var nc = (capitoli || []).filter(function (x) { return x.commessa_id === c.id }).length
    var na = (assegnazioni || []).filter(function (x) { return x.commessa_id === c.id }).length
    var np = (previste || []).filter(function (x) { return x.commessa_id === c.id }).length
    var cosa = nc + (nc === 1 ? ' capitolo' : ' capitoli') + ' e ' + na + (na === 1 ? ' assegnazione' : ' assegnazioni') + (np ? ' (e ' + np + ' righe del «previsto»)' : '')
    return {
      permessa: true, capitoli: nc, assegnazioni: na, previste: np,
      // collegata ad Anagrafiche: sparisce solo il piano, la commessa resta
      testo: c.collegata
        ? 'Togliere dal Calendario il piano di ' + c.numero + ' ' + c.nome + '? Spariscono ' + cosa + ' del piano. La commessa resta in Anagrafiche. Il piano non si può recuperare.'
        : 'Eliminare ' + c.numero + ' ' + c.nome + '? Spariscono anche ' + cosa + '. Non si può tornare indietro.'
    }
  }
  // Riparazione: il campo «Ore stimate» tiene un capitolo unico «Riparazione».
  // Restituisce { azione: 'nessuna'|'inserisci'|'aggiorna'|'bloccata', id, ore, motivo }
  function capitoloRiparazione(capitoliCommessa, ore) {
    var caps = capitoliCommessa || []
    var unico = caps.length === 1 && caps[0].nome === 'Riparazione' ? caps[0] : null
    if (caps.length && !unico) return { azione: 'bloccata', motivo: 'Questa riparazione ha già ' + caps.length + ' capitoli: le ore stimate sono la loro somma (' + fmtOre(sommaOre(caps)) + ').' }
    if (ore === null || ore === undefined || ore === '' || isNaN(ore)) return { azione: 'nessuna' }
    if (!(ore > 0)) return { azione: 'bloccata', motivo: 'Ore stimate: più di 0.' }
    ore = Math.round(ore * 100) / 100
    if (!unico) return { azione: 'inserisci', ore: ore }
    if (Math.abs(Number(unico.ore) - ore) < 1e-9) return { azione: 'nessuna' }
    return { azione: 'aggiorna', id: unico.id, ore: ore }
  }

  // ── Poche ore residue (avviso 9) ──────────────────────────────────────────
  // Opzione A: il giorno in più (com'è). Opzione B, eccezione: allungare di +1 h
  // gli ultimi lun-gio pieni e togliere il giorno corto.
  function settimanaMassima(assTutte, personaId, lunedi, cal, commesse, viaggioIncluso) {
    var tot = 0
    for (var i = 0; i < 7; i++) tot += caricoGiorno(assTutte, personaId, aggiungiGiorni(lunedi, i), commesse, viaggioIncluso)
    return tot
  }
  function caricoGiorno(assTutte, personaId, iso, commesse, viaggioIncluso) {
    var l = assTutte.filter(function (a) { return a.persona_id === personaId && a.data === iso })
    var ore = sommaOre(l)
    if (viaggioIncluso === false) {
      var visti = {}
      l.forEach(function (a) {
        if (visti[a.commessa_id]) return
        visti[a.commessa_id] = 1
        var c = (commesse || []).find(function (x) { return x.id === a.commessa_id })
        ore += 2 * Number((c && c.viaggio_min_andata) || 0) / 60
      })
    }
    return Math.round(ore * 100) / 100
  }
  function opzioniPocheOre(p) {
    // p: { commessa, assTutte, cal, commesse, viaggioIncluso, maxSettimanale, esterni }
    // v7: solo la squadra; le righe degli Esterni restano come sono (anche nell'opzione B)
    var c = p.commessa
    var assC = p.assTutte.filter(function (a) { return a.commessa_id === c.id })
    var ass = senzaEsterni(assC, p.esterni)
    var righeEsterni = soloEsterni(assC, p.esterni).map(function (a) { return copia(a) })
    var rie = riepilogoCommessa(c, [], p.assTutte, p.cal, p.viaggioIncluso, p.esterni)
    if (!rie.ultimoGiorno) return null
    var ug = rie.ultimoGiorno
    var nPers = ug.persone.length
    var perPersona = ug.oreLavoro / nPers
    var viaggio = 2 * Number(c.viaggio_min_andata || 0) / 60
    var A = { lavoro: perPersona, viaggio: viaggio,
      testo: 'Giorno in più → ' + fmtOre(perPersona) + ' di lavoro + ' + fmtOre(viaggio) + ' di viaggio a persona' }
    // B: giorni pieni precedenti (lun-gio prima), dal più vicino alla fine
    var giorniPrima = rie.date.filter(function (d) { return d < ug.data }).reverse()
    var lungio = giorniPrima.filter(function (d) { return giornoSettimana(d) <= 4 })
    var altri = giorniPrima.filter(function (d) { return giornoSettimana(d) === 5 })
    var candidati = lungio.concat(altri)
    var nGiorni = Math.ceil(perPersona - 1e-9)
    if (candidati.length < nGiorni || nGiorni < 1) return { A: A, B: null, ultimo: ug }
    var scelti = candidati.slice(0, nGiorni).sort()
    // nuova lista
    var nuova = ass.filter(function (a) { return a.data !== ug.data }).map(function (a) { return copia(a) })
    ug.persone.forEach(function (pp) {
      var daAggiungere = pp.lavoro
      scelti.forEach(function (d) {
        if (daAggiungere <= 1e-9) return
        var piu = Math.min(1, daAggiungere)
        var riga = nuova.find(function (a) { return a.data === d && chiavePersona(a) === pp.chiave })
        if (riga) { riga.ore = Math.round((Number(riga.ore) + piu) * 1000) / 1000; daAggiungere -= piu }
      })
      // se una persona non lavorava in quei giorni, il resto torna sull'ultimo giorno
      if (daAggiungere > 1e-9) nuova.push({ data: ug.data, persona_id: pp.persona_id, segnaposto: pp.segnaposto, commessa_id: c.id, ore: daAggiungere, posizione: 1 })
    })
    // settimana più carica dopo la modifica, fra le persone vere
    nuova = nuova.concat(righeEsterni)
    var altreAss = p.assTutte.filter(function (a) { return a.commessa_id !== c.id }).concat(nuova)
    var settimanaMax = 0
    ug.persone.forEach(function (pp) {
      if (!pp.persona_id) {
        // segnaposto: si conta solo questa commessa
        var sett = {}
        nuova.filter(function (a) { return chiavePersona(a) === pp.chiave }).forEach(function (a) {
          var l = lunediDi(a.data); sett[l] = (sett[l] || 0) + Number(a.ore)
        })
        Object.keys(sett).forEach(function (l) { settimanaMax = Math.max(settimanaMax, sett[l]) })
        return
      }
      Array.from(new Set(scelti.map(lunediDi))).forEach(function (l) {
        settimanaMax = Math.max(settimanaMax, settimanaMassima(altreAss, pp.persona_id, l, p.cal, p.commesse, p.viaggioIncluso))
      })
    })
    var oreGiornataLunga = oreGiornataCommessa(p.cal, scelti[0], c) + 1
    var oltre = settimanaMax > p.maxSettimanale + 1e-9
    var B = {
      giorni: scelti, nGiorni: nGiorni, oreGiornata: oreGiornataLunga, settimana: settimanaMax, oltreMassimo: oltre,
      nuoveAssegnazioni: nuova,
      testo: 'allungare ' + nGiorni + (nGiorni === 1 ? ' giorno' : ' giorni') + ' di +1 h (giornate da ' + fmtOre(oreGiornataLunga) +
        ') → settimana a ' + fmtOre(settimanaMax) + (oltre ? ', oltre il massimo di ' + fmtNum(p.maxSettimanale) : '')
    }
    return { A: A, B: B, ultimo: ug }
  }

  // ── Differenze previsto / ora (avviso 7) ──────────────────────────────────
  function differenzePreviste(previste, attuali, nomeDi) {
    function perData(l) {
      var m = {}
      l.forEach(function (a) {
        if (!m[a.data]) m[a.data] = {}
        var k = chiavePersona(a)
        m[a.data][k] = (m[a.data][k] || 0) + Number(a.ore)
      })
      return m
    }
    function descrivi(x) {
      if (!x) return 'nessuno'
      return Object.keys(x).sort().map(function (k) { return nomeDi(k) + ' ' + fmtOre(x[k]) }).join(', ')
    }
    var P = perData(previste), O = perData(attuali)
    var date = Array.from(new Set(Object.keys(P).concat(Object.keys(O)))).sort()
    var out = []
    date.forEach(function (d) {
      var a = descrivi(P[d]), b = descrivi(O[d])
      if (a !== b) out.push({ data: d, previsto: a, ora: b })
    })
    return out
  }

  // ── Commesse da Anagrafiche (tabella cantieri) ────────────────────────────
  // Il Calendario LEGGE nome, numero, indirizzo e stato_commessa da cantieri e
  // non li scrive mai. pl_commesse tiene solo i dati del piano (cantiere_id).
  function pulito(s) { return s === null || s === undefined ? '' : String(s).replace(/\s+/g, ' ').trim() }

  // ── Stati della commessa (cantieri.stato_commessa, di Anagrafiche) — UN POSTO SOLO (v12, v15) ──
  // Umberto 9.11.2026: a schermo sempre icona + parola + colore (classe CSS «sc-<chiave>»),
  // mai la parola del database da sola («Da fare» non dice se è l'offerta o il lavoro).
  // v15 (Umberto 10.11, PRIORITÀ 1, uguali in tutte le app): 7 stati in quest'ordine fisso, Persa sempre ultima.
  //   parola:  il valore NUOVO nel database dopo l'SQL ANAG_12 di Anagrafiche (contratto del Direttore 10.11):
  //            è anche quello che il Calendario manda alla funzione anag_commessa_cambia_stato.
  //   valori:  le parole VECCHIE (prima di ANAG_12): Da fare, Inviata, Da iniziare, In corso, Conclusa, Persa.
  //            Il Calendario capisce le due serie; si confrontano senza maiuscole né spazi doppi.
  //   plurale: le parole di Umberto per le spunte e i gruppi dell'Elenco.
  //   gruppo:  'lavoro'    → nell'elenco «📋 Da pianificare» (anche senza date);
  //            'offerta'   → non in elenco, si trova con la ricerca;
  //            'rimandata' → come le offerte: si trova con la ricerca;
  //            'chiuso'    → Persa / Lavoro finito (archivio).
  // OGNI valore che non è in questa lista: ❔ + la sua parola com'è, conta come lavoro (meglio visto in più che nascosto).
  var STATI_COMMESSA = [
    { chiave: 'offerta_da_fare', valori: ['Da fare'], icona: '📝', parola: 'Offerta da fare', plurale: 'Offerte da fare', gruppo: 'offerta' },
    { chiave: 'offerta_inviata', valori: ['Inviata'], icona: '📤', parola: 'Offerta inviata', plurale: 'Offerte inviate', gruppo: 'offerta' },
    { chiave: 'rimandata', valori: [], icona: '⏸️', parola: 'Rimandata', plurale: 'Rimandate', gruppo: 'rimandata' },
    { chiave: 'lavoro_da_iniziare', valori: ['Da iniziare'], icona: '✅', parola: 'Lavoro da iniziare', plurale: 'Lavori da iniziare', gruppo: 'lavoro' },
    { chiave: 'lavoro_in_corso', valori: ['In corso'], icona: '🔨', parola: 'Lavoro in corso', plurale: 'Lavori in corso', gruppo: 'lavoro' },
    { chiave: 'lavoro_finito', valori: ['Conclusa'], icona: '🏁', parola: 'Lavoro finito', plurale: 'Lavori finiti', gruppo: 'chiuso' },
    { chiave: 'persa', valori: ['Persa'], icona: '❌', parola: 'Persa', plurale: 'Perse', gruppo: 'chiuso' }
  ]
  function statoPerChiave(chiave) { return STATI_COMMESSA.find(function (x) { return x.chiave === chiave }) || null }
  var TESTO_SENZA_STATO = 'Stato da mettere in Anagrafiche'
  function normStato(s) { return pulito(s).toLowerCase() }
  // Stato di una commessa per lo schermo: { chiave, icona, parola, gruppo, valore, nuovo }
  function statoCommessa(valore) {
    var v = normStato(valore)
    // v15 (contratto 10.11): stato vuoto = «❔ Senza stato» (in Pianifica il gruppo resta «Stato da mettere in Anagrafiche»)
    if (!v) return { chiave: 'senza', icona: '❔', parola: 'Senza stato', gruppo: 'senza', valore: null, nuovo: false }
    var s = STATI_COMMESSA.find(function (x) {
      return x.valori.some(function (y) { return normStato(y) === v }) || normStato(x.parola) === v
    })
    if (s) return { chiave: s.chiave, icona: s.icona, parola: s.parola, plurale: s.plurale, gruppo: s.gruppo, valore: pulito(valore), nuovo: false }
    return { chiave: 'nuovo', icona: '❔', parola: pulito(valore), gruppo: 'lavoro', valore: pulito(valore), nuovo: true }
  }
  function testoStato(valore) { var s = statoCommessa(valore); return s.icona + ' ' + s.parola }
  function valoriDelGruppo(g) { return STATI_COMMESSA.filter(function (x) { return x.gruppo === g }).reduce(function (a, x) { return a.concat(x.valori) }, []) }
  var STATI_CHIUSI = valoriDelGruppo('chiuso')          // ['Conclusa', 'Persa']: solo per chi li cercava per nome
  var STATI_LAVORO = valoriDelGruppo('lavoro')          // parole vecchie: ['Da iniziare', 'In corso']
  function indirizzoCantiere(k) {
    if (!k) return ''
    var loc = pulito(pulito(k.cap) + ' ' + pulito(k.citta))
    var parti = [pulito(k.via), loc].filter(Boolean)
    if (!parti.length && pulito(k.luogo)) parti.push(pulito(k.luogo))
    return parti.join(', ')
  }
  // Mette su ogni commessa del piano i dati letti da cantieri (si può rifare:
  // i valori propri della riga restano in c._proprio). Aggiunge:
  //   collegata (true/false), cantiereMancante, stato_commessa.
  function unisciCantieri(commesse, cantieri) {
    var per = {}
    ;(cantieri || []).forEach(function (k) { per[k.id] = k })
    ;(commesse || []).forEach(function (c) {
      if (!c._proprio) c._proprio = { numero: c.numero, nome: c.nome, indirizzo: c.indirizzo }
      var k = c.cantiere_id ? per[c.cantiere_id] : null
      c.collegata = !!k
      c.cantiereMancante = !!c.cantiere_id && !k
      c.stato_commessa = k ? (k.stato_commessa || null) : null
      c.cantiere_tipo = k ? (k.tipo || null) : null
      if (k) {
        c.numero = pulito(k.numero_commessa) || c._proprio.numero || '—'
        c.nome = pulito(k.nome) || c._proprio.nome || 'Senza nome'
        c.indirizzo = indirizzoCantiere(k) || null
      } else {
        c.numero = c._proprio.numero || '—'
        c.nome = c._proprio.nome || (c.cantiere_id ? 'Commessa non trovata' : 'Senza nome')
        c.indirizzo = c._proprio.indirizzo || null
      }
    })
    return commesse
  }
  // Piano collegato a una commessa vera (non interna) che in Anagrafiche non ha ancora
  // lo stato: la scheda e l'elenco dicono «Stato da mettere in Anagrafiche».
  // Regola per commessa: appena lo stato c'è, torna a valere il filtro normale.
  // Il Magazzino (interna / cantiere 'interno') non è mai «senza stato».
  function senzaStatoDaMettere(c) {
    return !!c && !!c.collegata && !c.interna && c.cantiere_tipo !== 'interno' && !pulito(c.stato_commessa)
  }
  function ordinaCantieri(a, b) {
    var na = pulito(a.numero_commessa), nb = pulito(b.numero_commessa)
    if (na && !nb) return -1
    if (!na && nb) return 1
    if (na !== nb) return na < nb ? 1 : -1                  // le più nuove in alto
    return pulito(a.nome).localeCompare(pulito(b.nome))
  }
  // Le commesse di Anagrafiche non ancora nel Calendario (tipo commessa), divise per gruppo di stato:
  //   lista           = lavoro (Lavoro da iniziare, Lavoro in corso, stati nuovi): si vedono subito
  //   offerte         = Offerta da fare / inviata: si vedono solo cercando (v12, Umberto 9.11)
  //   rimandate       = ⏸️ Rimandata (v15): come le offerte, solo cercando
  //   listaSenzaStato = senza stato (gruppo separato, scelta A del 2.11)
  //   altriStati      = Perse e Lavori finiti (non compaiono; solo il numero)
  // opz.tutti: ogni stato in lista (per collegare una riga vecchia).
  function commessePianificabili(cantieri, commesse, opz) {
    var usati = {}
    ;(commesse || []).forEach(function (c) { if (c.cantiere_id) usati[c.cantiere_id] = 1 })
    var out = { lista: [], offerte: [], rimandate: [], listaSenzaStato: [], senzaStato: 0, altriStati: 0, giaPianificate: 0 }
    ;(cantieri || []).forEach(function (k) {
      if (k.tipo === 'interno') return
      if (usati[k.id]) { out.giaPianificate++; return }
      if (opz && opz.tutti) { out.lista.push(k); return }
      var g = statoCommessa(k.stato_commessa).gruppo
      if (g === 'lavoro') out.lista.push(k)
      else if (g === 'offerta') out.offerte.push(k)
      else if (g === 'rimandata') out.rimandate.push(k)
      else if (g === 'senza') { out.listaSenzaStato.push(k); out.senzaStato++ }
      else out.altriStati++
    })
    out.lista.sort(ordinaCantieri)
    out.offerte.sort(ordinaCantieri)
    out.rimandate.sort(ordinaCantieri)
    out.listaSenzaStato.sort(ordinaCantieri)
    return out
  }
  // «📋 Da pianificare» (v12): commesse di Anagrafiche con stato di LAVORO che non hanno ancora
  // giorni nel Calendario: senza piano (piano: null) o con un piano senza assegnazioni.
  // Esclusi: Magazzino, piani Finito, piani in `escludi` (id → riparazioni in coda, che hanno la loro lista).
  // Restituisce [{ cantiere, piano, stato }], le più nuove in alto.
  function daPianificare(cantieri, commesse, assegnazioni, escludi) {
    var piano = {}, conGiorni = {}
    ;(commesse || []).forEach(function (c) { if (c.cantiere_id) piano[c.cantiere_id] = c })
    ;(assegnazioni || []).forEach(function (a) { conGiorni[a.commessa_id] = 1 })
    var out = []
    ;(cantieri || []).slice().sort(ordinaCantieri).forEach(function (k) {
      if (k.tipo === 'interno') return
      var s = statoCommessa(k.stato_commessa)
      if (s.gruppo !== 'lavoro') return
      var p = piano[k.id] || null
      if (p && (p.interna || p.stato === 'Finito' || conGiorni[p.id] || (escludi && escludi[p.id]))) return
      out.push({ cantiere: k, piano: p, stato: s })
    })
    return out
  }
  // Ricerca su TUTTE le commesse di Anagrafiche (offerte comprese), con il loro piano se c'è.
  // Testo vuoto → nessun risultato. Restituisce [{ cantiere, piano, stato }].
  function cercaCommesse(cantieri, commesse, testo) {
    if (!pulito(testo)) return []
    var piano = {}
    ;(commesse || []).forEach(function (c) { if (c.cantiere_id) piano[c.cantiere_id] = c })
    return (cantieri || []).filter(function (k) { return k.tipo !== 'interno' && cercaCantiere(k, testo) })
      .sort(ordinaCantieri)
      .map(function (k) { return { cantiere: k, piano: piano[k.id] || null, stato: statoCommessa(k.stato_commessa) } })
  }
  // Filtro della ricerca: numero, nome, indirizzo, stato (parola del database e parola nuova), nota dello stato (v15)
  function cercaCantiere(k, testo) {
    var t = pulito(testo).toLowerCase()
    if (!t) return true
    var s = statoCommessa(k.stato_commessa)
    var tutto = (pulito(k.numero_commessa) + ' ' + pulito(k.nome) + ' ' + indirizzoCantiere(k) + ' ' + pulito(k.stato_commessa) + ' ' + s.parola + ' ' + pulito(k.stato_nota)).toLowerCase()
    return t.split(' ').every(function (p) { return tutto.indexOf(p) >= 0 })
  }
  // ── «📋 Elenco» (v14, Umberto 9.11.2026: «come Programma» di Google Calendar) ──
  // Una riga per commessa di Anagrafiche (tipo commessa; il Magazzino no) + i piani vecchi non collegati.
  // Date = primo e ultimo giorno con assegnazioni nel Calendario; senza giorni → «senza date», in fondo.
  // Ogni riga si riconosce per id (cantieri.id → «k:…», pl_commesse.id → «p:…»), MAI per nome.
  // v15 (Umberto 10.11): si sceglie con le SPUNTE quali stati vedere e stampare; con più stati l'elenco è diviso a
  // GRUPPI in quest'ordine: in corso, da iniziare, offerte inviate, offerte da fare, rimandate, (altro), finiti, perse.
  // Dentro ogni gruppo: per data d'inizio, quelle senza date in fondo al gruppo.
  // Filtri (o): stati (lista di chiavi di FILTRI_STATO_ELENCO; mancante = STATI_ELENCO_BASE), periodo ('tutto' |
  // 'mese' | '4mesi' a mesi interi; capisce anche 'da_oggi' e 'Nmesi'), persona (operai.id), cerca (testo). Scrivendo nel campo
  // Cerca si trovano anche Lavori finiti e Perse (l'archivio) non spuntati. Le commesse senza date non hanno un
  // periodo: restano sempre (in fondo al loro gruppo), non con il filtro Persona (non hanno persone).
  var STATO_DA_COLLEGARE = { chiave: 'da_collegare', icona: '🔗', parola: 'Da collegare ad Anagrafiche', gruppo: 'senza', valore: null, nuovo: false }
  // «altro» = senza stato, stato sconosciuto (❔) o piano da collegare: mai nascoste in silenzio, hanno la loro spunta
  // «altro» (❔ senza stato, stato sconosciuto, 🔗 da collegare) dentro «Tutto», in fondo prima delle Perse (contratto 10.11)
  var ORDINE_ELENCO = ['lavoro_in_corso', 'lavoro_da_iniziare', 'offerta_inviata', 'offerta_da_fare', 'rimandata', 'lavoro_finito', 'altro', 'persa']
  var FILTRI_STATO_ELENCO = ORDINE_ELENCO.map(function (k) {
    var s = statoPerChiave(k)
    return s ? { chiave: k, icona: s.icona, testo: s.plurale } : { chiave: k, icona: '❔', testo: 'Senza stato o da collegare' }
  })
  var STATI_ARCHIVIO_ELENCO = ['lavoro_finito', 'persa']
  var STATI_ELENCO_BASE = ORDINE_ELENCO.filter(function (k) { return STATI_ARCHIVIO_ELENCO.indexOf(k) < 0 })   // = le «Aperte» della v14
  function chiaveFiltroStato(s) { return s && statoPerChiave(s.chiave) ? s.chiave : 'altro' }
  var FILTRI_PERIODO = [
    { k: 'mese', n: 'Questo mese' }, { k: '4mesi', n: 'Prossimi 4 mesi' }, { k: 'tutto', n: 'Tutte le date' }
  ]
  // Ricerca senza accenti e senza maiuscole («ros mar» trova «Rossi Mario», «perche» trova «perché»)
  function normaleRicerca(s) { return pulito(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') }
  function nomeContatto(k) {
    if (!k) return ''
    return pulito(k.ragione_sociale) || pulito(pulito(k.nome) + ' ' + pulito(k.cognome))
  }
  var CLIENTE_NON_LEGGIBILE = 'cliente non leggibile'
  // Cliente di una commessa: contatto della Rubrica (cantieri.cliente_id → tm_contatti), altrimenti
  // «committente» (copia del nome scritta da Anagrafiche). Mai vuoto in silenzio.
  //   { testo, stato: 'ok' | 'non_leggibile' | 'manca' }
  function clienteDi(k, clienti) {
    if (!k) return { testo: '', stato: 'manca' }
    var c = k.cliente_id && clienti ? clienti[k.cliente_id] : null
    if (c && nomeContatto(c)) return { testo: nomeContatto(c), stato: 'ok' }
    if (pulito(k.committente)) return { testo: pulito(k.committente), stato: 'ok' }
    if (k.cliente_id) return { testo: CLIENTE_NON_LEGGIBILE, stato: 'non_leggibile' }
    return { testo: '', stato: 'manca' }
  }
  function localitaDi(k) { return k ? (pulito(k.citta) || pulito(k.luogo)) : '' }
  // Ultimo giorno del mese che viene n mesi dopo quello di iso (n = 0: fine di questo mese). v16: «Prossimi 4 mesi» a mesi interi.
  function fineMeseDopo(iso, n) {
    var a = anno(iso), m = mese(iso) + n
    a += Math.floor((m - 1) / 12); m = ((m - 1) % 12 + 12) % 12 + 1
    return isoDa(a, m, giorniNelMese(a, m))
  }
  function titoloMese(chiave) {
    var m = MESI[+chiave.slice(5, 7)]
    return m.charAt(0).toUpperCase() + m.slice(1) + ' ' + chiave.slice(0, 4)
  }
  // Spunte valide, nell'ordine dei gruppi. null / non lista → quelle di base; lista vuota resta vuota (niente spuntato).
  function statiElenco(stati) {
    if (!Array.isArray(stati)) return STATI_ELENCO_BASE.slice()
    return ORDINE_ELENCO.filter(function (k) { return stati.indexOf(k) >= 0 })
  }
  // Come nella v14: con tutte le commesse aperte spuntate (le 5 di lavoro e offerta), scrivendo nel campo Cerca si
  // trovano anche Lavori finiti e Perse (l'archivio). Con una scelta più stretta la ricerca resta dentro le spunte.
  function svelaArchivio(stati, cerca) {
    return !!cerca && STATI_COMMESSA.every(function (s) { return s.gruppo === 'chiuso' || stati.indexOf(s.chiave) >= 0 })
  }
  function passaStatoElenco(r, stati, svela) {
    if (stati.indexOf(r.filtro) >= 0) return true
    return !!svela && STATI_ARCHIVIO_ELENCO.indexOf(r.filtro) >= 0
  }
  // Dal… al… di un periodo (null = tutte le date). Sempre a MESI INTERI (v16, Umberto 10.11.2026):
  // «Questo mese» = dal giorno 1 all'ultimo giorno del mese; «Prossimi 4 mesi» ('4mesi') = questo mese più i 3 dopo,
  // dal giorno 1 di questo mese all'ultimo giorno del terzo mese dopo (il 10.11.2026: dal 01.11.2026 al 28.02.2027).
  function intervalloPeriodoElenco(per, oggi) {
    if (!per || per === 'tutto') return null
    if (per === 'da_oggi') return { dal: oggi, al: '9999-12-31' }
    var n = per === 'mese' ? 1 : 0, m = /^(\d+)mesi$/.exec(per)
    if (m) n = +m[1]
    if (n < 1) return null
    return { dal: oggi.slice(0, 8) + '01', al: fineMeseDopo(oggi, n - 1) }
  }
  function passaPeriodoElenco(r, per, oggi) {
    var iv = intervalloPeriodoElenco(per, oggi)
    if (!r.dal || !iv) return true
    return r.dal <= iv.al && r.al >= iv.dal
  }
  function testoRicercaRiga(r) {
    var k = r.cantiere || {}
    return normaleRicerca([r.numero, r.nome, r.cliente, r.localita, r.indirizzo, k.codice_interno, k.stato_commessa, r.stato.parola,
      k.stato_nota, r.periodo, r.programma === 'da_programmare' ? 'da programmare' : '', r.piano && r.piano.tipo === 'Riparazione' ? 'riparazione' : ''].join(' '))
  }
  // v15 · «⚠️ Da programmare» (Umberto 10.11): Lavori da iniziare senza giorni, per mese d'inizio previsto
  // (cantieri.mese_inizio_previsto, giorno 1 del mese), quelli senza mese in fondo, poi per numero.
  function confrontaDaProgrammare(a, b) {
    if (a.meseInizio && !b.meseInizio) return -1
    if (!a.meseInizio && b.meseInizio) return 1
    if (a.meseInizio !== b.meseInizio) return a.meseInizio < b.meseInizio ? -1 : 1
    return confrontaNumero(a, b)
  }
  // Scritta accanto a «✅ Lavoro da iniziare» (nessuno stato in più): 'programmato' (ha giorni nel Calendario)
  // o 'da_programmare' (nessun giorno). Per gli altri stati: null.
  function programmaDi(stato, dal) {
    if (!stato || stato.chiave !== 'lavoro_da_iniziare') return null
    return dal ? 'programmato' : 'da_programmare'
  }
  // «marzo 2027» dal giorno 1 del mese (testo di riserva quando manca periodo_previsto)
  function testoMese(iso) {
    if (!iso || !/^\d{4}-\d{2}/.test(iso)) return ''
    return MESI[+iso.slice(5, 7)] + ' ' + iso.slice(0, 4)
  }
  function confrontaNumero(a, b) {
    if (a.numero && !b.numero) return -1
    if (!a.numero && b.numero) return 1
    if (a.numero !== b.numero) return a.numero < b.numero ? 1 : -1           // le più nuove in alto (come Pianifica)
    return a.nome.localeCompare(b.nome)
  }
  // o: { cantieri, commesse, assegnazioni, clienti (id → contatto | null), oggi, coda (id piano → 1),
  //      stati (spunte), periodo, persona, cerca, daProgrammare (v15: solo «⚠️ Da programmare», spunte e periodo non contano) }
  // → { gruppi: [{ chiave (di FILTRI_STATO_ELENCO), icona, titolo, righe, nConDate, nSenzaDate }] nell'ordine di Umberto,
  //     righe (tutte quelle mostrate, gruppo dopo gruppo), senzaDate, conteggi (chiave → quante con gli altri filtri), totali (senza filtri),
  //     stati (spunte usate), nCommesse (di Anagrafiche, Magazzino escluso), nTotale, nArchivioNascoste, cerca,
  //     nDaProgrammare (sempre, senza filtri: il numero della Home) }
  function elencoCommesse(o) {
    o = o || {}
    var oggi = o.oggi || oggiIso()
    var cerca = normaleRicerca(o.cerca)
    var stati = statiElenco(o.stati)
    var svela = svelaArchivio(stati, cerca)
    var giorni = {}
    ;(o.assegnazioni || []).forEach(function (a) {
      var g = giorni[a.commessa_id] || (giorni[a.commessa_id] = { dal: a.data, al: a.data, persone: {} })
      if (a.data < g.dal) g.dal = a.data
      if (a.data > g.al) g.al = a.data
      if (a.persona_id) g.persone[a.persona_id] = 1
    })
    var cantiereId = {}, pianoPer = {}
    ;(o.cantieri || []).forEach(function (k) { cantiereId[k.id] = 1 })
    ;(o.commesse || []).forEach(function (c) { if (c.cantiere_id && cantiereId[c.cantiere_id]) pianoPer[c.cantiere_id] = c })
    function riga(k, p, s) {
      var g = p ? giorni[p.id] : null
      var cl = clienteDi(k, o.clienti)
      var proprio = p ? (p._proprio || p) : {}
      return {
        chiave: k ? 'k:' + k.id : 'p:' + p.id, cantiere: k, piano: p, stato: s, filtro: chiaveFiltroStato(s),
        numero: k ? pulito(k.numero_commessa) : pulito(proprio.numero),
        nome: k ? pulito(k.nome) : (pulito(proprio.nome) || 'Senza nome'),
        cliente: cl.testo, clienteStato: cl.stato,
        localita: k ? localitaDi(k) : pulito(proprio.indirizzo),
        indirizzo: k ? indirizzoCantiere(k) : pulito(proprio.indirizzo),
        nota: k ? pulito(k.stato_nota) : '', richiamo: k && pulito(k.richiamo_il) ? pulito(k.richiamo_il).slice(0, 10) : null,
        periodo: k ? pulito(k.periodo_previsto) : '', meseInizio: k && pulito(k.mese_inizio_previsto) ? pulito(k.mese_inizio_previsto).slice(0, 10) : null,
        programma: programmaDi(s, g ? g.dal : null),
        dal: g ? g.dal : null, al: g ? g.al : null, persone: g ? Object.keys(g.persone) : [],
        coda: !!(p && o.coda && o.coda[p.id]), archivio: s.gruppo === 'chiuso'
      }
    }
    var tutte = [], nCommesse = 0
    ;(o.cantieri || []).forEach(function (k) {
      if (k.tipo === 'interno') return
      var p = pianoPer[k.id] || null
      if (p && p.interna) return
      nCommesse++
      tutte.push(riga(k, p, statoCommessa(k.stato_commessa)))
    })
    // piani senza commessa di Anagrafiche (righe vecchie della v2, o commessa non trovata): si vedono, «da collegare»
    ;(o.commesse || []).forEach(function (c) {
      if (c.interna || (c.cantiere_id && cantiereId[c.cantiere_id])) return
      tutte.push(riga(null, c, STATO_DA_COLLEGARE))
    })
    var nArchivioNascoste = 0, conteggi = {}, totali = {}
    ORDINE_ELENCO.forEach(function (k) { conteggi[k] = 0; totali[k] = 0 })
    tutte.forEach(function (r) { totali[r.filtro]++ })
    var nDaProgrammare = tutte.filter(function (r) { return r.programma === 'da_programmare' }).length
    var passaCerca = function (r) { return !cerca || cerca.split(' ').every(function (p) { return testoRicercaRiga(r).indexOf(p) >= 0 }) }
    if (o.daProgrammare) {
      var dp = tutte.filter(function (r) { return r.programma === 'da_programmare' && passaCerca(r) }).sort(confrontaDaProgrammare)
      return {
        gruppi: dp.length ? [{ chiave: 'da_programmare', icona: '⚠️', titolo: 'Da programmare', righe: dp, nConDate: 0, nSenzaDate: dp.length }] : [],
        righe: dp, senzaDate: dp, conteggi: conteggi, totali: totali, stati: stati, svelaArchivio: false, daProgrammare: true,
        nCommesse: nCommesse, nTotale: tutte.length, nArchivioNascoste: 0, cerca: !!cerca, nDaProgrammare: nDaProgrammare
      }
    }
    var righe = tutte.filter(function (r) {
      if (o.persona && r.persone.indexOf(o.persona) < 0) return false
      if (!passaPeriodoElenco(r, o.periodo, oggi)) return false
      if (!passaCerca(r)) return false
      conteggi[r.filtro]++
      if (!passaStatoElenco(r, stati, svela)) {
        if (r.archivio) nArchivioNascoste++
        return false
      }
      return true
    })
    function perData(a, b) {
      if (a.dal !== b.dal) return a.dal < b.dal ? -1 : 1
      if (a.al !== b.al) return a.al < b.al ? -1 : 1
      return confrontaNumero(a, b)
    }
    var gruppi = [], tutteInOrdine = [], senzaDate = []
    FILTRI_STATO_ELENCO.forEach(function (f) {
      var mie = righe.filter(function (r) { return r.filtro === f.chiave })
      if (!mie.length) return
      var con = mie.filter(function (r) { return r.dal }).sort(perData)
      var senza = mie.filter(function (r) { return !r.dal }).sort(confrontaNumero)
      gruppi.push({ chiave: f.chiave, icona: f.icona, titolo: f.testo, righe: con.concat(senza), nConDate: con.length, nSenzaDate: senza.length })
      tutteInOrdine = tutteInOrdine.concat(con, senza)
      senzaDate = senzaDate.concat(senza)
    })
    return {
      gruppi: gruppi, righe: tutteInOrdine, senzaDate: senzaDate, conteggi: conteggi, totali: totali, stati: stati, svelaArchivio: svela,
      nCommesse: nCommesse, nTotale: tutte.length, nArchivioNascoste: nArchivioNascoste, cerca: !!cerca, nDaProgrammare: nDaProgrammare
    }
  }

  // ── v15 · Cambiare lo stato della commessa dal Calendario (Umberto 10.11.2026; contratto ANAG_12 definitivo) ──
  // La tabella cantieri è di Anagrafiche: il Calendario NON la scrive. Chiama la funzione del database
  // anag_commessa_cambia_stato(p_cantiere, p_stato, p_nota, p_richiamo, p_periodo, p_mese_inizio).
  // La funzione SCRIVE I VALORI COME LI RICEVE (un valore non ripassato si svuota): per questo si mandano SEMPRE tutti,
  // partendo da quelli di adesso (la finestra li ha già scritti). p_richiamo vale solo per Rimandata (con gli altri
  // stati il database lo mette NULL: qui si manda null). Il mese va al giorno 1. Lo storico lo scrive un trigger.
  // Qui solo i controlli prima della chiamata e la traduzione delle risposte in italiano (niente pagina, niente rete).
  var TESTO_FUNZIONE_MANCA = 'Si attiva dopo l\'aggiornamento del database'
  var TESTO_NIENTE_DA_CAMBIARE = 'Niente da cambiare'
  function meseUno(x) {
    var m = pulito(x)
    if (/^\d{4}-\d{2}$/.test(m)) return m + '-01'
    if (/^\d{4}-\d{2}-\d{2}/.test(m)) return m.slice(0, 8) + '01'
    return m
  }
  // valori: { nota, richiamo, periodo, meseInizio ('AAAA-MM' o data) } come sono nella finestra
  // attuale: la riga di cantieri di adesso (stato_commessa, stato_nota, richiamo_il, periodo_previsto, mese_inizio_previsto)
  // → { ok: true, parametri } | { ok: false, messaggio, niente (true = niente da cambiare) }
  function richiestaCambioStato(cantiereId, chiave, valori, attuale) {
    valori = valori || {}; attuale = attuale || {}
    var s = statoPerChiave(chiave)
    if (!cantiereId) return { ok: false, messaggio: 'Commessa non riconosciuta (manca l\'id): niente cambiato.' }
    if (!s) return { ok: false, messaggio: 'Scegli uno dei 7 stati.' }
    var n = pulito(valori.nota)
    if (n.length > 500) return { ok: false, messaggio: 'La nota è troppo lunga (' + n.length + ' caratteri, al massimo 500).' }
    var r = s.chiave === 'rimandata' ? pulito(valori.richiamo).slice(0, 10) : ''
    if (r && !/^\d{4}-\d{2}-\d{2}$/.test(r)) return { ok: false, messaggio: 'La data «Richiamare il» non è una data valida.' }
    var per = pulito(valori.periodo)
    if (per.length > 200) return { ok: false, messaggio: 'Il periodo previsto è troppo lungo (al massimo 200 caratteri).' }
    var mi = meseUno(valori.meseInizio)
    if (mi && !/^\d{4}-(0[1-9]|1[0-2])-01$/.test(mi)) return { ok: false, messaggio: 'Il mese di inizio non è valido: scegli mese e anno.' }
    var prima = statoCommessa(attuale.stato_commessa)
    var uguale = prima.chiave === s.chiave && !prima.nuovo && n === pulito(attuale.stato_nota) &&
      r === (s.chiave === 'rimandata' ? pulito(attuale.richiamo_il).slice(0, 10) : '') &&
      per === pulito(attuale.periodo_previsto) && mi === meseUno(attuale.mese_inizio_previsto)
    if (uguale) return { ok: false, niente: true, messaggio: TESTO_NIENTE_DA_CAMBIARE + ': stato «' + s.icona + ' ' + s.parola + '», nota e periodo sono già questi.' }
    return { ok: true, parametri: { p_cantiere: cantiereId, p_stato: s.parola, p_nota: n || null, p_richiamo: r || null, p_periodo: per || null, p_mese_inizio: mi || null } }
  }
  // Errore della funzione (o della rete) → { tipo: 'manca' | 'permesso' | 'sessione' | 'rete' | 'rifiutato', testo }
  function erroreCambioStato(e) {
    e = e || {}
    var codice = String(e.code || ''), msg = String(e.message || e.details || e.hint || e.messaggio || e.errore || e || '')
    var tutto = codice + ' ' + msg
    if (/PGRST202/.test(codice) || /could not find the function|function .*does not exist/i.test(msg)) return { tipo: 'manca', testo: TESTO_FUNZIONE_MANCA + ': nel database manca ancora la funzione per cambiare lo stato.' }
    if (/JWT|not authenticated|401/i.test(tutto)) return { tipo: 'sessione', testo: 'Sessione scaduta: entra di nuovo. Lo stato NON è cambiato.' }
    if (/42501|permission denied|non autorizzat|non hai il permesso|permesso negato|not allowed/i.test(tutto)) return { tipo: 'permesso', testo: 'Non hai il permesso di cambiare lo stato. Lo stato NON è cambiato.' }
    if (/failed to fetch|networkerror|load failed|fetch/i.test(msg) && !codice) return { tipo: 'rete', testo: 'Collegamento al database non riuscito: controlla la rete e riprova. Lo stato NON è cambiato.' }
    if (/23514|check constraint/i.test(tutto)) return { tipo: 'rifiutato', testo: 'Il database non accetta questo stato (manca ancora l\'aggiornamento di Anagrafiche?). Lo stato NON è cambiato.' }
    return { tipo: 'rifiutato', testo: 'Il database ha rifiutato il cambio di stato: ' + (msg || 'motivo non indicato') + '. Lo stato NON è cambiato.' }
  }
  // Risposta { ok, cambiato, prima, dopo, nota, richiamo_il, periodo_previsto, mese_inizio_previsto }
  // → { ok: true, cambiato, prima, dopo, valori: { stato_commessa, stato_nota, richiamo_il, periodo_previsto, mese_inizio_previsto } }
  //   (valori: quelli scritti dal database; se la risposta non li ha, quelli mandati) | { ok: false, errore }
  function rispostaCambioStato(data, parametri) {
    parametri = parametri || {}
    var d = Array.isArray(data) ? data[0] : data
    if (typeof d === 'string') { try { d = JSON.parse(d) } catch (x) { d = null } }
    if (!d || typeof d !== 'object') return { ok: false, errore: { tipo: 'rifiutato', testo: 'Il database non ha detto se lo stato è cambiato. Ricarica la pagina e controlla.' } }
    if (d.ok !== true) return { ok: false, errore: erroreCambioStato({ code: d.code || '', message: d.messaggio || d.errore || d.motivo || d.message || 'risposta «non riuscito» senza motivo' }) }
    var da = function (k, p) { return k in d ? (d[k] === undefined ? null : d[k]) : (parametri[p] === undefined ? null : parametri[p]) }
    var dopo = pulito(d.dopo) || parametri.p_stato || null
    return {
      ok: true, cambiato: d.cambiato !== false, prima: d.prima === undefined ? null : d.prima, dopo: dopo,
      valori: { stato_commessa: dopo, stato_nota: da('nota', 'p_nota'), richiamo_il: da('richiamo_il', 'p_richiamo'), periodo_previsto: da('periodo_previsto', 'p_periodo'), mese_inizio_previsto: da('mese_inizio_previsto', 'p_mese_inizio') }
    }
  }

  // Persone da pianificare: da operai, escluse quelle non attive e quelle con
  // fine rapporto passata (operai.data_fine_rapporto < oggi). Chi esce in futuro
  // resta fino a quel giorno (l'avviso 11 non lo cerca dopo la fine).
  // v6: rapporto = 'dipendente' | 'esterno' (operai.rapporto, Anagrafiche). Senza la
  // colonna (o vuoto) vale «dipendente», la base del database.
  //   rapporto (facoltativo): 'dipendente' = solo Dipendenti, 'esterno' = solo Esterni.
  function personeAttive(operai, oggi, rapporto) {
    return (operai || []).filter(function (o) {
      if (inArchivio(o, oggi)) return false
      if (rapporto === 'dipendente') return !eEsterno(o)
      if (rapporto === 'esterno') return eEsterno(o)
      return true
    })
  }

  // ── Archivio (Umberto, 4.11.2026) — v11 ───────────────────────────────────
  // In archivio: fine rapporto passata (l'ultimo giorno si lavora ancora) oppure attivo = false.
  // Il contrario esatto di personeAttive. I nomi e le assegnazioni vecchie restano.
  function inArchivio(o, oggi) { return !!o && (o.attivo === false || !!(o.data_fine_rapporto && o.data_fine_rapporto < oggi)) }
  // «In archivio dal …» = il giorno dopo l'ultimo giorno di lavoro. Senza data: solo «In archivio».
  function testoArchivio(o, oggi) {
    return o && o.data_fine_rapporto && o.data_fine_rapporto < oggi ? 'In archivio dal ' + fmtDataAnno(aggiungiGiorni(o.data_fine_rapporto, 1)) : 'In archivio'
  }
  function personeArchivio(operai, oggi) { return (operai || []).filter(function (o) { return inArchivio(o, oggi) }) }
  // { id: operaio } di chi è in archivio
  function insiemeArchivio(operai, oggi) {
    var s = {}
    personeArchivio(operai, oggi).forEach(function (o) { s[o.id] = o })
    return s
  }
  // Giornata di chi è in archivio già nel suo periodo di lavoro: è storia, non si cambia.
  // Dopo l'ultimo giorno (o, senza data, da oggi in poi) è un piano rimasto: si toglie o si passa a un altro.
  function giornataStorica(a, archivio, oggi) {
    var o = a && a.persona_id && archivio && archivio[a.persona_id]
    if (!o) return false
    return o.data_fine_rapporto && o.data_fine_rapporto < oggi ? a.data <= o.data_fine_rapporto : a.data < oggi
  }

  // ── Esterni (lattonieri e altre ditte) — v6 ───────────────────────────────
  // Nel Calendario gli Esterni si pianificano e basta: si assegnano a mano, nel
  // loro gruppo. «Riempi», ferie da recuperare, assenze, «senza lavoro» e il
  // margine malattia usano SOLO i Dipendenti.
  var RAPPORTO_ESTERNO = 'esterno'
  function eEsterno(o) { return !!o && o.rapporto === RAPPORTO_ESTERNO }
  // { id: true } degli Esterni (anche non più attivi: le loro vecchie righe restano loro)
  function insiemeEsterni(operai) {
    var s = {}
    ;(operai || []).forEach(function (o) { if (eEsterno(o)) s[o.id] = true })
    return s
  }
  function gruppiPersone(operai, oggi) {
    return { dipendenti: personeAttive(operai, oggi, 'dipendente'), esterni: personeAttive(operai, oggi, 'esterno') }
  }
  // Nome della ditta (tm_contatti di Anagrafiche): ragione sociale, se no nome e cognome.
  function nomeDitta(k) {
    if (!k) return ''
    return pulito(k.ragione_sociale) || pulito((pulito(k.nome) + ' ' + pulito(k.cognome)))
  }
  // Testo della ditta di un Esterno, mai vuoto.
  //   ditte: { id: riga tm_contatti } letta; null = lettura non riuscita.
  var DITTA_NON_LEGGIBILE = 'ditta non leggibile'
  var DITTA_NON_INDICATA = 'ditta non indicata'
  function dittaDi(o, ditte) {
    if (!o || !o.ditta_id) return DITTA_NON_INDICATA
    var k = ditte && ditte[o.ditta_id]
    if (!k) return DITTA_NON_LEGGIBILE
    return nomeDitta(k) || 'ditta senza nome'
  }
  function etichettaEsterno(o, ditte) { return '👷 Esterno · ' + dittaDi(o, ditte) }
  // Toglie dalle assegnazioni quelle degli Esterni (esterni = insiemeEsterni)
  function senzaEsterni(ass, esterni) {
    if (!esterni) return ass || []
    return (ass || []).filter(function (a) { return !(a.persona_id && esterni[a.persona_id]) })
  }
  // v7: solo le assegnazioni degli Esterni
  function soloEsterni(ass, esterni) {
    if (!esterni) return []
    return (ass || []).filter(function (a) { return !!(a.persona_id && esterni[a.persona_id]) })
  }
  // v7 (PL_03): capitoli della squadra / degli Esterni (pl_capitoli.esterno). Senza PL_03 la colonna
  // non c'è: tutti della squadra, come prima.
  function capitoliSquadra(caps) { return (caps || []).filter(function (c) { return c.esterno !== true }) }
  function capitoliEsterni(caps) { return (caps || []).filter(function (c) { return c.esterno === true }) }
  function oreSquadra(caps) { return sommaOre(capitoliSquadra(caps)) }
  function oreEsterni(caps) { return sommaOre(capitoliEsterni(caps)) }

  // ── «Assegna a…» un Esterno (v7) ──────────────────────────────────────────
  // Giorni di lavoro di un Esterno: lun-ven senza i festivi attivi. Le chiusure aziendali NON si
  // saltano e non si avvisano (gli Esterni non hanno le nostre ferie, v8).
  function giornoEsterno(cal, iso) {
    if (giornoSettimana(iso) >= 6) return false
    var f = festivo(cal, iso)
    return !(f && f.attivo)
  }
  // Primo giorno da Esterno a partire da iso (iso compreso)
  function primoGiornoEsterno(cal, iso) {
    var d = iso, g = 0
    while (!giornoEsterno(cal, d) && g++ < 30) d = aggiungiGiorni(d, 1)
    return d
  }
  // p: { cal, dal, ore, giorni (numero) OPPURE oreGiorno, persona_id, commessa_id,
  //      assTutte (tutte le assegnazioni, per i giorni già occupati), conflitti: 'aggiungi' | 'salta',
  //      fineRapporto (iso o null) }
  // Restituisce { ok, messaggio } oppure { ok: true, assegnazioni, ore, giorni, dal, al, occupati:[{data, ore}],
  //   oltreFineRapporto:[iso], festiviSaltati:[{data, nome}] }.
  // Niente si sovrascrive: «aggiungi» mette una riga in più nel giorno (posizione dopo le altre),
  // «salta» usa il giorno libero successivo.
  function pianoEsterno(p) {
    var ore = Math.round(Number(p.ore) * 1000) / 1000
    if (!(ore > 0)) return { ok: false, messaggio: 'Scrivi le ore da assegnare (più di 0).' }
    if (!p.persona_id) return { ok: false, messaggio: 'Scegli l\'Esterno.' }
    if (!p.dal) return { ok: false, messaggio: 'Scegli la data di inizio.' }
    var quote
    if (p.oreGiorno != null && p.oreGiorno !== '') {
      var g = Math.round(Number(p.oreGiorno) * 1000) / 1000
      if (!(g > 0) || g > 24) return { ok: false, messaggio: 'Ore al giorno fra 0.5 e 24.' }
      var n = Math.ceil(ore / g - 1e-9)
      if (n > 250) return { ok: false, messaggio: 'Troppi giorni (' + n + '): controlla le ore.' }
      quote = []
      var resto = ore
      for (var i = 0; i < n; i++) { var q = Math.min(g, resto); quote.push(Math.round(q * 1000) / 1000); resto = Math.round((resto - q) * 1000) / 1000 }
    } else {
      var ng = Math.round(Number(p.giorni))
      if (!(ng >= 1) || ng > 250) return { ok: false, messaggio: 'Giorni fra 1 e 250.' }
      if (ore / ng > 24 + 1e-9) return { ok: false, messaggio: 'In ' + ng + (ng === 1 ? ' giorno' : ' giorni') + ' sarebbero più di 24 h al giorno: metti più giorni.' }
      quote = dividiInMezzore(ore, ng).filter(function (x) { return x > 1e-9 })
    }
    var occ = {}, pos = {}
    ;(p.assTutte || []).forEach(function (a) {
      if (a.persona_id !== p.persona_id) return
      occ[a.data] = (occ[a.data] || 0) + Number(a.ore || 0)
      pos[a.data] = Math.max(pos[a.data] || 0, a.posizione || 1)
    })
    var out = [], occupati = [], oltre = [], festiviSaltati = []
    var d = p.dal, giri = 0
    while (out.length < quote.length && giri++ < 2000) {
      if (giornoSettimana(d) <= 5) {
        var f = festivo(p.cal, d)
        if (f && f.attivo) festiviSaltati.push({ data: d, nome: f.nome })
      }
      if (giornoEsterno(p.cal, d)) {
        var gia = occ[d] || 0
        if (gia > 0) occupati.push({ data: d, ore: Math.round(gia * 1000) / 1000 })
        if (!(gia > 0 && p.conflitti === 'salta')) {
          if (p.fineRapporto && d > p.fineRapporto) oltre.push(d)
          out.push({ data: d, persona_id: p.persona_id, segnaposto: null, commessa_id: p.commessa_id,
            ore: quote[out.length], posizione: (pos[d] || 0) + 1, nota: null })
        }
      }
      d = aggiungiGiorni(d, 1)
    }
    if (out.length < quote.length) return { ok: false, messaggio: 'Non ho trovato abbastanza giorni liberi.' }
    return {
      ok: true, assegnazioni: out, ore: sommaOre(out), giorni: out.length, dal: out[0].data, al: out[out.length - 1].data,
      occupati: occupati, oltreFineRapporto: oltre, festiviSaltati: festiviSaltati
    }
  }
  function commessaChiusa(c) { return !!c && (c.stato === 'Finito' || statoCommessa(c.stato_commessa).gruppo === 'chiuso') }

  // ── Avvisi ────────────────────────────────────────────────────────────────
  var TIPI_AVVISO = {
    1: { icona: '⚠️', etichetta: 'Due cantieri in una giornata piena' },
    2: { icona: '⏱️', etichetta: 'Ore oltre la giornata' },
    3: { icona: '📅', etichetta: 'Settimana oltre il massimo' },
    4: { icona: '🚫', etichetta: 'Persona assente' },
    5: { icona: '⛔', etichetta: 'Giorno non lavorativo' },
    6: { icona: '🏭', etichetta: 'Commessa dentro una chiusura' },
    7: { icona: '🔄', etichetta: 'Previsto / ora' },
    8: { icona: '🕒', etichetta: 'Ore libere ultimo giorno' },
    9: { icona: '➗', etichetta: 'Poche ore residue' },
    10: { icona: '✅', etichetta: 'Finito prima' },
    11: { icona: '👷', etichetta: 'Persona senza lavoro' },
    archivio: { icona: '🗄️', etichetta: 'In archivio, con giornate ancora nel piano' },
    12: { icona: '🏗️', etichetta: 'Cantiere senza persone' },
    residuo: { icona: '📋', etichetta: 'Ore da pianificare' },
    residuoEst: { icona: '👷', etichetta: 'Ore Esterni da assegnare' },
    meteo: { icona: '🌧️', etichetta: 'Dati pioggia mancanti' },
    periodo: { icona: '🌗', etichetta: 'Cambio estate / inverno' },
    inizio: { icona: '▶️', etichetta: 'Inizia ma non è «🔨 Lavoro in corso»' },
    chiusa: { icona: '🛑', etichetta: 'Commessa chiusa con giorni pianificati' },
    collega: { icona: '🔗', etichetta: 'Da collegare ad Anagrafiche' }
  }
  var STATI_ATTIVI = ['Confermato', 'In corso']

  // S: { imp, cal, persone:[{id,nome}], assenze, commesse, capitoli, assegnazioni,
  //      previste, ignorati:[chiave], oggi, meteoVuoto, orizzonteGiorni }
  function calcolaAvvisi(S) {
    var cal = S.cal, imp = cal.imp
    var viaggioIncluso = imp.viaggio_incluso !== false
    var out = []
    var commesse = S.commesse || [], ass = S.assegnazioni || []
    var perId = {}; commesse.forEach(function (c) { perId[c.id] = c })
    // S.nomi: i nomi di tutti (anche chi non è più attivo ma ha assegnazioni)
    var nomi = {}; Object.keys(S.nomi || {}).forEach(function (k) { nomi[k] = S.nomi[k] })
    ;(S.persone || []).forEach(function (p) { nomi[p.id] = p.nome })
    function nomePersona(pid) { return nomi[pid] || 'Persona sconosciuta' }
    function nomeChiave(k) {
      if (k.indexOf('p:') === 0) return nomePersona(k.slice(2))
      return 'Persona ' + k.split(':')[2]
    }
    function num(c) { return c ? c.numero : '?' }
    function push(tipo, chiave, testo, data, extra) {
      var t = TIPI_AVVISO[tipo]
      var a = { tipo: tipo, chiave: chiave, icona: t.icona, etichetta: t.etichetta, testo: testo, data: data || null }
      Object.keys(extra || {}).forEach(function (k) { a[k] = extra[k] })
      out.push(a)
    }

    // Carico per persona e giorno (solo persone vere)
    var carico = {}
    ass.forEach(function (a) {
      if (!a.persona_id) return
      var k = a.persona_id + '|' + a.data
      if (!carico[k]) carico[k] = { persona_id: a.persona_id, data: a.data, perCommessa: {} }
      carico[k].perCommessa[a.commessa_id] = (carico[k].perCommessa[a.commessa_id] || 0) + Number(a.ore)
    })
    var soglia = Number(imp.soglia_giornata_piena)
    Object.keys(carico).forEach(function (k) {
      var x = carico[k]
      var ids = Object.keys(x.perCommessa)
      var dett = ids.map(function (id) { return num(perId[id]) + ' · ' + fmtOre(x.perCommessa[id]) }).join(', ')
      // 1. due cantieri in una giornata piena
      if (ids.length >= 2 && ids.some(function (id) { return x.perCommessa[id] > soglia + 1e-9 })) {
        push(1, '1|' + k, nomePersona(x.persona_id) + ', ' + fmtGiorno(x.data) + ': più di ' + fmtOre(soglia) +
          ' in un cantiere e un secondo cantiere lo stesso giorno (' + dett + ')', x.data, { persona_id: x.persona_id })
      }
      // 2. ore oltre la giornata
      var tot = caricoGiorno(ass, x.persona_id, x.data, commesse, viaggioIncluso)
      var base = oreBase(cal, x.data)
      if (tot > base + 1e-9) {
        push(2, '2|' + k + '|' + tot, nomePersona(x.persona_id) + ', ' + fmtGiorno(x.data) + ': ' + fmtOre(tot) + ' su una giornata di ' +
          fmtOre(base) + ' (' + dett + (viaggioIncluso ? '' : ', viaggio compreso') + ')', x.data, { persona_id: x.persona_id })
      }
      // 4. persona assente
      var as = assenzaDi(S.assenze, x.persona_id, x.data)
      if (as) {
        push(4, '4|' + k, nomePersona(x.persona_id) + ' è assegnato/a ' + fmtGiorno(x.data) + ' (' + dett + ') ma è assente: ' +
          as.tipo + (as.nota ? ' · ' + as.nota : ''), x.data, { persona_id: x.persona_id })
      }
    })
    // 3. settimana oltre il massimo
    var settimane = {}
    Object.keys(carico).forEach(function (k) {
      var x = carico[k]
      var sk = x.persona_id + '|' + lunediDi(x.data)
      settimane[sk] = (settimane[sk] || 0) + caricoGiorno(ass, x.persona_id, x.data, commesse, viaggioIncluso)
    })
    var max = Number(imp.max_settimanale)
    Object.keys(settimane).forEach(function (sk) {
      var tot = Math.round(settimane[sk] * 100) / 100
      if (tot > max + 1e-9) {
        var pid = sk.split('|')[0], lun = sk.split('|')[1]
        push(3, '3|' + sk + '|' + tot, nomePersona(pid) + ', settimana dal ' + fmtGiorno(lun) + ': ' + fmtOre(tot) +
          ', oltre il massimo di ' + fmtOre(max), lun, { persona_id: pid })
      }
    })
    // 5. giorno non lavorativo
    var visti5 = {}
    ass.forEach(function (a) {
      if (a.nota && /ferie da recuperare/i.test(a.nota)) return
      var info = infoGiorno(cal, a.data)
      if (info.lavorativo) return
      // v8: gli Esterni non hanno le nostre chiusure aziendali: nessun avviso (weekend e festivi restano)
      if (info.tipo === 'chiusura' && a.persona_id && S.esterni && S.esterni[a.persona_id]) return
      var k = a.commessa_id + '|' + a.data
      if (visti5[k]) return
      visti5[k] = 1
      push(5, '5|' + k, num(perId[a.commessa_id]) + ', ' + fmtGiorno(a.data) + ': assegnazione su un giorno non lavorativo (' + info.etichetta + ')',
        a.data, { commessa_id: a.commessa_id })
    })

    // Per commessa
    var meteoAvvisato = false
    commesse.forEach(function (c) {
      var assC = ass.filter(function (a) { return a.commessa_id === c.id })
      var capC = (S.capitoli || []).filter(function (x) { return x.commessa_id === c.id })
      // v7: S.esterni = insiemeEsterni(operai) → numeri della squadra senza Esterni e senza capitoli Esterni
      var rie = riepilogoCommessa(c, capC, ass, cal, viaggioIncluso, S.esterni)
      var finita = c.stato === 'Finito'

      // Ore da pianificare (punto 5)
      // (una riparazione ancora senza date sta in coda: non è un'ora «mancante»)
      var inCoda = c.tipo === 'Riparazione' && !assC.length
      if (!c.interna && !finita && rie.nCapitoliSquadra && !inCoda) {
        if (rie.residue > 1e-9) push('residuo', 'r|' + c.id + '|' + rie.residue, c.numero + ' ' + c.nome + ': mancano ' + fmtOre(rie.residue) + ' non pianificate', rie.fine || c.data_inizio, { commessa_id: c.id })
        else if (rie.residue < -1e-9) push('residuo', 'r|' + c.id + '|' + rie.residue, c.numero + ' ' + c.nome + ': pianificate ' + fmtOre(-rie.residue) + ' oltre il preventivo', rie.fine, { commessa_id: c.id })
      }
      // v7: ore degli Esterni (capitoli 👷 Esterni) ancora da assegnare: solo avviso, si assegnano a mano
      var rE = rie.esterni
      if (!c.interna && !finita && rE.nCapitoli && S.esterni) {
        if (rE.residue > 1e-9) push('residuoEst', 're|' + c.id + '|' + rE.residue, c.numero + ' ' + c.nome + ': mancano ' + fmtOre(rE.residue) + ' degli Esterni da assegnare (scheda della commessa → «Assegna a…»)', rE.fine || rie.fine || c.data_inizio, { commessa_id: c.id })
        else if (rE.residue < -1e-9) push('residuoEst', 're|' + c.id + '|' + rE.residue, c.numero + ' ' + c.nome + ': Esterni pianificati ' + fmtOre(-rE.residue) + ' oltre le ore Esterni del preventivo', rE.fine, { commessa_id: c.id })
      }
      // Legame con Anagrafiche (solo per commesse passate da unisciCantieri)
      if (!c.interna && !finita) {
        if (c.cantiereMancante) {
          push('collega', 'cm|' + c.id, c.numero + ' ' + c.nome + ': la commessa collegata non si trova più in Anagrafiche. Apri la scheda e collegala di nuovo.', null, { commessa_id: c.id })
        } else if (c.collegata === false && !c.cantiere_id) {
          push('collega', 'cl|' + c.id, c.numero + ' ' + c.nome + ' non è collegata a una commessa di Anagrafiche: nome, numero e indirizzo sono quelli vecchi. Apri la scheda e scegli la commessa.', null, { commessa_id: c.id })
        }
      }
      if (!assC.length) return

      // Stato della commessa in Anagrafiche: SOLO avvisi, il Calendario non lo cambia mai
      if (c.collegata && !c.interna && c.cantiere_tipo !== 'interno' && !finita) {
        var oggiC = S.oggi || oggiIso()
        var dateC = assC.map(function (a) { return a.data }).sort()
        var primo = dateC[0], ultimo = dateC[dateC.length - 1]
        var prossimo = spostaLavorativi(cal, aggiungiGiorni(oggiC, 1), 0)
        var sc = statoCommessa(c.stato_commessa)
        var statoTxt = sc.gruppo === 'senza' ? 'nessuno' : '«' + sc.icona + ' ' + sc.parola + '»'
        if (primo <= prossimo && ultimo >= oggiC && sc.chiave !== 'lavoro_in_corso') {
          var quando = primo > oggiC ? 'inizia ' + (primo === aggiungiGiorni(oggiC, 1) ? 'domani, ' : '') + fmtGiorno(primo)
            : primo === oggiC ? 'inizia oggi' : 'è iniziata ' + fmtGiorno(primo)
          push('inizio', 'in|' + c.id + '|' + primo + '|' + (c.stato_commessa || ''), c.numero + ' ' + c.nome + ' ' + quando +
            ', ma in Anagrafiche non è «🔨 Lavoro in corso» (stato: ' + statoTxt + '). Il Calendario non cambia lo stato da solo: se è giusto, cambialo tu (scheda della commessa → «✏️ Cambia stato», o in Anagrafiche).', primo, { commessa_id: c.id })
        }
        if (sc.gruppo === 'chiuso') {
          var future = dateC.filter(function (d) { return d >= oggiC })
          if (future.length) {
            push('chiusa', 'ch|' + c.id + '|' + c.stato_commessa + '|' + future.length, c.numero + ' ' + c.nome + ' è ' + statoTxt + ' in Anagrafiche, ma ha ancora ' +
              future.length + (future.length === 1 ? ' assegnazione' : ' assegnazioni') + ' da oggi in poi (dal ' + fmtGiorno(future[0]) + '). Controlla il piano o lo stato in Anagrafiche.', future[0], { commessa_id: c.id })
          }
        }
      }

      // 6. dentro una chiusura: solo se almeno un'assegnazione cade dentro
      // (le "ferie da recuperare" sono già una scelta fatta, non contano)
      if (!finita) {
        cal.chiusure.forEach(function (ch) {
          // v8: le righe degli Esterni non contano (non hanno le nostre chiusure)
          var dentro = senzaEsterni(assC, S.esterni).filter(function (a) { return a.data >= ch.dal && a.data <= ch.al && !(a.nota && /ferie da recuperare/i.test(a.nota)) })
          if (dentro.length) {
            var gd = Array.from(new Set(dentro.map(function (a) { return a.data }))).sort()
            push(6, '6|' + c.id + '|' + ch.dal + '|' + ch.al + '|' + gd.join(','),
              c.numero + ' ' + c.nome + ': ' + gd.length + (gd.length === 1 ? ' giorno pianificato' : ' giorni pianificati') + ' dentro la chiusura ' +
              (ch.motivo ? '«' + ch.motivo + '» ' : '') + 'dal ' + fmtDataAnno(ch.dal) + ' al ' + fmtDataAnno(ch.al) + ' (' + gd.map(fmtGiorno).join(', ') + ')',
              ch.dal, { commessa_id: c.id, chiusura: ch, azioni: [
                { id: 'sposta_dopo', etichetta: 'Sposta tutto dopo la chiusura' },
                { id: 'interrompi', etichetta: 'Interrompi e riprendi dopo' },
                { id: 'lavora_durante', etichetta: 'Qualcuno lavora durante la chiusura' }
              ] })
          }
        })
      }

      // Spostata fra estate e inverno: le ore sono rimaste quelle di prima
      if (c.periodo_cambiato && !finita && !c.interna) {
        push('periodo', 'p|' + c.id + '|' + rie.inizioTutte + '|' + rie.fineTutte, c.numero + ' ' + c.nome + ' è stata spostata fra estate e inverno: ' +
          'le ore di ogni giorno sono rimaste quelle di prima (' + fmtGiorno(rie.inizioTutte) + ' – ' + fmtGiorno(rie.fineTutte) + ')', rie.inizioTutte,
          { commessa_id: c.id, azioni: [{ id: 'ricalcola', etichetta: 'Ricalcola con le ore del nuovo periodo' }] })
      }

      // 7. previsto / ora
      var prev = (S.previste || []).filter(function (a) { return a.commessa_id === c.id })
      if (prev.length && STATI_ATTIVI.indexOf(c.stato) >= 0) {
        differenzePreviste(prev, assC, nomeChiave).forEach(function (d) {
          push(7, '7|' + c.id + '|' + d.data + '|' + d.previsto + '|' + d.ora, c.numero + ', ' + fmtGiorno(d.data) + ': previsto ' + d.previsto + ' · ora ' + d.ora,
            d.data, { commessa_id: c.id })
        })
      }

      // 8 e 9. ultimo giorno
      if (!c.interna && !finita && rie.ultimoGiorno && rie.residue <= 1e-9 && rie.orePreventivo > 0) {
        var ug = rie.ultimoGiorno
        if (ug.oreLibere > 1e-9) {
          var uguali = ug.persone.every(function (x) { return Math.abs(x.libere - ug.persone[0].libere) < 1e-9 })
          var testa = ug.persone.length > 1
            ? (uguali ? ' (' + fmtNum(ug.persone[0].libere, 2) + ' a testa)' : ' (' + ug.persone.map(function (x) { return nomeChiave(x.chiave) + ' ' + fmtNum(x.libere, 2) }).join(', ') + ')')
            : ''
          var proposte = []
          ;(S.riparazioniInCoda || []).forEach(function (r) {
            if (r.oreStimate > 0 && r.oreStimate <= ug.oreLibere + 1e-9) proposte.push({ id: 'riparazione', commessa_id: r.id, etichetta: 'Riparazione ' + r.numero + ' ' + r.nome + ' · ' + fmtOre(r.oreStimate) + (r.indirizzo ? ' · ' + r.indirizzo : '') })
          })
          proposte.push({ id: 'magazzino', etichetta: 'Magazzino' })
          var succ = commessaSuccessiva(c, rie, commesse, ass)
          if (succ) proposte.push({ id: 'anticipa', commessa_id: succ.id, etichetta: 'Anticipa il cantiere successivo (' + succ.numero + ' ' + succ.nome + ')' })
          else proposte.push({ id: 'anticipa', commessa_id: null, etichetta: 'Anticipa il cantiere successivo (nessuno trovato)' })
          push(8, '8|' + c.id + '|' + ug.data + '|' + ug.oreLibere, c.numero + ' · ultimo giorno ' + fmtGiorno(ug.data) + ': ' + fmtOre(ug.oreLavoro) + ' di lavoro, ' +
            fmtOre(ug.oreLibere) + ' libere' + testa, ug.data, { commessa_id: c.id, azioni: proposte })
        }
        // 9. poche ore: l'ultimo giorno è meno di metà della giornata
        if (ug.oreLavoro < ug.capacita * ug.persone.length / 2 - 1e-9 && rie.giorni >= 2) {
          var op = opzioniPocheOre({ commessa: c, assTutte: ass, cal: cal, commesse: commesse, viaggioIncluso: viaggioIncluso, maxSettimanale: max, esterni: S.esterni })
          if (op) {
            var az = [{ id: 'opzione_a', etichetta: 'A: ' + op.A.testo }]
            if (op.B) az.push({ id: 'opzione_b', etichetta: 'B (eccezione): ' + op.B.testo })
            push(9, '9|' + c.id + '|' + ug.data + '|' + ug.oreLavoro, c.numero + ': dopo l\'ultimo giorno pieno restano ' + fmtOre(ug.oreLavoro) +
              ' che non riempiono una giornata (' + fmtGiorno(ug.data) + ')', ug.data, { commessa_id: c.id, azioni: az, opzioni: op })
          }
        }
      }

      // 12. cantiere confermato senza persone
      if (STATI_ATTIVI.indexOf(c.stato) >= 0 && !c.interna) {
        var buchi = []
        for (var d = rie.inizioTutte; d && d <= rie.fineTutte; d = aggiungiGiorni(d, 1)) {
          // v7: un giorno con solo un Esterno in cantiere non è «nessuno in cantiere»
          if (eLavorativo(cal, d) && rie.dateTutte.indexOf(d) < 0) buchi.push(d)
        }
        if (buchi.length) {
          push(12, '12|' + c.id + '|' + buchi.join(','), c.numero + ' ' + c.nome + ' è ' + c.stato.toLowerCase() + ' ma nessuno è in cantiere: ' +
            buchi.slice(0, 6).map(fmtGiorno).join(', ') + (buchi.length > 6 ? ' e altri ' + (buchi.length - 6) : ''), buchi[0], { commessa_id: c.id })
        }
      }
    })

    // 10. finito prima
    commesse.forEach(function (c) {
      if (c.stato !== 'Finito' || !c.finito_il || !c.fine_pianificata || c.finito_il >= c.fine_pianificata) return
      var giorniLib = giorniLavorativiFra(cal, aggiungiGiorni(c.finito_il, 1), c.fine_pianificata)
      var rie = { fine: c.finito_il }
      var succ = commessaSuccessiva(c, rie, commesse, ass)
      var az = []
      if (succ) az.push({ id: 'anticipa', commessa_id: succ.id, giorni: giorniLib, etichetta: 'Anticipa ' + succ.numero + ' ' + succ.nome + ' di ' + fmtGiorniLavorativi(giorniLib) })
      else az.push({ id: 'anticipa', commessa_id: null, etichetta: 'Anticipa la commessa successiva (nessuna trovata)' })
      az.push({ id: 'riparazione', commessa_id: null, etichetta: 'Riparazione in coda' })
      az.push({ id: 'magazzino', etichetta: 'Magazzino' })
      push(10, '10|' + c.id + '|' + c.finito_il, c.numero + ' ' + c.nome + ' finito il ' + fmtGiorno(c.finito_il) + ', prima del previsto (' +
        fmtGiorno(c.fine_pianificata) + '): ' + fmtGiorniLavorativi(giorniLib) + (giorniLib === 1 ? ' libero' : ' liberi'), c.finito_il, { commessa_id: c.id, azioni: az })
    })

    // 11. persona senza lavoro (da oggi per l'orizzonte), raggruppato per settimana
    var oggi = S.oggi || oggiIso()
    var orizzonte = S.orizzonteGiorni || 28
    // v6: gli Esterni non sono «senza lavoro»: lavorano per la loro ditta
    ;(S.persone || []).filter(function (p) { return !eEsterno(p) }).forEach(function (p) {
      var perSett = {}
      for (var i = 0; i < orizzonte; i++) {
        var d = aggiungiGiorni(oggi, i)
        if (!eLavorativo(cal, d)) continue
        if (assenzaDi(S.assenze, p.id, d)) continue
        if (p.data_fine_rapporto && d > p.data_fine_rapporto) continue
        if (carico[p.id + '|' + d]) continue
        var l = lunediDi(d)
        ;(perSett[l] = perSett[l] || []).push(d)
      }
      Object.keys(perSett).sort().forEach(function (l) {
        var g = perSett[l]
        push(11, '11|' + p.id + '|' + g.join(','), p.nome + ' senza lavoro: ' + g.map(fmtGiorno).join(', '), g[0], { persona_id: p.id })
      })
    })

    // v11: chi è in archivio ma ha ancora giornate dopo l'ultimo giorno. Niente si toglie da solo.
    var dopoFine = {}
    ass.forEach(function (a) {
      if (a.persona_id && S.archivio && S.archivio[a.persona_id] && !giornataStorica(a, S.archivio, oggi)) (dopoFine[a.persona_id] = dopoFine[a.persona_id] || []).push(a.data)
    })
    Object.keys(dopoFine).forEach(function (pid) {
      var g = Array.from(new Set(dopoFine[pid])).sort()
      push('archivio', 'archivio|' + pid + '|' + g.join(','), nomePersona(pid) + ': ' + testoArchivio(S.archivio[pid], oggi) + ', ma ha ancora ' + g.length + (g.length === 1 ? ' giornata' : ' giornate') +
        ' nel piano: ' + g.map(fmtGiorno).join(', ') + '. Toglile o passale a un altro.', g[0], { persona_id: pid })
    })

    if (S.meteoVuoto && !meteoAvvisato) {
      push('meteo', 'meteo|vuoto', 'Dati pioggia mancanti: la tabella dei valori normali MeteoSvizzera è vuota, il margine pioggia non si può calcolare', null)
    }

    var ign = {}; (S.ignorati || []).forEach(function (k) { ign[k] = 1 })
    out.forEach(function (a) { a.ignorato = !!ign[a.chiave] })
    out.sort(function (x, y) { return (x.data || '9999') < (y.data || '9999') ? -1 : (x.data || '9999') > (y.data || '9999') ? 1 : 0 })
    return out
  }
  // La commessa che viene dopo: la prima che inizia dopo la fine di questa e
  // ha almeno una persona in comune (se nessuna in comune, la prima che inizia dopo).
  function commessaSuccessiva(c, rie, commesse, ass) {
    var persone = new Set(ass.filter(function (a) { return a.commessa_id === c.id && a.persona_id }).map(function (a) { return a.persona_id }))
    var cand = []
    commesse.forEach(function (x) {
      if (x.id === c.id || x.stato === 'Finito' || x.interna) return
      var ax = ass.filter(function (a) { return a.commessa_id === x.id })
      if (!ax.length) return
      var inizio = ax.map(function (a) { return a.data }).sort()[0]
      if (inizio <= rie.fine) return
      var comune = ax.some(function (a) { return persone.has(a.persona_id) })
      cand.push({ c: x, inizio: inizio, comune: comune })
    })
    cand.sort(function (a, b) { return (b.comune - a.comune) || (a.inizio < b.inizio ? -1 : 1) })
    return cand.length ? cand[0].c : null
  }

  // ── Viste ─────────────────────────────────────────────────────────────────
  // Giorni da mostrare: settimana (lun-dom), mese, 3 mesi
  function intervalloVista(zoom, ancora) {
    if (zoom === 'settimana') { var l = lunediDi(ancora); return { dal: l, al: aggiungiGiorni(l, 6) } }
    var a = anno(ancora), m = mese(ancora)
    var dal = isoDa(a, m, 1)
    if (zoom === 'mese') return { dal: dal, al: isoDa(a, m, giorniNelMese(a, m)) }
    var m3 = m + 2, a3 = a
    if (m3 > 12) { m3 -= 12; a3++ }
    return { dal: dal, al: isoDa(a3, m3, giorniNelMese(a3, m3)) }
  }
  function spostaVista(zoom, ancora, verso) {
    if (zoom === 'settimana') return aggiungiGiorni(ancora, 7 * verso)
    var a = anno(ancora), m = mese(ancora) + (zoom === 'mese' ? 1 : 3) * verso
    while (m > 12) { m -= 12; a++ }
    while (m < 1) { m += 12; a-- }
    return isoDa(a, m, 1)
  }
  // I margini accettati, giorno per giorno dopo la fine (solo giorni lavorativi).
  // Restituisce [{ data, tipo:'pioggia'|'malattia'|'libero', etichetta, quota (0.5 o 1) }]
  function blocchiMargine(commessa, fine, cal) {
    if (!fine) return []
    var ma = commessa.margini_accettati || {}
    var voci = []
    if (ma.pioggia && ma.pioggia.stato === 'Aggiunto' && ma.pioggia.giorni > 0) voci.push({ tipo: 'pioggia', giorni: +ma.pioggia.giorni, etichetta: 'Pioggia ' + fmtNum(ma.pioggia.giorni) + ' g' })
    if (ma.malattia && ma.malattia.stato === 'Aggiunto' && ma.malattia.giorni > 0) voci.push({ tipo: 'malattia', giorni: +ma.malattia.giorni, etichetta: 'Malattia ' + fmtNum(ma.malattia.giorni) + ' g' })
    if (Number(commessa.margine_x_giorni) > 0) voci.push({ tipo: 'libero', giorni: +commessa.margine_x_giorni, etichetta: 'Margine ' + fmtNum(commessa.margine_x_giorni) + ' g' + (commessa.margine_x_nota ? ' · ' + commessa.margine_x_nota : '') })
    var out = [], d = fine, aperto = 0
    voci.forEach(function (v) {
      var resto = v.giorni, primo = true
      while (resto > 1e-9) {
        var quota
        if (aperto > 0) { quota = Math.min(aperto, resto); out.push({ data: d, tipo: v.tipo, etichetta: v.etichetta, quota: quota, primo: primo, meta: true }); aperto -= quota; resto -= quota; primo = false; continue }
        d = spostaLavorativi(cal, d, 1)
        quota = Math.min(1, resto)
        out.push({ data: d, tipo: v.tipo, etichetta: v.etichetta, quota: quota, primo: primo })
        primo = false
        resto -= quota
        aperto = 1 - quota
      }
    })
    return out
  }

  return {
    // date
    aData: aData, aIso: aIso, isoDa: isoDa, aggiungiGiorni: aggiungiGiorni, giornoSettimana: giornoSettimana,
    anno: anno, mese: mese, giorniNelMese: giorniNelMese, lunediDi: lunediDi, differenzaGiorni: differenzaGiorni,
    oggiIso: oggiIso, GIORNI_BREVI: GIORNI_BREVI, GIORNI_LUNGHI: GIORNI_LUNGHI, MESI: MESI,
    // numeri
    fmtNum: fmtNum, fmtOre: fmtOre, fmtGiorni: fmtGiorni, fmtGiorniLavorativi: fmtGiorniLavorativi, fmtGiorno: fmtGiorno, fmtDataAnno: fmtDataAnno,
    leggiNumero: leggiNumero, leggiOre: leggiOre, leggiCampoNumero: leggiCampoNumero, perEccessoMezzo: perEccessoMezzo, perDifettoMezzo: perDifettoMezzo,
    arrotonda5: arrotonda5,
    // calendario
    pasqua: pasqua, festiviTicino: festiviTicino, periodoInvernoProposto: periodoInvernoProposto,
    IMPOSTAZIONI_BASE: IMPOSTAZIONI_BASE, creaCalendario: creaCalendario, periodoInverno: periodoInverno,
    eInverno: eInverno, festivo: festivo, festiviAnno: festiviAnno, chiusuraDi: chiusuraDi, infoGiorno: infoGiorno,
    eLavorativo: eLavorativo, oreBase: oreBase, oreGiornataCommessa: oreGiornataCommessa, oreCantiere: oreCantiere,
    spostaLavorativi: spostaLavorativi, giorniLavorativiFra: giorniLavorativiFra,
    // pianificazione
    chiavePersona: chiavePersona, assenzaDi: assenzaDi,
    dividiInMezzore: dividiInMezzore, riempiAutomatico: riempiAutomatico, sommaOre: sommaOre,
    riepilogoCommessa: riepilogoCommessa, caricoGiorno: caricoGiorno,
    // margini
    marginePioggia: marginePioggia, margineMalattia: margineMalattia, malattiaMese: malattiaMese,
    giorniLavorativiMese: giorniLavorativiMese, squadraMalattia: squadraMalattia,
    // piani
    rimappa: rimappa, pianoSposta: pianoSposta, pianoSpostaDopoChiusura: pianoSpostaDopoChiusura, riepilogoSpostamento: riepilogoSpostamento, pianoInterrompi: pianoInterrompi,
    pianoLavoraDurante: pianoLavoraDurante, pianoFinitoIl: pianoFinitoIl,
    chiusureNelPeriodo: chiusureNelPeriodo, riempiConChiusura: riempiConChiusura, cambiaPeriodo: cambiaPeriodo, pianoRicalcola: pianoRicalcola,
    eliminazioneCommessa: eliminazioneCommessa, CARATTERI_CODICE: CARATTERI_CODICE, codiceTogli: codiceTogli, codiceGiusto: codiceGiusto, capitoloRiparazione: capitoloRiparazione, opzioniPocheOre: opzioniPocheOre,
    differenzePreviste: differenzePreviste, commessaSuccessiva: commessaSuccessiva,
    // commesse da Anagrafiche
    STATI_COMMESSA: STATI_COMMESSA, statoCommessa: statoCommessa, testoStato: testoStato, STATI_CHIUSI: STATI_CHIUSI, STATI_LAVORO: STATI_LAVORO,
    indirizzoCantiere: indirizzoCantiere, daPianificare: daPianificare, cercaCommesse: cercaCommesse,
    pulito: pulito, unisciCantieri: unisciCantieri, commessePianificabili: commessePianificabili, senzaStatoDaMettere: senzaStatoDaMettere, TESTO_SENZA_STATO: TESTO_SENZA_STATO, cercaCantiere: cercaCantiere,
    commessaChiusa: commessaChiusa, personeAttive: personeAttive,
    // «📋 Elenco» (v14)
    elencoCommesse: elencoCommesse, clienteDi: clienteDi, nomeContatto: nomeContatto, normaleRicerca: normaleRicerca,
    FILTRI_PERIODO: FILTRI_PERIODO, STATO_DA_COLLEGARE: STATO_DA_COLLEGARE, CLIENTE_NON_LEGGIBILE: CLIENTE_NON_LEGGIBILE,
    // v15: spunte e gruppi dell'Elenco, cambio stato
    ORDINE_ELENCO: ORDINE_ELENCO, FILTRI_STATO_ELENCO: FILTRI_STATO_ELENCO, STATI_ELENCO_BASE: STATI_ELENCO_BASE, STATI_ARCHIVIO_ELENCO: STATI_ARCHIVIO_ELENCO,
    statiElenco: statiElenco, intervalloPeriodoElenco: intervalloPeriodoElenco, statoPerChiave: statoPerChiave,
    programmaDi: programmaDi, testoMese: testoMese, richiestaCambioStato: richiestaCambioStato, TESTO_NIENTE_DA_CAMBIARE: TESTO_NIENTE_DA_CAMBIARE, erroreCambioStato: erroreCambioStato, rispostaCambioStato: rispostaCambioStato, TESTO_FUNZIONE_MANCA: TESTO_FUNZIONE_MANCA,
    inArchivio: inArchivio, testoArchivio: testoArchivio, personeArchivio: personeArchivio, insiemeArchivio: insiemeArchivio, giornataStorica: giornataStorica,
    // Esterni (v6)
    RAPPORTO_ESTERNO: RAPPORTO_ESTERNO, eEsterno: eEsterno, insiemeEsterni: insiemeEsterni, gruppiPersone: gruppiPersone,
    nomeDitta: nomeDitta, dittaDi: dittaDi, etichettaEsterno: etichettaEsterno, senzaEsterni: senzaEsterni,
    DITTA_NON_LEGGIBILE: DITTA_NON_LEGGIBILE, DITTA_NON_INDICATA: DITTA_NON_INDICATA,
    // capitoli Esterni e «Assegna a…» (v7)
    soloEsterni: soloEsterni, capitoliSquadra: capitoliSquadra, capitoliEsterni: capitoliEsterni, oreSquadra: oreSquadra,
    oreEsterni: oreEsterni, giornoEsterno: giornoEsterno, primoGiornoEsterno: primoGiornoEsterno, pianoEsterno: pianoEsterno,
    // avvisi e viste
    TIPI_AVVISO: TIPI_AVVISO, calcolaAvvisi: calcolaAvvisi, intervalloVista: intervalloVista,
    spostaVista: spostaVista, blocchiMargine: blocchiMargine
  }
})
