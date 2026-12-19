// Jamais à sec — application (version 1)
// Les prix viennent des fichiers publiés toutes les 15 min sur GitHub Pages ; tout le calcul se fait dans le téléphone.

import { analyser, departementsUtiles, distanceKm, tendance } from './calcul.js';

// =================== RÉGLAGES ===================
const PARAMS = new URLSearchParams(location.search);
const DONNEES = (PARAMS.get('donnees') || 'https://studiosebdesign.github.io/jamais-a-sec/data').replace(/\/$/, '');
const GEOCODAGE = 'https://data.geopf.fr/geocodage/search';
const PRIX_RECENT_H = 48; // au-delà, un prix n'est jamais présenté comme un bon plan

const CARBUS = [
  { id: 'gazole', n: 'Gazole' }, { id: 'e10', n: 'SP95-E10' }, { id: 'sp95', n: 'SP95' },
  { id: 'sp98', n: 'SP98' }, { id: 'e85', n: 'E85' }, { id: 'gplc', n: 'GPLc' }
];
const NIVEAUX = [{ n: 'Vide', v: 0.05 }, { n: '1/4', v: 0.25 }, { n: '1/2', v: 0.5 }, { n: '3/4', v: 0.75 }];
const RAYONS = [5, 10, 15, 20];
const SILHOUETTES = [
  { n: 'Citadine', ex: 'Clio, 208, Yaris', l: 40, d: 'M16 26 V19 Q16 15 20 14 L27 6 H45 Q49 6 51 10 L54 17 V26 Z', w: 'M29 13 L32 9 H44 L46 13 Z', r: [24, 47] },
  { n: 'Compacte', ex: 'Golf, 308, Mégane', l: 50, d: 'M5 26 V19 Q5 15 10 14 L20 7 H42 Q46 7 50 11 L58 14 Q66 15 66 20 V26 Z', w: 'M22 13 L26 9 H41 L46 13 Z', r: [16, 55] },
  { n: 'SUV · Berline', ex: '3008, Qashqai', l: 55, d: 'M6 26 V15 Q6 11 11 10 L18 3 H48 Q52 3 55 7 L60 10 Q66 11 66 16 V26 Z', w: 'M20 9 L23 6 H47 L52 9 Z', r: [18, 54] },
  { n: 'Grand SUV · Monospace', ex: 'Espace, Kodiaq', l: 65, d: 'M4 26 V11 Q4 5 10 4 L15 2 H60 Q67 2 68 9 V26 Z', w: 'M17 8 L19 5 H60 Q64 5 64 8 Z', r: [16, 57] }
];

// =================== PRÉFÉRENCES (gardées dans le téléphone) ===================
const DEFAUT = { accueilFait: false, carbu: 'gazole', res: 50, niv: 0.25, conso: 6.0, rayon: 15, habId: null, trajet: null, depart: null, mode: 'autour', position: null, lieux: { maison: null, ecole: null, travail: null } };
let P = { ...DEFAUT };
try { P = { ...DEFAUT, ...JSON.parse(localStorage.getItem('jas-prefs') || '{}') }; } catch (e) {}
// Mes lieux : Maison, École, Travail (ancien « trajet régulier » repris automatiquement)
const LIEUX = [{ cle: 'maison', nom: 'Maison' }, { cle: 'ecole', nom: 'École' }, { cle: 'travail', nom: 'Travail' }];
P.lieux = { maison: null, ecole: null, travail: null, ...(P.lieux || {}) };
if (P.trajet && !P.trajet.cle) {
  const cle = P.trajet.nom === 'École' ? 'ecole' : P.trajet.nom === 'Travail' ? 'travail' : null;
  if (cle && !P.lieux[cle]) { P.lieux[cle] = { label: P.trajet.label, ville: P.trajet.ville, lat: P.trajet.lat, lng: P.trajet.lng }; P.trajet.cle = cle; }
}
/** Point de départ du calcul : en « Sur ma route », le départ choisi (sinon ma position). */
function depart() { return P.mode === 'trajet' && P.trajet && P.depart ? P.depart : P.position; }
function sauver() { try { localStorage.setItem('jas-prefs', JSON.stringify(P)); } catch (e) {} }

// État de la session
const S = { index: null, stations: [], depsCharges: new Map(), tendances: null, horsLigne: false, chargement: false, erreur: null, vol: null, passager: false, T: 1, installer: null };

// =================== OUTILS ===================
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[c]));
const euros = n => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toFixed(2).replace('.', ',') + ' €';
// Montant sans signe : on dit en toutes lettres si c'est une économie ou une perte
const montant = n => Math.abs(n).toFixed(2).replace('.', ',') + ' €';
const p3 = n => n.toFixed(3).replace('.', ',');
const km = n => (Math.round(n * 10) / 10).toString().replace('.', ',') + ' km';
const litres = v => String(v).replace('.', ',') + ' L';
const nomCarbu = c => CARBUS.find(x => x.id === (c || P.carbu)).n;
const nomCarbuTexte = c => (c || P.carbu) === 'gazole' ? 'gazole' : nomCarbu(c);
const arrondi = v => Math.round(v * 2) / 2;
const volume = () => S.vol ?? arrondi(P.res * (1 - P.niv));
const maintenantMin = () => Math.round(Date.now() / 60000);
const PETITS = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'et', 'à', 'au', 'aux', 'sur', 'en', 'sous']);
function titre(t) {
  const m = String(t || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return m.replace(/(^|[\s\-'’(])([a-zàâäéèêëîïôöùûüç])/g, (x, a, b, i) => {
    const mot = m.slice(i + a.length).split(/[\s\-'’(]/)[0];
    return a + (i > 0 && PETITS.has(mot) && a === ' ' ? b : b.toUpperCase());
  }).replace(/\b(rn|rd|zac|za|zi|cc)\b/gi, x => x.toUpperCase());
}
// Avec l'enseigne (OpenStreetMap) quand on la connaît, sinon l'adresse
const adresse = s => (s.adr ? titre(s.adr) + ', ' : '') + titre(s.ville);
const nomStation = s => s.m ? s.m + ' · ' + titre(s.ville) : adresse(s);
function depuis(min) {
  if (min < 60) return 'il y a ' + Math.max(1, Math.round(min)) + ' min';
  if (min < 1440) return 'il y a ' + Math.round(min / 60) + ' h';
  return 'il y a ' + Math.round(min / 1440) + ' j';
}
function etiquetteAge(min) {
  if (min <= 180) return `<span class="age a1">${depuis(min)}</span>`;
  if (min <= PRIX_RECENT_H * 60) return `<span class="age a2">${depuis(min)}</span>`;
  return `<span class="age a3">${Math.round(min / 1440)} j · à confirmer</span>`;
}
// =================== CURSEURS : partie gauche remplie ===================
function remplir(r) { const min = +r.min || 0, max = +r.max || 100; r.style.setProperty('--p', ((r.value - min) / (max - min) * 100) + '%'); }
document.addEventListener('input', e => { if (e.target.matches?.('input[type=range]')) remplir(e.target); }, true);
new MutationObserver(() => document.querySelectorAll('input[type=range]').forEach(remplir)).observe(document.body, { childList: true, subtree: true });

// =================== HORAIRES ===================
const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const heure = m => { m = m % 1440; const h = Math.floor(m / 60), mn = m % 60; return h + ' h' + (mn ? ' ' + String(mn).padStart(2, '0') : ''); };
const heureFin = m => m >= 1439 ? 'minuit' : heure(m);
/** État d'ouverture maintenant : { etat: 'ouvert' | 'ferme' | 'inconnu', texte } */
function ouverture(s, date = new Date()) {
  if (s.ferm) return { etat: 'ferme', texte: 'Fermée temporairement' };
  const o = s.o;
  const auto = s.h24 ? ' · automate 24 h/24 (carte bancaire)' : '';
  if (!o) return s.h24 ? { etat: 'ouvert', texte: 'Automate 24 h/24 (carte bancaire)' } : { etat: 'inconnu', texte: 'Horaires non communiqués' };
  const j = (date.getDay() + 6) % 7, m = date.getHours() * 60 + date.getMinutes();
  // Plages d'aujourd'hui et débordement de la veille après minuit
  const plages = [];
  const ajout = (jour, decal) => { const p = o[jour]; if (!Array.isArray(p)) return; for (let i = 0; i < p.length; i += 2) { const a = p[i], b = p[i + 1] <= p[i] ? p[i + 1] + 1440 : p[i + 1]; plages.push([a + decal, b + decal]); } };
  ajout((j + 6) % 7, -1440); ajout(j, 0);
  const encours = plages.find(([a, b]) => m >= a && m < b);
  if (encours) return { etat: 'ouvert', texte: (encours[1] - encours[0] >= 1439 ? 'Ouvert 24 h/24' : 'Ouvert · ferme à ' + heureFin(encours[1])) };
  // Prochaine ouverture sur 7 jours
  for (let k = 0; k < 7; k++) {
    const p = o[(j + k) % 7];
    if (!Array.isArray(p)) continue;
    for (let i = 0; i < p.length; i += 2) {
      if (k === 0 && p[i] <= m) continue;
      const quand = k === 0 ? 'à ' + heure(p[i]) : k === 1 ? 'demain à ' + heure(p[i]) : JOURS[(j + k) % 7] + ' à ' + heure(p[i]);
      return { etat: s.h24 ? 'ouvert' : 'ferme', texte: (s.h24 ? 'Boutique fermée' : 'Fermé') + ' · ouvre ' + quand + auto, court: s.h24 ? 'Automate 24 h/24 · boutique fermée' : 'Fermé · ouvre ' + quand };
    }
  }
  return { etat: s.h24 ? 'ouvert' : 'inconnu', texte: s.h24 ? 'Automate 24 h/24 (carte bancaire)' : 'Horaires non communiqués' };
}
function htmlHoraires(s) {
  if (!s.o) return '';
  const auj = (new Date().getDay() + 6) % 7;
  return `<table class="horaires">${s.o.map((p, i) => `<tr${i === auj ? ' class="auj"' : ''}><th>${JOURS[i]}</th><td>${
    p === 0 ? 'Fermé' : !Array.isArray(p) ? '—' : p.reduce((t, v, k) => k % 2 ? t : t.concat(heure(v) + ' – ' + heureFin(p[k + 1])), []).join(', ')}</td></tr>`).join('')}</table>
    ${s.h24 ? '<p class="gris" style="font-size:13px;margin:6px 0 0">Automate 24 h/24 : carburant disponible par carte bancaire en dehors de ces horaires.</p>' : ''}`;
}

function ageCourt(min) { return min < 60 ? Math.round(min) + ' min' : min < 1440 ? Math.round(min / 60) + ' h' : Math.round(min / 1440) + ' j'; }
function departementDe(cp) {
  const c = String(cp || '').padStart(5, '0');
  if (c.startsWith('97') || c.startsWith('98')) return c.slice(0, 3);
  if (c.startsWith('20')) return parseInt(c, 10) < 20200 ? '2A' : '2B';
  return c.slice(0, 2);
}
function toast(txt) { const t = document.getElementById('toast'); t.textContent = txt; t.classList.add('ouvert'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('ouvert'), 2800); }

const IC_GO = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="3 11 22 2 13 21 11 13 3 11"/></svg>';
const IC_PARTAGE = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.6" y1="13.5" x2="15.4" y2="17.5"/><line x1="15.4" y1="6.5" x2="8.6" y2="10.5"/></svg>';
const IC_DANGER = '<svg width="58" height="52" viewBox="0 0 64 58" aria-hidden="true" style="flex:none"><path d="M32 4 L60 54 L4 54 Z" fill="#FFCC00" stroke="#FFCC00" stroke-width="6" stroke-linejoin="round"/><path d="M32 14 L52 50 L12 50 Z" fill="#FFCC00" stroke="#111" stroke-width="3" stroke-linejoin="round"/><rect x="29.5" y="24" width="5" height="14" rx="2" fill="#111"/><circle cx="32" cy="43.5" r="2.8" fill="#111"/></svg>';
const IC_VOYANT = '<svg class="voyant" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 21V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v16"/><path d="M2.5 21h14"/><rect x="7" y="6" width="5" height="4" rx=".6" fill="currentColor" stroke="none"/><path d="M15 10h1.5a1.5 1.5 0 0 1 1.5 1.5V16a1.5 1.5 0 0 0 3 0V8.5L18.5 6"/></svg>';
const IC_INFO = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="11" x2="12" y2="17"/><circle cx="12" cy="7.5" r=".6" fill="currentColor"/></svg>';
const IC_HORS = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><line x1="2" y1="2" x2="22" y2="22"/><path d="M8.5 16.5a5 5 0 0 1 7 0M5 12.6a10 10 0 0 1 5.2-2.6M19 12.6a10 10 0 0 0-2-1.5M2 8.8a15 15 0 0 1 4.2-2.7M22 8.8A15 15 0 0 0 10.7 5"/><circle cx="12" cy="20" r="1" fill="currentColor"/></svg>';

// =================== POSITION ===================
function positionGPS() {
  return new Promise((ok, ko) => {
    if (!('geolocation' in navigator)) return ko(new Error('indisponible'));
    navigator.geolocation.getCurrentPosition(
      async p => {
        const pos = { lat: p.coords.latitude, lng: p.coords.longitude, label: 'Ma position', source: 'gps', quand: Date.now() };
        try { // nom de la commune, pour l'affichage
          const r = await fetch(`https://data.geopf.fr/geocodage/reverse?lon=${pos.lng}&lat=${pos.lat}&limit=1&index=address`);
          const j = await r.json(); const c = j.features?.[0]?.properties?.city; if (c) pos.label = c;
        } catch (e) {}
        ok(pos);
      },
      e => ko(e), { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 });
  });
}
async function rechercherLieu(q) {
  const u = `${GEOCODAGE}?q=${encodeURIComponent(q)}&limit=6&autocomplete=1`;
  const r = await fetch(u);
  if (!r.ok) throw new Error('géocodage ' + r.status);
  const j = await r.json();
  return (j.features || []).map(f => ({
    label: f.properties.label, ville: f.properties.city || f.properties.name, cp: f.properties.postcode,
    lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1]
  }));
}
// Vrai si le navigateur a déjà l'autorisation (pas de nouvelle question à l'ouverture)
async function gpsAutorise() {
  try { const r = await navigator.permissions.query({ name: 'geolocation' }); return r.state === 'granted'; } catch (e) { return false; }
}
// Surveille la vitesse pour l'écran « Vous roulez »
function surveillerConduite() {
  if (!('geolocation' in navigator) || surveillerConduite.id != null) return;
  surveillerConduite.id = navigator.geolocation.watchPosition(p => {
    if (!S.passager && p.coords.speed != null && p.coords.speed > 6) document.getElementById('conduite').classList.add('ouvert');
  }, () => {}, { enableHighAccuracy: false, maximumAge: 10000 });
}

// =================== DONNÉES ===================
async function lireJSON(url) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + url);
  if (r.headers.get('x-jas-cache')) S.horsLigne = true;
  return r.json();
}
async function chargerDonnees() {
  if (!P.position) return;
  S.chargement = true; S.erreur = null; S.horsLigne = !navigator.onLine;
  rafraichir();
  try {
    S.index = await lireJSON(DONNEES + '/index.json');
    const A = depart();
    const pts = [P.position, A];
    if (P.trajet) pts.push(P.trajet, { lat: (A.lat + P.trajet.lat) / 2, lng: (A.lng + P.trajet.lng) / 2 });
    const rayon = Math.max(P.rayon, 10);
    const deps = new Set();
    for (const p of pts) departementsUtiles(S.index, p.lat, p.lng, rayon).forEach(d => deps.add(d));
    const genere = S.index.genere;
    await Promise.all([...deps].map(async d => {
      const deja = S.depsCharges.get(d);
      if (deja && deja.genere === genere) return;
      const f = await lireJSON(`${DONNEES}/dep/${d}.json`);
      S.depsCharges.set(d, f);
    }));
    S.stations = [...deps].flatMap(d => S.depsCharges.get(d)?.stations || []);
    S.tendances = await lireJSON(DONNEES + '/tendances.json').catch(() => null);
  } catch (e) {
    S.erreur = navigator.onLine ? 'Impossible de charger les prix pour le moment.' : 'Pas de réseau et aucun prix enregistré sur ce téléphone.';
    console.warn(e);
  }
  S.chargement = false;
  rafraichir();
}

// =================== CALCUL ===================
function calculer(carbu = P.carbu) {
  if (!P.position || !S.stations.length) return null;
  const dest = P.mode === 'trajet' && P.trajet ? { lat: P.trajet.lat, lng: P.trajet.lng } : null;
  const A = depart();
  return analyser({
    stations: S.stations, lat: A.lat, lng: A.lng, carburant: carbu, rayonKm: P.rayon,
    volume: volume(), conso: P.conso, habituelleId: P.habId, destination: dest, maintenant: Date.now()
  });
}
const recent = x => x.ageHeures <= PRIX_RECENT_H;
const procheDe = () => (P.mode === 'trajet' && P.trajet && P.depart ? 'la plus proche du départ' : 'la plus proche de vous');
function libRef(R) {
  if (R.reference?.type === 'habituelle') return 'votre station habituelle';
  return 'la station ' + procheDe();
}
function departementUtilisateur() {
  let best = null, bd = 1e9;
  for (const s of S.stations) { const d = distanceKm(P.position.lat, P.position.lng, s.lat, s.lng); if (d < bd) { bd = d; best = s; } }
  return best ? departementDe(best.cp) : null;
}

// =================== NAVIGATION ===================
const ECRANS = ['verdict', 'radar', 'vehicule'];
let ecranActuel = '';
function aller(nom) {
  if (!ECRANS.includes(nom)) nom = 'verdict';
  ecranActuel = nom;
  ECRANS.forEach(e => document.getElementById('ecran-' + e).classList.toggle('actif', e === nom));
  document.querySelectorAll('#onglets button').forEach(b => { if (b.dataset.ecran === nom) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  rafraichir();
  if (nom === 'radar') radar.montrer(); else radar.cacher();
  document.getElementById('ecran-' + nom).scrollTop = 0;
}
function rafraichir() {
  if (ecranActuel === 'verdict') rendreVerdict();
  if (ecranActuel === 'vehicule') rendreVehicule();
  if (ecranActuel === 'radar') radar.maj();
}
document.querySelectorAll('#onglets button').forEach(b => b.addEventListener('click', () => { if (location.hash !== '#' + b.dataset.ecran) location.hash = b.dataset.ecran; else aller(b.dataset.ecran); }));
window.addEventListener('hashchange', () => { fermerFeuille(); aller(location.hash.slice(1)); });
document.addEventListener('click', e => { if (e.target.closest('[data-carbu]')) location.hash = 'vehicule'; });

// =================== FEUILLE ===================
const voile = document.getElementById('voile'), feuille = document.getElementById('feuille');
function ouvrirFeuille(t, html) {
  document.getElementById('feuille-titre').textContent = t;
  document.getElementById('feuille-corps').innerHTML = html;
  voile.classList.add('ouvert'); feuille.classList.add('ouvert'); feuille.scrollTop = 0;
  feuille.querySelector('.fermer').focus();
  return document.getElementById('feuille-corps');
}
function fermerFeuille() { voile.classList.remove('ouvert'); feuille.classList.remove('ouvert'); }
voile.addEventListener('click', fermerFeuille);
feuille.querySelector('.fermer').addEventListener('click', fermerFeuille);

// =================== VERDICT ===================
function htmlEntete(R) {
  const t = P.trajet;
  return `<div class="barre"><div class="logo">${IC_VOYANT}Jamais à sec</div><button class="puce" data-carbu style="white-space:nowrap">${nomCarbu()}</button></div>
    <div class="modes" role="group" aria-label="Où chercher">
      <button data-mode="autour" aria-pressed="${P.mode !== 'trajet' || !t}">Autour de moi</button>
      <button ${t ? 'data-mode="trajet"' : 'data-ajout-trajet'} aria-pressed="${P.mode === 'trajet' && !!t}">Sur ma route</button>
    </div>
    ${P.mode === 'trajet' && t ? `<div class="de-a">
      <button data-choisir="depart"><small>Départ</small><b>${esc(P.depart ? nomPoint(P.depart) : 'Ma position')}</b></button>
      <button class="inverser" data-inverser aria-label="Inverser départ et arrivée">⇄</button>
      <button data-choisir="arrivee"><small>Arrivée</small><b>${esc(nomPoint(t))}</b></button></div>` : `
    <button class="lien" data-position style="padding:0;font-size:14px;text-decoration:none;text-align:left">${P.position ? `Depuis : <b>${esc(P.position.label)}</b> · <u>${P.position.source === 'gps' && Date.now() - (P.position.quand || 0) > 20 * 60000 ? 'actualiser' : 'changer'}</u>` : '<u>Choisir une position</u>'}</button>`}`;
}
function htmlTendance() {
  const dep = departementUtilisateur();
  const serie = S.tendances?.deps?.[dep]?.[P.carbu]?.filter(v => typeof v === 'number') || [];
  if (serie.length < 4) {
    return `<div class="tendance stable"><div style="min-width:0"><div class="t-titre">Tendance</div><div class="t-txt">La courbe des prix apparaîtra après quelques jours de relevés.</div><div class="t-src">${nomCarbu()} · prix médian du département ${esc(dep || '')}</div></div></div>`;
  }
  const t = tendance(serie, 3);
  const cents = Math.abs(Math.round(t.variation * 100));
  const txt = t.sens === 'baisse' ? `Les prix baissent depuis 3 jours (−${cents} ct). Si vous pouvez attendre un peu, rien ne presse.`
    : t.sens === 'hausse' ? `Les prix montent depuis 3 jours (+${cents} ct). Mieux vaut faire le plein maintenant.` : 'Les prix sont stables ces derniers jours.';
  const s7 = serie.slice(-7), min = Math.min(...s7), max = Math.max(...s7), w = 120, h = 40, pad = 4;
  const pts = s7.map((v, i) => [pad + i * (w - 2 * pad) / Math.max(1, s7.length - 1), max === min ? h / 2 : pad + (max - v) * (h - 2 * pad) / (max - min)]);
  const der = pts[pts.length - 1];
  const svg = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline points="${pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${der[0]}" cy="${der[1]}" r="4.5" fill="currentColor"/></svg>`;
  return `<div class="tendance ${t.sens}"><div style="min-width:0"><div class="t-titre">${t.sens === 'baisse' ? 'Ça baisse' : t.sens === 'hausse' ? 'Ça monte' : 'C\'est stable'}</div><div class="t-txt">${txt}</div><div class="t-src">${nomCarbu()} · prix médian du département ${esc(dep)} · ${s7.length} jours</div></div>${svg}</div>`;
}
function htmlConseilE10(cible) {
  if (!['sp95', 'sp98'].includes(P.carbu)) return '';
  const e10 = cible.station.p.e10;
  if (!e10 || (maintenantMin() - e10[1]) > PRIX_RECENT_H * 60) return '';
  const eco = (cible.prix - e10[0]) * volume();
  if (eco <= 0.5) return '';
  return `<div class="conseil"><div class="c-titre">Votre voiture accepte peut-être le SP95-E10</div>
    <div class="c-txt">Ici, il est à ${p3(e10[0])} € : environ <b>${montant(eco)}</b> d'économie sur ${litres(volume())}.</div>
    <div class="deux"><button class="btn-blanc" data-e10-info style="height:48px;font-size:17px">Vérifier</button><button class="btn-noir" data-e10 style="height:48px;font-size:17px">Passer à l'E10</button></div></div>`;
}
function htmlEtat(titre, texte, bouton) {
  return `<div class="chargement">${titre === '…' ? '<div class="rond"></div>' : `<div class="t-titre">${titre}</div>`}<div>${texte}</div>${bouton || ''}</div>`;
}
function rendreVerdict() {
  const el = document.getElementById('ecran-verdict');
  let h = S.horsLigne ? `<div class="horsligne">${IC_HORS}Hors connexion · prix enregistrés ${S.index ? 'le ' + new Date(S.index.genere).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''}</div>` : '';
  const R = calculer();
  if (!R) {
    h += `<div class="haut">${htmlEntete({})}</div>`;
    if (!P.position) h += htmlEtat('Où êtes-vous ?', 'Indiquez votre position pour trouver les stations autour de vous.', '<button class="btn-noir" data-position style="width:100%">Choisir ma position</button>');
    else if (S.chargement) h += htmlEtat('…', 'Chargement des prix…');
    else if (S.erreur) h += htmlEtat('Oups', esc(S.erreur), '<button class="btn-noir" data-recharger style="width:100%">Réessayer</button>');
    else h += htmlEtat('Aucune station', 'Aucune donnée pour cette zone.');
    el.innerHTML = h; brancherVerdict(el, null); return;
  }
  if (R.tension) {
    h += `<div class="alerte">${IC_DANGER}<div><h2>Tension sur le ${nomCarbuTexte()}</h2><p>${R.nbRupture} stations sur ${R.nbStations} sont à sec ${R.mode === 'trajet' ? 'sur votre trajet' : 'dans un rayon de ' + P.rayon + ' km'}.</p></div></div>
      <div class="rassure"><b>${R.nbDisponibles}</b><span>stations encore approvisionnées. Pas besoin de faire le plein en urgence.</span></div>`;
  }
  h += `<div class="haut" ${R.tension ? 'style="padding-top:6px"' : ''}>${htmlEntete(R)}`;
  const ref = R.classement.find(x => x.verdict === 'reference');
  if (!ref) {
    h += `<div class="panneau"><div class="surtitre">Aucune station</div><div class="sous">Aucune station n'a de ${nomCarbuTexte()} disponible ${R.mode === 'trajet' ? 'sur ce trajet' : 'dans ce rayon'}. ${R.mode === 'trajet' ? '' : 'Élargissez le rayon dans « Mon véhicule ».'}</div></div></div>`;
    el.innerHTML = h; brancherVerdict(el, R); return;
  }
  const best = R.classement.find(x => x.verdict !== 'reference' && x.gain > 0 && recent(x)) || null;
  const cible = best || ref;
  const trajet = R.mode === 'trajet';
  if (best) {
    h += `<div class="panneau"><div class="surtitre">${trajet ? (best.gain > 1.5 ? 'Sur votre route' : 'Petit gain sur votre route') : (best.gain > 1.5 ? 'Ça vaut le détour' : 'Petit gain possible')}</div>
      <div class="gros">${montant(best.gain)}</div><div class="sous">d'économie sur ce plein, ${trajet ? 'détour compris' : 'aller-retour déduit'}</div></div>`;
  } else {
    h += `<div class="panneau"><div class="surtitre">${trajet ? 'Faites le plein en route' : 'Restez près de chez vous'}</div>
      <div class="gros" style="font-size:64px">${p3(ref.prix)} €</div>
      <div class="sous">Aucun détour n'est rentable pour ${litres(volume())} : ${libRef(R)} reste le meilleur choix.</div></div>`;
  }
  const age = maintenantMin() - cible.station.p[P.carbu][1];
  const dTxt = cible === ref ? (trajet ? (cible.ajoutTrajetKm < 0.3 ? 'sur la route' : '+' + km(cible.ajoutTrajetKm)) : km(cible.distanceKm)) : (trajet ? '+' + km(cible.detourKm) : km(cible.detourKm));
  const dLeg = cible === ref ? (trajet ? 'de trajet' : 'de distance') : (trajet ? 'sur le trajet' : 'de détour');
  h += `<div class="trio"><div><b>${p3(cible.prix)}</b><small>€ / litre</small></div><div><b>${dTxt}</b><small>${dLeg}</small></div>
      <div class="${age <= 180 ? 'maj-frais' : ''}"><b>${ageCourt(age)}</b><small>depuis la MAJ</small></div></div></div>
  <div class="corps">
    <div><div class="station-titre">${esc(nomStation(cible.station))}</div>${(o => o.etat !== 'inconnu' ? `<div class="ouverture petit ${o.etat}"><span class="pastille"></span><span>${esc(o.court || o.texte)}</span></div>` : '')(ouverture(cible.station))}<div class="gris">${trajet ? 'Sur votre trajet' : km(cible.distanceKm)} · ${cible === ref ? libRef(R).replace('la station', 'station').replace('votre station', 'votre station') : 'contre ' + p3(ref.prix) + ' € chez ' + esc(nomStation(ref.station)) + ', ' + (R.reference.type === 'habituelle' ? 'votre habituelle' : procheDe())}</div></div>
    <div class="actions"><button class="btn-noir" data-yaller="${esc(cible.station.id)}">${IC_GO}Y aller</button><button class="btn-blanc" data-partage="${esc(cible.station.id)}" aria-label="Alerter un proche">${IC_PARTAGE}</button></div>
    ${htmlConseilE10(cible)}
    <div class="simu"><div class="l"><label for="vol">Volume à remplir</label><output id="o-vol">${litres(volume())}</output></div>
      <input id="vol" type="range" min="5" max="${P.res}" step="0.5" value="${volume()}">
      <div class="gris" style="font-size:12px;display:flex;justify-content:space-between"><span>5 L</span><span>Réservoir ${P.res} L</span></div></div>
    ${htmlTendance()}
    ${R.habituelleIndisponible ? `<div class="neutre" style="border-width:3px;padding:10px 14px;font-size:14px"><b>Votre station habituelle n'est pas disponible</b> (en rupture, ${trajet ? 'loin du trajet' : 'hors rayon'} ou sans ce carburant) : calcul fait par rapport à ${libRef(R)}.</div>` : ''}
    <h2 class="section">${R.tension ? 'Approvisionnées · confirmées récemment' : trajet ? 'Les autres stations sur la route' : 'Les autres stations'}</h2>
    <div class="liste" id="liste"></div>
    <p class="gris" style="font-size:12px;margin:4px 0 0">Prix : data.gouv.fr (Ministère de l'Économie), relevés ${S.index ? 'à ' + new Date(S.index.genere).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : ''}. App indépendante, non affiliée au gouvernement.</p>
  </div>`;
  el.innerHTML = h;
  const autres = R.tension
    ? R.classement.filter(recent).sort((a, b) => a.ageHeures - b.ageHeures).slice(0, 6)
    : (() => { const r = R.classement.filter(x => x !== cible && x !== ref); return [...(cible !== ref ? [ref] : []), ...r.filter(recent).slice(0, 5), ...r.filter(x => !recent(x)).slice(0, 1)]; })();
  const nowMin = maintenantMin();
  document.getElementById('liste').innerHTML = autres.map(x => {
    const ageX = nowMin - x.station.p[P.carbu][1];
    // À droite : toujours le prix à la pompe ; en dessous, ce que ça vous fait gagner ou perdre
    let cls = 'ligne-st', sous = '';
    if (R.tension) { if (ageX <= 60) cls += ' frais'; }
    else if (x.verdict === 'reference') { cls += ' ref'; sous = '<small class="g">référence</small>'; }
    else if (!recent(x)) sous = '<small class="g">à confirmer</small>';
    else if (x.gain > 0) sous = `<small class="g plus">Économie ${montant(x.gain)}</small>`;
    else { cls += ' perte'; sous = `<small class="g moins">Perte ${montant(x.gain)}</small>`; }
    const val = p3(x.prix) + ' €' + sous;
    if (!recent(x)) cls += ' vieille';
    const lieu = x.verdict === 'reference' ? (R.reference.type === 'habituelle' ? 'votre habituelle' : 'la plus proche') : (trajet ? '+' + km(x.detourKm) + ' de route' : 'détour ' + km(x.detourKm));
    return `<button class="${cls}" data-station="${esc(x.station.id)}"><div style="min-width:0">${x.verdict === 'reference' && !R.tension ? '<span class="badge-ref">Comparée à</span>' : ''}<div class="nom">${esc(nomStation(x.station))}</div><div class="meta">${ouverture(x.station).etat === 'ferme' ? '<span class="tag-ferme">fermé</span> ' : ''}${R.tension ? km(x.distanceKm) : x.verdict === 'reference' ? (R.reference.type === 'habituelle' ? 'votre habituelle' : 'la plus proche') + ' · ' + km(x.distanceKm) : lieu} · ${etiquetteAge(ageX)}</div></div><div class="val">${val}</div></button>`;
  }).join('') || '<p class="gris">Aucune autre station.</p>';
  brancherVerdict(el, R);
}
function brancherVerdict(el, R) {
  el.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => { P.mode = b.dataset.mode; sauver(); chargerDonnees(); }));
  el.querySelectorAll('[data-ajout-trajet]').forEach(b => b.addEventListener('click', ouvrirTrajet));
  el.querySelectorAll('[data-choisir]').forEach(b => b.addEventListener('click', () => ouvrirPoint(b.dataset.choisir)));
  el.querySelectorAll('[data-inverser]').forEach(b => b.addEventListener('click', () => {
    const ancienDepart = P.depart || (P.position ? { nom: 'Ma position', label: P.position.label, ville: P.position.label, lat: P.position.lat, lng: P.position.lng, gps: true } : null);
    if (!ancienDepart) return;
    const arrivee = P.trajet;
    P.trajet = ancienDepart.gps ? { ...ancienDepart, nom: 'Ma position' } : ancienDepart;
    P.depart = arrivee; sauver(); chargerDonnees();
  }));
  el.querySelectorAll('[data-position]').forEach(b => b.addEventListener('click', ouvrirPosition));
  el.querySelectorAll('[data-recharger]').forEach(b => b.addEventListener('click', chargerDonnees));
  el.querySelectorAll('[data-station]').forEach(b => b.addEventListener('click', () => ouvrirStation(b.dataset.station)));
  el.querySelectorAll('[data-yaller]').forEach(b => b.addEventListener('click', () => ouvrirYaller(b.dataset.yaller)));
  el.querySelectorAll('[data-partage]').forEach(b => b.addEventListener('click', () => ouvrirPartage(b.dataset.partage)));
  el.querySelectorAll('[data-e10-info]').forEach(b => b.addEventListener('click', ouvrirE10));
  el.querySelectorAll('[data-e10]').forEach(b => b.addEventListener('click', () => { P.carbu = 'e10'; sauver(); toast('Carburant passé au SP95-E10. Vous pouvez revenir en arrière dans « Mon véhicule ».'); rafraichir(); }));
  const c = document.getElementById('vol');
  if (c) {
    // Pendant le glissé : on met à jour les chiffres sans toucher au curseur (sinon il « lâche » sous le doigt)
    c.addEventListener('input', () => {
      S.vol = parseFloat(c.value);
      document.getElementById('o-vol').textContent = litres(S.vol);
      const R2 = calculer(), gros = el.querySelector('.panneau .gros');
      const b2 = R2 && R2.classement.find(x => x.verdict !== 'reference' && x.gain > 0 && recent(x));
      if (gros && b2) gros.textContent = montant(b2.gain);
    });
    // Au relâchement : on recalcule tout l'écran
    c.addEventListener('change', () => { const y = el.scrollTop; rendreVerdict(); el.scrollTop = y; });
  }
}

// =================== FEUILLES : STATION, Y ALLER, PARTAGE, E10 ===================
const station = id => S.stations.find(s => s.id === id);
function ouvrirStation(id) {
  const s = station(id); if (!s) return;
  const R = calculer();
  const x = R?.classement.find(c => c.station === s);
  const now = maintenantMin();
  const d = P.position ? distanceKm(P.position.lat, P.position.lng, s.lat, s.lng) : null;
  const ouv = ouverture(s);
  let html = `<div class="gris">${esc(adresse(s))}${d !== null ? ' · ' + km(d) : ''}${s.aut ? ' · autoroute' : ''}</div>
    <div class="ouverture ${ouv.etat}"><span class="pastille"></span><b style="flex:1;min-width:0">${esc(ouv.texte)}</b>${s.o ? '<button class="lien" data-horaires aria-expanded="false">Horaires ▾</button>' : ''}</div>
    <div class="bloc-horaires" hidden>${htmlHoraires(s)}</div>
    <a class="lien-gmaps" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent((s.m ? s.m + ' ' : 'station-service ') + (s.adr || '') + ' ' + (s.cp || '') + ' ' + (s.ville || ''))}" target="_blank" rel="noopener">${s.o ? 'Vérifier sur Google Maps' : 'Voir les horaires sur Google Maps'} ↗</a>`;
  if (x) {
    const nom = x.verdict === 'reference' ? (R.reference.type === 'habituelle' ? 'Station habituelle' : 'La plus proche') : !recent(x) ? 'Prix à confirmer' : x.gain > 1.5 ? 'Ça vaut le détour' : x.gain > 0 ? 'Petit gain' : 'Fausse bonne affaire';
    html += `<div class="carte-partage"><div><div class="cond" style="font-weight:700;font-size:20px;text-transform:uppercase">${nom}</div>
      <div class="cond" style="font-weight:800;font-size:56px;line-height:.95;${x.gain <= 0 && x.verdict !== 'reference' ? 'color:var(--r)' : ''}">${x.verdict === 'reference' || !recent(x) ? p3(x.prix) + ' €' : montant(x.gain)}</div>
      <div style="font-weight:600">${x.verdict === 'reference' || !recent(x) ? '' : (x.gain > 0 ? 'd\'économie sur ce plein · ' : 'de perte sur ce plein · ')}${nomCarbu()} ${p3(x.prix)} €/L${x.verdict !== 'reference' ? ' · détour ' + km(x.detourKm) : ''}</div></div></div>`;
  } else if (s.r && P.carbu in s.r) {
    html += `<div class="alerte" style="border-radius:14px">${IC_DANGER}<div><h2>En rupture</h2><p>${nomCarbu()} indisponible ${s.r[P.carbu] ? 'depuis ' + depuis(now - s.r[P.carbu]).replace('il y a ', '') : ''}.</p></div></div>`;
  }
  html += `<div class="prix-carbus">${CARBUS.map(c => {
    const p = s.p[c.id], rupt = s.r && c.id in s.r;
    if (!p && !rupt) return '';
    return `<div class="${c.id === P.carbu ? 'actuel' : ''}"><small>${c.n}</small>${rupt ? '<b>—</b><span class="rupt">En rupture</span>' : `<b>${p3(p[0])} €</b><small>${depuis(now - p[1])}</small>`}</div>`;
  }).join('')}</div>`;
  html += `<div class="actions"><button class="btn-noir" data-yaller="${esc(s.id)}">${IC_GO}Y aller</button><button class="btn-blanc" data-partage="${esc(s.id)}" aria-label="Alerter un proche"${!x ? ' disabled style="opacity:.4"' : ''}>${IC_PARTAGE}</button></div>
    <button class="btn-blanc" data-hab style="font-size:17px">${P.habId === s.id ? 'Ma station habituelle · retirer' : 'Définir comme station habituelle'}</button>`;
  const c = ouvrirFeuille(s.m || titre(s.adr) || titre(s.ville), html);
  c.querySelector('[data-yaller]').addEventListener('click', () => ouvrirYaller(s.id));
  const bh = c.querySelector('[data-horaires]');
  if (bh) bh.addEventListener('click', () => { const b = c.querySelector('.bloc-horaires'); b.hidden = !b.hidden; bh.setAttribute('aria-expanded', String(!b.hidden)); bh.textContent = b.hidden ? 'Horaires ▾' : 'Horaires ▴'; });
  const bp = c.querySelector('[data-partage]'); if (x) bp.addEventListener('click', () => ouvrirPartage(s.id));
  c.querySelector('[data-hab]').addEventListener('click', () => {
    P.habId = P.habId === s.id ? null : s.id; sauver(); fermerFeuille(); rafraichir();
    toast(P.habId ? 'C\'est noté : les gains sont calculés par rapport à cette station.' : 'Station habituelle retirée.');
  });
}
function ouvrirYaller(id) {
  const s = station(id); if (!s) return;
  const ll = `${s.lat},${s.lng}`;
  ouvrirFeuille('Y aller avec…', `<p class="gris" style="margin:0">${esc(s.m ? s.m + ' · ' + adresse(s) : adresse(s))}</p>
    <a class="appli" href="https://waze.com/ul?ll=${ll}&navigate=yes" target="_blank" rel="noopener">Waze</a>
    <a class="appli" href="https://www.google.com/maps/dir/?api=1&destination=${ll}&travelmode=driving" target="_blank" rel="noopener">Google Maps</a>
    <a class="appli" href="https://maps.apple.com/?daddr=${ll}&dirflg=d" target="_blank" rel="noopener">Plans (iPhone)</a>`);
}
function ouvrirPartage(id) {
  const s = station(id); if (!s) return;
  const R = calculer(); const x = R?.classement.find(c => c.station === s); if (!x) return;
  const g = x.verdict === 'reference' ? 0 : Math.max(0, x.gain);
  const msg = `Bon plan carburant à ${titre(s.ville)} : ${s.m ? s.m + ' (' + titre(s.adr) + ')' : titre(s.adr)}, le ${nomCarbuTexte()} est à ${p3(x.prix)} €/L${g > 0 ? ` (soit ${g.toFixed(2).replace('.', ',')} € d'économie nette sur un plein)` : ''}. Repéré sur Jamais à sec : ${location.origin}`;
  const c = ouvrirFeuille('Alerter un proche', `<div class="carte-partage"><div>
      <div style="display:flex;justify-content:space-between;align-items:center"><span class="cond logo" style="font-weight:800;font-size:18px;text-transform:uppercase">${IC_VOYANT}Jamais à sec</span><span class="cond" style="font-weight:700;font-size:15px;background:var(--n);color:var(--j);padding:3px 8px;border-radius:5px;text-transform:uppercase">Bon plan</span></div>
      <div class="cond" style="font-weight:800;font-size:60px;line-height:.95">${p3(x.prix)} €</div>
      <div style="font-size:15px;font-weight:600">le litre de ${nomCarbuTexte()} · ${esc(nomStation(s))}</div>
      ${g > 0 ? `<div class="cond" style="margin-top:6px;background:var(--n);color:#fff;border-radius:8px;padding:8px 12px;font-weight:700;font-size:20px;text-transform:uppercase"><span style="color:var(--j)">${montant(g)}</span> d'économie sur un plein</div>` : ''}
    </div></div>
    <div><div class="gris" style="font-weight:600;margin-bottom:8px">Message</div><div class="bulle">${esc(msg)}</div></div>
    <div class="deux"><button class="btn-blanc" data-copier>Copier</button><button class="btn-noir" data-envoyer>Partager</button></div>`);
  c.querySelector('[data-copier]').addEventListener('click', async () => { try { await navigator.clipboard.writeText(msg); toast('Message copié.'); } catch (e) { toast('Copie impossible : sélectionnez le texte.'); } });
  c.querySelector('[data-envoyer]').addEventListener('click', async () => {
    if (navigator.share) { try { await navigator.share({ title: 'Bon plan carburant', text: msg }); } catch (e) {} }
    else { try { await navigator.clipboard.writeText(msg); toast('Message copié : collez-le dans WhatsApp ou vos SMS.'); } catch (e) {} }
  });
}
function ouvrirE10() {
  ouvrirFeuille('Ma voiture accepte-t-elle l\'E10 ?', `
    <div class="neutre" style="border-width:3px;padding:12px 14px;font-size:15px;line-height:1.45"><b>1. Ouvrez la trappe à carburant.</b><br>Une étiquette avec « E10 » dans un cercle veut dire que c'est compatible.</div>
    <div class="neutre" style="border-width:3px;padding:12px 14px;font-size:15px;line-height:1.45"><b>2. Pas d'étiquette ?</b><br>Regardez le manuel du conducteur, ou demandez à votre garagiste ou à la marque de votre voiture.</div>
    <div class="neutre" style="border-width:3px;padding:12px 14px;font-size:15px;line-height:1.45"><b>3. Bon à savoir</b><br>La plupart des voitures essence récentes l'acceptent, certains modèles anciens non. En cas de doute, ne changez pas.</div>`);
}

// =================== POSITION ET TRAJET (feuilles avec recherche) ===================
function brancherRecherche(c, surChoix) {
  const champ = c.querySelector('.recherche'), res = c.querySelector('[data-resultats]');
  let attente;
  champ.addEventListener('input', () => {
    clearTimeout(attente);
    const q = champ.value.trim();
    if (q.length < 3) { res.innerHTML = ''; return; }
    attente = setTimeout(async () => {
      try {
        const l = await rechercherLieu(q);
        res.innerHTML = l.map((x, i) => `<button class="ligne-st" data-i="${i}"><div style="min-width:0"><div class="nom">${esc(x.label)}</div><div class="meta">${esc(x.cp || '')}</div></div><div class="val" style="font-size:16px">CHOISIR</div></button>`).join('') || '<p class="gris">Aucun résultat.</p>';
        res.querySelectorAll('button').forEach(b => b.addEventListener('click', () => surChoix(l[+b.dataset.i])));
      } catch (e) { res.innerHTML = '<p class="gris">Recherche impossible pour le moment.</p>'; }
    }, 300);
  });
}
async function utiliserGPS(apres) {
  try {
    toast('Recherche de votre position…');
    P.position = await positionGPS(); sauver(); surveillerConduite();
    toast('Position trouvée.');
    apres && apres(); chargerDonnees();
  } catch (e) {
    toast(e && e.code === 1 ? 'Localisation refusée : tapez votre ville ci-dessous.' : 'Position introuvable : tapez votre ville ci-dessous.');
  }
}
function ouvrirPosition() {
  const c = ouvrirFeuille('Votre position', `
    <button class="btn-noir" data-gps>Utiliser ma position GPS</button>
    <div class="champ"><label class="lab" for="q-pos">Ou tapez une ville, un code postal, une adresse</label><input id="q-pos" class="recherche" type="search" autocomplete="off" placeholder="Ex. Champcueil, 91750…"></div>
    <div class="liste" data-resultats></div>`);
  c.querySelector('[data-gps]').addEventListener('click', () => utiliserGPS(fermerFeuille));
  brancherRecherche(c, x => { P.position = { lat: x.lat, lng: x.lng, label: x.ville || x.label, source: 'manuel', quand: Date.now() }; sauver(); fermerFeuille(); chargerDonnees(); });
}
const nomPoint = x => x.cle ? (LIEUX.find(l => l.cle === x.cle)?.nom || x.nom) : (x.nom && x.nom !== 'Adresse' ? x.nom : (x.ville || x.label));
/** Choisit un de mes lieux comme arrivée (ou départ) de « Sur ma route ». */
function allerVers(cle, role = 'arrivee') {
  const l = P.lieux[cle]; if (!l) return;
  const nom = LIEUX.find(x => x.cle === cle).nom;
  choisirPoint(role, { cle, nom, label: l.label, ville: l.ville, lat: l.lat, lng: l.lng });
}
function choisirPoint(role, pt) {
  if (role === 'depart') P.depart = pt; else P.trajet = pt;
  P.mode = 'trajet';
  const A = depart();
  if (A && P.trajet && distanceKm(A.lat, A.lng, P.trajet.lat, P.trajet.lng) < 1) toast('Le départ et l\'arrivée sont au même endroit : changez l\'un des deux.');
  sauver(); chargerDonnees();
}
/** Feuille de choix du départ ou de l'arrivée : ma position, mes lieux, ou une autre adresse. */
function ouvrirPoint(role) {
  const estDepart = role === 'depart';
  const actuel = estDepart ? P.depart : P.trajet;
  const c = ouvrirFeuille(estDepart ? 'Départ' : 'Arrivée', `
    ${!P.trajet && !estDepart ? '<span class="gris" style="font-size:14px">Les stations sur votre route ne coûtent presque aucun détour : c\'est là que sont les meilleurs gains.</span>' : ''}
    <div class="liste">
      ${estDepart ? `<button class="ligne-st${!P.depart ? ' frais' : ''}" data-ici style="border:3px solid var(--n)"><div style="min-width:0"><div class="nom">Ma position</div><div class="meta">${P.position ? esc(P.position.label) : 'À choisir'}</div></div><div class="val" style="font-size:16px">${!P.depart ? 'CHOISI' : 'CHOISIR'}</div></button>` : ''}
      ${LIEUX.map(l => { const x = P.lieux[l.cle], ok = actuel?.cle === l.cle; return `<button class="ligne-st${ok ? ' frais' : ''}" data-l="${l.cle}" style="border:3px solid var(--n)"><div style="min-width:0"><div class="nom">${l.nom}</div><div class="meta">${x ? esc(x.label) : 'Pas encore indiqué'}</div></div><div class="val" style="font-size:16px">${ok ? 'CHOISI' : x ? 'CHOISIR' : 'INDIQUER'}</div></button>`; }).join('')}
    </div>
    <div class="champ"><label class="lab" for="q-pt">Ou une autre adresse</label><input id="q-pt" class="recherche" type="search" autocomplete="off" placeholder="Adresse ou ville (ex. Corbeil-Essonnes)"></div>
    <div class="liste" data-resultats></div>
    ${!estDepart && P.trajet ? '<button class="btn-blanc" data-arret style="font-size:18px">Arrêter « Sur ma route »</button>' : ''}`);
  c.querySelector('[data-ici]')?.addEventListener('click', () => { P.depart = null; sauver(); fermerFeuille(); chargerDonnees(); });
  c.querySelectorAll('[data-l]').forEach(b => b.addEventListener('click', () => {
    const cle = b.dataset.l;
    if (P.lieux[cle]) { fermerFeuille(); allerVers(cle, role); } else ouvrirLieu(cle, role);
  }));
  brancherRecherche(c, x => { fermerFeuille(); choisirPoint(role, { nom: 'Adresse', label: x.label, ville: x.ville, lat: x.lat, lng: x.lng }); });
  c.querySelector('[data-arret]')?.addEventListener('click', () => { P.mode = 'autour'; sauver(); fermerFeuille(); chargerDonnees(); });
}
function ouvrirTrajet() { ouvrirPoint('arrivee'); }
/** Feuille pour indiquer (ou supprimer) l'adresse d'un lieu. Si « ensuite », on y va directement après. */
function ouvrirLieu(cle, ensuite = false) {
  const l = LIEUX.find(x => x.cle === cle), actuel = P.lieux[cle];
  const c = ouvrirFeuille(l.nom, `
    <div class="champ"><label class="lab" for="q-lieu">Adresse de « ${l.nom} »</label><input id="q-lieu" class="recherche" type="search" autocomplete="off" placeholder="Adresse ou ville (ex. 12 rue de la Gare, Mennecy)"></div>
    ${actuel ? `<div class="gris">Actuellement : <b>${esc(actuel.label)}</b></div>` : ''}
    <div class="liste" data-resultats></div>
    ${actuel ? '<button class="btn-blanc" data-suppr style="font-size:18px">Supprimer ce lieu</button>' : ''}`);
  brancherRecherche(c, x => {
    P.lieux[cle] = { label: x.label, ville: x.ville, lat: x.lat, lng: x.lng };
    if (P.trajet?.cle === cle) P.trajet = { ...P.trajet, label: x.label, ville: x.ville, lat: x.lat, lng: x.lng };
    sauver(); fermerFeuille(); toast('« ' + l.nom + ' » enregistré.');
    if (ensuite) allerVers(cle, ensuite === 'depart' ? 'depart' : 'arrivee');
    else if (P.trajet?.cle === cle || P.depart?.cle === cle) { if (P.depart?.cle === cle) P.depart = { ...P.depart, label: x.label, ville: x.ville, lat: x.lat, lng: x.lng }; sauver(); chargerDonnees(); }
    else rafraichir();
  });
  c.querySelector('[data-suppr]')?.addEventListener('click', () => {
    P.lieux[cle] = null;
    if (P.trajet?.cle === cle) { P.trajet = null; P.mode = 'autour'; }
    if (P.depart?.cle === cle) P.depart = null;
    sauver(); fermerFeuille(); rafraichir(); if (P.mode === 'autour') chargerDonnees();
  });
}

// =================== MON VÉHICULE ===================
function choixHTML(id, items, actif, classe = '') { return `<div class="choix ${classe}" id="${id}">${items.map((it, i) => `<button aria-pressed="${it.v === actif}" data-i="${i}">${it.n}</button>`).join('')}</div>`; }
function brancherChoix(id, items, surClic) { document.querySelectorAll('#' + id + ' button').forEach(b => b.addEventListener('click', () => surClic(items[+b.dataset.i].v))); }
function htmlReservoir(p) {
  return `<div class="champ"><span class="lab">Votre type de voiture</span>
    <div class="sils" id="${p}-sil">${SILHOUETTES.map(x => `<button data-l="${x.l}" aria-pressed="${P.res === x.l}"><svg viewBox="0 0 72 34" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" aria-hidden="true"><path d="${x.d}"/><path d="${x.w}" stroke-width="1.8"/><circle cx="${x.r[0]}" cy="26" r="5"/><circle cx="${x.r[1]}" cy="26" r="5"/></svg><b>${x.n}</b><small>${x.ex}</small><small><b style="font-size:13px">≈ ${x.l} L</b></small></button>`).join('')}</div></div>
    <div class="champ"><div class="l"><label for="${p}-res">Capacité du réservoir</label><output id="${p}-ores">${P.res} L</output></div><input id="${p}-res" type="range" min="25" max="90" step="1" value="${P.res}">
    <span class="gris" style="font-size:13px">Vous connaissez la valeur exacte ? Ajustez le curseur.</span></div>`;
}
function htmlConso(p) {
  return `<div class="champ"><div class="l"><label for="${p}-conso">Votre consommation moyenne</label><output id="${p}-oconso">${P.conso.toFixed(1).replace('.', ',')} L/100</output></div><input id="${p}-conso" type="range" min="3" max="14" step="0.1" value="${P.conso}">
    <div class="aide">${IC_INFO}<div><b>Où la trouver ?</b>Sur l'ordinateur de bord de votre tableau de bord : faites défiler les écrans (bouton au bout de la manette des essuie-glaces ou sur le volant) jusqu'à « Conso moy. ».<br>Pas d'ordinateur de bord ? Au prochain plein, divisez les litres mis par les km parcourus depuis le plein d'avant, puis multipliez par 100.</div></div></div>`;
}
function brancherReservoir(p) {
  const res = document.getElementById(p + '-res'), btns = document.querySelectorAll('#' + p + '-sil button');
  const maj = () => { document.getElementById(p + '-ores').textContent = P.res + ' L'; btns.forEach(b => b.setAttribute('aria-pressed', +b.dataset.l === P.res)); S.vol = null; sauver(); };
  btns.forEach(b => b.addEventListener('click', () => { P.res = +b.dataset.l; res.value = P.res; maj(); }));
  res.addEventListener('input', () => { P.res = +res.value; maj(); });
  document.getElementById(p + '-conso').addEventListener('input', e => { P.conso = +e.target.value; document.getElementById(p + '-oconso').textContent = P.conso.toFixed(1).replace('.', ',') + ' L/100'; sauver(); });
}
function rendreVehicule() {
  const el = document.getElementById('ecran-vehicule');
  const y = el.scrollTop;
  const hab = P.habId ? station(P.habId) : null;
  const ligne = (id, nom, meta, action = 'Changer') => `<button class="ligne-st" id="${id}" style="border:3px solid var(--n)"><div style="min-width:0"><div class="nom">${nom}</div><div class="meta">${meta}</div></div><div class="val" style="font-size:17px;text-transform:uppercase">${action}</div></button>`;
  el.innerHTML = `<div class="page">
    <h1>Mon véhicule</h1>
    <div class="champ"><span class="lab">Carburant</span>${choixHTML('v-carbu', CARBUS.map(c => ({ n: c.n, v: c.id })), P.carbu)}</div>
    <div id="v-reservoir" style="display:flex;flex-direction:column;gap:18px">${htmlReservoir('v')}</div>
    <div class="champ"><span class="lab">Niveau actuel</span>${choixHTML('v-niv', NIVEAUX.map(n => ({ n: n.n, v: n.v })), P.niv, 'q')}</div>
    ${htmlConso('v')}
    <div class="champ"><span class="lab">Rayon de recherche</span>${choixHTML('v-rayon', RAYONS.map(r => ({ n: r + ' km', v: r })), P.rayon, 'q')}</div>
    <div class="champ"><span class="lab">Ma position</span>${ligne('v-pos', P.position ? esc(P.position.label) : 'Aucune', P.position ? (P.position.source === 'gps' ? 'Position GPS du téléphone' : 'Choisie à la main') : 'À choisir')}</div>
    <div class="champ"><span class="lab">Ma station habituelle</span>${ligne('v-hab', hab ? esc(nomStation(hab)) : 'La plus proche (auto)', hab ? 'Choisie par vous' : 'Change selon votre position')}
      <span class="gris" style="font-size:13px">C'est le prix auquel vous comparez : le gain affiché est ce que vous économisez par rapport à elle.</span></div>
    <div class="champ"><span class="lab">Mes lieux</span>${LIEUX.map(l => ligne('v-lieu-' + l.cle, l.nom, P.lieux[l.cle] ? esc(P.lieux[l.cle].label) : 'Pas encore indiqué', P.lieux[l.cle] ? 'Changer' : 'Indiquer')).join('')}
      <span class="gris" style="font-size:13px">Dans « Sur ma route », choisissez où vous allez : les stations sont cherchées sur ce trajet.</span></div>
    ${S.installer ? '<button class="btn-noir" id="v-installer">Installer l\'app sur ce téléphone</button>' : ''}
    <button class="lien" id="revoir">Revoir l'écran d'accueil</button>
    <button class="btn-blanc" id="v-soutien" style="font-size:19px">Soutenir Jamais à sec</button>
    <p class="gris" style="margin:0;font-size:13px;line-height:1.45">Prix : Ministère de l'Économie et des Finances, « Prix des carburants en France », Licence Ouverte 2.0 (data.gouv.fr). Carte : © contributeurs OpenStreetMap (ODbL), OpenFreeMap. Noms des stations : référentiel Chiffrex sur data.gouv.fr et OpenStreetMap (ODbL). Application indépendante, non affiliée au gouvernement. Votre position reste dans votre téléphone. Sebdesign Studio.</p>
  </div>`;
  el.scrollTop = y;
  brancherChoix('v-carbu', CARBUS.map(c => ({ v: c.id })), v => { P.carbu = v; sauver(); rafraichir(); });
  brancherChoix('v-niv', NIVEAUX.map(n => ({ v: n.v })), v => { P.niv = v; S.vol = null; sauver(); rafraichir(); });
  brancherChoix('v-rayon', RAYONS.map(r => ({ v: r })), v => { P.rayon = v; sauver(); chargerDonnees(); });
  brancherReservoir('v');
  document.getElementById('v-pos').addEventListener('click', ouvrirPosition);
  LIEUX.forEach(l => document.getElementById('v-lieu-' + l.cle).addEventListener('click', () => ouvrirLieu(l.cle)));
  document.getElementById('v-hab').addEventListener('click', ouvrirHabituelle);
  document.getElementById('revoir').addEventListener('click', () => ouvrirAccueil(0));
  document.getElementById('v-soutien').addEventListener('click', () => toast('Bientôt : un petit don ou une courte vidéo pour soutenir le projet. Merci !'));
  document.getElementById('v-installer')?.addEventListener('click', async () => { S.installer.prompt(); await S.installer.userChoice; S.installer = null; rafraichir(); });
}
function ouvrirHabituelle() {
  if (!P.position || !S.stations.length) { toast('Choisissez d\'abord votre position.'); return; }
  const liste = S.stations.filter(s => s.p[P.carbu]).map(s => ({ s, d: distanceKm(P.position.lat, P.position.lng, s.lat, s.lng) }))
    .filter(x => x.d <= P.rayon).sort((a, b) => a.d - b.d).slice(0, 25);
  const c = ouvrirFeuille('Station habituelle', `<div class="liste">
    <button class="ligne-st${!P.habId ? ' frais' : ''}" data-id=""><div style="min-width:0"><div class="nom">La plus proche (auto)</div><div class="meta">Change selon votre position</div></div><div class="val" style="font-size:16px">${!P.habId ? 'CHOISIE' : ''}</div></button>
    ${liste.map(x => `<button class="ligne-st${P.habId === x.s.id ? ' frais' : ''}" data-id="${esc(x.s.id)}"><div style="min-width:0"><div class="nom">${esc(nomStation(x.s))}</div><div class="meta">${km(x.d)} · ${p3(x.s.p[P.carbu][0])} €</div></div><div class="val" style="font-size:16px">${P.habId === x.s.id ? 'CHOISIE' : ''}</div></button>`).join('')}</div>`);
  c.querySelectorAll('[data-id]').forEach(b => b.addEventListener('click', () => { P.habId = b.dataset.id || null; sauver(); fermerFeuille(); rafraichir(); toast(P.habId ? 'Station habituelle enregistrée.' : 'Référence : la station la plus proche.'); }));
}

// =================== INSTALLATION ===================
const estInstallee = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const estIPhone = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
function htmlInstaller() {
  if (estInstallee()) return '';
  if (S.installer) return `<div class="aide" style="background:#fff;align-items:center">${IC_VOYANT.replace('class="voyant"', 'width="30" height="30" style="flex:none"')}<div><b>Installez l'app</b>Une icône sur votre écran d'accueil, en plein écran, même sans réseau.</div></div>
    <button class="btn-noir" data-installer>Installer Jamais à sec</button>`;
  if (estIPhone()) return `<div class="aide" style="background:#fff">${IC_INFO}<div><b>Installez l'app</b>Dans Safari, touchez le bouton Partager (le carré avec une flèche), puis « Sur l'écran d'accueil ».</div></div>`;
  return `<div class="aide" style="background:#fff">${IC_INFO}<div><b>Installez l'app</b>Dans Chrome, ouvrez le menu ⋮ en haut à droite, puis « Ajouter à l'écran d'accueil » ou « Installer l'application ».</div></div>`;
}
function brancherInstaller(racine) {
  racine.querySelector('[data-installer]')?.addEventListener('click', async () => {
    if (!S.installer) return;
    S.installer.prompt();
    const r = await S.installer.userChoice; S.installer = null;
    toast(r.outcome === 'accepted' ? 'Jamais à sec est installée sur votre écran d\'accueil.' : 'Vous pourrez l\'installer plus tard depuis « Mon véhicule ».');
    if (document.getElementById('accueil').classList.contains('ouvert')) rendreAccueil(); else rafraichir();
  });
}

// =================== ACCUEIL ===================
let etape = 0;
function ouvrirAccueil(n = 0) { etape = n; document.getElementById('accueil').classList.add('ouvert'); rendreAccueil(); }
function rendreAccueil() {
  const pg = document.getElementById('acc-page'), btn = document.getElementById('acc-suivant');
  document.querySelectorAll('#acc-points i').forEach((p, i) => p.classList.toggle('on', i === etape));
  btn.disabled = false; btn.style.opacity = 1;
  if (etape === 0) {
    pg.innerHTML = `<div style="width:96px;height:96px;border-radius:24px;background:var(--n);color:var(--j);display:flex;align-items:center;justify-content:center;margin-top:16px">${IC_VOYANT.replace('class="voyant"', 'width="60" height="60"')}</div>
      <p class="grosTitre">Jamais<br>à sec</p>
      <p style="font-size:17px;font-weight:500;margin:0;line-height:1.45">On calcule si une station moins chère vaut vraiment le trajet pour <b>votre</b> voiture, et on vous alerte quand le carburant vient à manquer autour de vous.</p>
      <p class="gris" style="margin:0">Quelques questions et c'est parti. Aucun compte à créer.</p>
      ${htmlInstaller()}`;
    brancherInstaller(pg);
    btn.textContent = 'Commencer';
  } else if (etape === 1) {
    pg.innerHTML = `<h1>Votre carburant</h1>${choixHTML('a-carbu', CARBUS.map(c => ({ n: c.n, v: c.id })), P.carbu)}`;
    document.getElementById('a-carbu').style.gridTemplateColumns = 'repeat(2,minmax(0,1fr))';
    brancherChoix('a-carbu', CARBUS.map(c => ({ v: c.id })), v => { P.carbu = v; sauver(); rendreAccueil(); });
    btn.textContent = 'Suivant';
  } else if (etape === 2) {
    pg.innerHTML = `<h1>Votre voiture</h1>${htmlReservoir('a')}
      <div class="champ"><span class="lab">Niveau actuel</span>${choixHTML('a-niv', NIVEAUX.map(n => ({ n: n.n, v: n.v })), P.niv, 'q')}</div>${htmlConso('a')}`;
    brancherChoix('a-niv', NIVEAUX.map(n => ({ v: n.v })), v => { P.niv = v; S.vol = null; sauver(); const y = pg.scrollTop; rendreAccueil(); pg.scrollTop = y; });
    brancherReservoir('a');
    btn.textContent = 'Suivant';
  } else if (etape === 3) {
    pg.innerHTML = `<div style="width:96px;height:96px;border-radius:48px;background:var(--n);color:var(--j);display:flex;align-items:center;justify-content:center;margin-top:16px"><svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg></div>
      <h1>Votre position</h1>
      <p style="margin:0;font-size:17px;font-weight:500;line-height:1.45">Pour trouver les stations autour de vous, Jamais à sec a besoin de votre position, <b>uniquement quand l'app est ouverte</b>.</p>
      <div class="aide"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg><div><b>Elle reste dans votre téléphone.</b>Rien n'est envoyé ni enregistré sur un serveur. Pas de compte, pas de pistage.</div></div>
      ${P.position ? `<div class="neutre" style="border-width:3px;padding:10px 14px"><b>Position trouvée :</b> ${esc(P.position.label)}</div>` : ''}
      <button class="btn-blanc" id="a-gps" style="background:transparent">Autoriser la localisation</button>
      <div class="champ"><label class="lab" for="a-q">Ou tapez votre ville</label><input id="a-q" class="recherche" type="search" autocomplete="off" placeholder="Ex. Champcueil, 91750…"></div>
      <div class="liste" data-resultats></div>`;
    pg.querySelector('#a-gps').addEventListener('click', () => utiliserGPS(rendreAccueil));
    brancherRecherche(pg, x => { P.position = { lat: x.lat, lng: x.lng, label: x.ville || x.label, source: 'manuel', quand: Date.now() }; sauver(); chargerDonnees(); rendreAccueil(); });
    btn.textContent = 'Suivant';
    if (!P.position) { btn.disabled = true; btn.style.opacity = .4; }
  } else {
    const prets = S.stations.length > 0;
    const liste = prets ? S.stations.filter(s => s.p[P.carbu]).map(s => ({ s, d: distanceKm(P.position.lat, P.position.lng, s.lat, s.lng) })).sort((a, b) => a.d - b.d).slice(0, 6) : [];
    pg.innerHTML = `<h1>Votre station habituelle</h1>
      <p style="margin:0;font-size:16px;font-weight:500;line-height:1.4">Facultatif. Si vous avez vos habitudes, on calcule vos économies par rapport à elle.</p>
      ${!prets ? (S.erreur ? `<p>${esc(S.erreur)}</p>` : '<div class="chargement"><div class="rond"></div><div>Chargement des stations…</div></div>') : `<div class="liste" id="a-hab">
        <button class="ligne-st${!P.habId ? ' frais' : ''}" data-id="" style="background:#fff"><div style="min-width:0"><div class="nom">Pas d'habitude</div><div class="meta">On prendra la plus proche</div></div><div class="val" style="font-size:16px">${!P.habId ? 'CHOISIE' : ''}</div></button>
        ${liste.map(x => `<button class="ligne-st${P.habId === x.s.id ? ' frais' : ''}" data-id="${esc(x.s.id)}" style="background:#fff"><div style="min-width:0"><div class="nom">${esc(nomStation(x.s))}</div><div class="meta">${km(x.d)} · ${p3(x.s.p[P.carbu][0])} €</div></div><div class="val" style="font-size:16px">${P.habId === x.s.id ? 'CHOISIE' : ''}</div></button>`).join('')}</div>`}`;
    pg.insertAdjacentHTML('beforeend', htmlInstaller());
    brancherInstaller(pg);
    pg.querySelectorAll('[data-id]').forEach(b => b.addEventListener('click', () => { P.habId = b.dataset.id || null; sauver(); rendreAccueil(); }));
    btn.textContent = 'C\'est parti';
  }
}
document.getElementById('acc-suivant').addEventListener('click', () => {
  if (etape < 4) { etape++; rendreAccueil(); document.getElementById('acc-page').scrollTop = 0; return; }
  document.getElementById('accueil').classList.remove('ouvert');
  P.accueilFait = true; sauver();
  if (location.hash !== '#verdict') location.hash = 'verdict'; else aller('verdict');
});
// Rafraîchit l'étape « station habituelle » quand les données arrivent
const rafraichirOrigine = rafraichir;
rafraichir = function () { rafraichirOrigine(); if (document.getElementById('accueil').classList.contains('ouvert') && (etape === 4 || etape === 0)) rendreAccueil(); };

// =================== CONDUITE, INSTALLATION, RÉSEAU ===================
document.getElementById('c-passager').addEventListener('click', () => { document.getElementById('conduite').classList.remove('ouvert'); S.passager = true; toast('Mode passager : bonne route !'); });
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); S.installer = e; rafraichir(); });
window.addEventListener('appinstalled', () => { S.installer = null; rafraichir(); });
window.addEventListener('online', () => { S.horsLigne = false; chargerDonnees(); });
window.addEventListener('offline', () => { S.horsLigne = true; rafraichir(); });
document.addEventListener('visibilitychange', () => {
  // au retour dans l'app, on recharge si les prix ont plus de 15 minutes
  if (document.visibilityState === 'visible' && S.index && Date.now() - new Date(S.index.genere).getTime() > 15 * 60000) chargerDonnees();
});
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

// =================== RADAR (chargé à la demande) ===================
const radar = {
  module: null, actif: false,
  async montrer() {
    this.actif = true;
    if (!this.module) {
      try {
        const m = await import('./carte.js');
        this.module = await m.creerRadar({ app: { P, S, calculer, ouvrirStation, toast, nomCarbu, depart } });
      } catch (e) {
        console.warn(e);
        document.getElementById('rinfo').innerHTML = '<span>La carte ne peut pas s\'afficher sur ce téléphone.</span>';
        return;
      }
    }
    if (this.actif) this.module.montrer();
  },
  cacher() { this.actif = false; this.module?.cacher(); },
  maj() { this.module?.maj(); }
};

// =================== DÉMARRAGE ===================
// Dans la vraie app, on rafraîchit la position GPS à chaque ouverture si elle avait été autorisée
async function demarrer() {
  aller(location.hash.slice(1) || 'verdict');
  if (!P.accueilFait) ouvrirAccueil(0);
  if (P.position?.source === 'gps' && await gpsAutorise()) {
    try { P.position = await positionGPS(); sauver(); surveillerConduite(); } catch (e) {}
  }
  chargerDonnees();
}
demarrer();
