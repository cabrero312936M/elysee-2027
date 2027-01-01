/* Élysée 2027 — moteur du jeu (1 à 4 joueurs, solo par défaut), dérivé de Vernissage et de Mind the Gap.
   Plateau = anneau de 42 cases, 6 rayons, palais de l'Élysée au centre. Un médaillon réussi = un parrainage.
   Les questions viennent de questions/*.js, les légendes des photos de photos.js. */
(() => {
"use strict";

const CATS = (window.CATEGORIES || []).slice(0, 6);
const QUESTIONS = window.QUESTIONS || [];
const Sons = window.Sons || new Proxy({}, { get: () => () => false });  // sons.js absent : silence
const PHOTOS = window.PHOTOS || {};
const TEINTES = {
  rouge: "#d0343f", bleu: "#2f6fc4", jaune: "#e3ab24",
  vert: "#2f9160", violet: "#8450a8", orange: "#e07a35",
  noir: "#16244a", argent: "#5f6f92", victoire: "#c9982e",
};
const ACCENTS = { // couleur lisible sur le clair de la carte
  rouge: "#b3222d", bleu: "#2257a3", jaune: "#85600c",
  vert: "#1f6f48", violet: "#6d3d90", orange: "#a84f14",
  noir: "#16244a", argent: "#465476", victoire: "#85600c",
};
const NAVY = "#16244a";   // bleu nuit : contours
const OR = "#d8b45a";
const CLE = "elysee2027.v1";
const CLE_RECORD = "elysee2027.record";
const CLE_NOMS = "elysee2027.joueurs";
const MAX_JOUEURS = 4;
// couleurs des pions, choisies pour ne pas se confondre avec les 6 thèmes
const COULEURS_J = ["#ffffff", "#2b2b2b", "#ff7eb6", "#3fd0e0"];

/* ===================== géométrie du plateau ===================== */
const C = 500, N = 42;
const R_ANN_IN = 372, R_ANN_OUT = 468;      // voie de la ligne circulaire
const R_CASE_IN = 389, R_CASE_OUT = 451;    // partie colorée
const R_ANN = (R_CASE_IN + R_CASE_OUT) / 2;
const R_MED = 54;                            // médaillons des thèmes
const R_HUB = 96;
const RAYON_R = [308, 261, 214, 167, 120];   // centres des 5 cases de rayon
const deg = (a) => a * Math.PI / 180;
const pol = (r, a) => [C + r * Math.cos(deg(a)), C + r * Math.sin(deg(a))];
const angleAnneau = (i) => -90 + i * 360 / N;
const angleRayon = (k) => -90 + k * 60;

// nœuds : r0..r41 (anneau), s{k}_{j} (rayon k, j=1 près du médaillon … 5 près du centre), c
const NOEUDS = {};
function ajoute(id, x, y, type, cat) { NOEUDS[id] = { id, x, y, type, cat, voisins: [] }; }
function lie(a, b) { NOEUDS[a].voisins.push(b); NOEUDS[b].voisins.push(a); }

for (let i = 0; i < N; i++) {
  const [x, y] = pol(R_ANN, angleAnneau(i));
  const o = i % 7, k = Math.floor(i / 7);
  if (o === 0) ajoute("r" + i, x, y, "medaillon", k);
  else if (o === 3) ajoute("r" + i, x, y, ["sondage", "censure", "q493"][k % 3], (k + o) % 6);
  else ajoute("r" + i, x, y, "normale", (k + o) % 6);
}
for (let i = 0; i < N; i++) lie("r" + i, "r" + ((i + 1) % N));
ajoute("c", C, C, "centre", null);
for (let k = 0; k < 6; k++) {
  for (let j = 1; j <= 5; j++) {
    const [x, y] = pol(RAYON_R[j - 1], angleRayon(k));
    ajoute(`s${k}_${j}`, x, y, "normale", (k + j) % 6);
  }
  lie("r" + 7 * k, `s${k}_1`);
  for (let j = 1; j < 5; j++) lie(`s${k}_${j}`, `s${k}_${j + 1}`);
  lie(`s${k}_5`, "c");
}

/* ===================== état ===================== */
let etat;
function nouveauJoueur(p, i) {
  return { nom: p.nom, couleur: COULEURS_J[i], pos: "c", segs: [false, false, false, false, false, false],
           jokers: 0, tours: 1, bonnes: 0, ratees: 0, manques: [] };
}
function nouvelEtat(joueurs) {
  joueurs = joueurs && joueurs.length ? joueurs : [{ nom: "Joueur 1" }];
  return {
    joueurs: joueurs.map(nouveauJoueur), courant: 0,
    phase: "lancer", de: null,
    // les paquets continuent d'une partie à l'autre : on ne revoit une question qu'une fois le thème épuisé
    paquets: (etat && etat.paquets) || {}, rates: (etat && etat.rates) || {}, signature: signatureQuestions(), fini: false, gagnant: null,
  };
}
const J = () => etat.joueurs[etat.courant];          // joueur dont c'est le tour
const solo = () => etat.joueurs.length === 1;
function signatureQuestions() { return QUESTIONS.length + ":" + QUESTIONS.map(q => (q.q || "").length).join(","); }
function sauve() { try { localStorage.setItem(CLE, JSON.stringify(etat)); } catch (e) {} }
function charge() {
  try {
    const e = JSON.parse(localStorage.getItem(CLE));
    if (e && Array.isArray(e.joueurs) && e.joueurs.length && e.joueurs.every(j => NOEUDS[j.pos] && Array.isArray(j.segs))) {
      if (e.signature !== signatureQuestions()) {   // questions modifiées : les numéros ont pu bouger
        e.paquets = {}; e.rates = {}; e.signature = signatureQuestions();
        e.joueurs.forEach(j => { j.manques = []; });
      }
      e.joueurs.forEach(j => { j.jokers = j.jokers || 0; j.manques = j.manques || []; });
      e.paquets = e.paquets || {}; e.rates = e.rates || {};
      if (!(e.courant >= 0 && e.courant < e.joueurs.length)) e.courant = 0;
      if (e.phase !== "fin") e.phase = "lancer";  // on reprend toujours au lancer
      return e;
    }
  } catch (e) {}
  return null;
}

/* ===================== vérification des questions ===================== */
const TYPES = { DIT: "Qui a dit ça ?", PROPOSE: "Qui propose ça ?", VRAI: "Vrai ou intox ?", PHOTO: "Photo mystère",
  INTRUS: "L’intrus", PORTRAIT: "Portrait chinois", ORDRE: "Avant / après" };
const SPECIALES = {
  sondage: { icone: "📈", nom: "Sondage favorable", fond: "#e9f6ec" },
  censure: { icone: "🗳️", nom: "Motion de censure", fond: "#fbe4e4" },
  q493: { icone: "49.3", nom: "49.3", fond: "#fff3cf" },
};
const choixDe = (q) => q.etapes ? null : Array.isArray(q.choix) ? q.choix.map(String)
  : Array.isArray(q.faux) ? [String(q.reponse), ...q.faux.map(String)] : null;

function verifieQuestions() {
  const pbs = [];
  if (CATS.length !== 6) pbs.push(`Il faut exactement 6 thèmes dans questions.js (trouvé ${CATS.length}).`);
  const ids = new Set(CATS.map(c => c.id));
  CATS.forEach(c => { if (!TEINTES[c.couleur]) pbs.push(`Thème « ${c.nom} » : couleur « ${c.couleur} » inconnue (rouge, bleu, jaune, vert, violet, orange).`); });
  QUESTIONS.forEach((q, i) => {
    const ou = `Question n° ${i + 1}${q && q.q ? " (« " + String(q.q).slice(0, 40) + "… »)" : ""}`;
    if (!q || typeof q !== "object") { pbs.push(`${ou} : pas un objet { … }.`); return; }
    if (!ids.has(q.cat)) pbs.push(`${ou} : thème « ${q.cat} » inconnu.`);
    [q.image, q.apres, ...(q.tableaux ? choixDe(q) || [] : [])].filter(Boolean).forEach(o => { if (!PHOTOS[o]) pbs.push(`${ou} : photo « ${o} » inconnue.`); });
    if (q.detail && !(PHOTOS[q.image] || {}).de) pbs.push(`${ou} : pas de détail pour « ${q.image} ».`);
    if (q.probleme) pbs.push(`${ou} : ${q.probleme}.`);
    if (!q.q) pbs.push(`${ou} : texte « q » manquant.`);
    if (q.reponse === undefined || q.reponse === "") pbs.push(`${ou} : « reponse » manquante.`);
    const ch = choixDe(q);
    if (ch) {
      if (ch.length < 2) pbs.push(`${ou} : il faut au moins une mauvaise réponse dans « faux ».`);
      else if (!ch.includes(String(q.reponse))) pbs.push(`${ou} : la réponse « ${q.reponse} » n'est pas écrite à l'identique dans « choix ».`);
      else if (new Set(ch).size !== ch.length) pbs.push(`${ou} : deux réponses proposées sont identiques.`);
    }
  });
  CATS.forEach(c => { if (!QUESTIONS.some(q => q && q.cat === c.id)) pbs.push(`Aucune question pour ${c.nom}.`); });
  if (pbs.length) {
    const el = document.getElementById("alerte");
    el.innerHTML = `<b>questions.js — à corriger :</b><ul>${pbs.slice(0, 12).map(p => `<li>${esc(p)}</li>`).join("")}</ul>${pbs.length > 12 ? `… et ${pbs.length - 12} autres.` : ""}<button aria-label="Fermer">×</button>`;
    el.hidden = false;
    el.querySelector("button").onclick = () => { el.hidden = true; };
  }
}

/* ===================== dessin du plateau  ===================== */
const svg = document.getElementById("plateau");

function secteur(r1, r2, a1, a2) {
  const [x1, y1] = pol(r2, a1), [x2, y2] = pol(r2, a2), [x3, y3] = pol(r1, a2), [x4, y4] = pol(r1, a1);
  return `M${x1},${y1} A${r2},${r2} 0 0 1 ${x2},${y2} L${x3},${y3} A${r1},${r1} 0 0 0 ${x4},${y4} Z`;
}
function teinte(cat) { return TEINTES[CATS[cat] && CATS[cat].couleur] || "#777"; }

function dessinePlateau() {
  let h = `<defs>
    <clipPath id="clip-disque"><circle cx="${C}" cy="${C}" r="487"/></clipPath>
    <clipPath id="clip-centre"><circle cx="${C}" cy="${C}" r="43"/></clipPath>
    <radialGradient id="g-fond" cx="42%" cy="36%" r="75%">
      <stop offset="0" stop-color="#35518f"/><stop offset=".6" stop-color="#223768"/><stop offset="1" stop-color="#131f42"/>
    </radialGradient>
    <linearGradient id="g-or" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#f6e3a4"/><stop offset=".5" stop-color="#c79a3e"/><stop offset="1" stop-color="#8a6320"/>
    </linearGradient>
    <linearGradient id="g-brille" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity=".3"/><stop offset="1" stop-color="#000" stop-opacity=".12"/>
    </linearGradient>
  </defs>`;
  // fond : bleu nuit, rayons et cocardes (ou décor img/plateau-fond.jpg s'il existe)
  let rayons = "";
  for (let v = 0; v < 24; v++) rayons += `<path d="${secteur(90, 490, v * 15 - 2.6, v * 15 + 2.6)}"/>`;
  h += `<g clip-path="url(#clip-disque)">
    <rect width="1000" height="1000" fill="url(#g-fond)"/>
    <g fill="#fff" opacity=".045">${rayons}</g>
    <g id="cocardes">${[0, 1, 2, 3, 4, 5].map(k => { const [x, y] = pol(268, k * 60 - 60); return `<g transform="translate(${x} ${y})" opacity=".85">
      <path d="M-13,20 L-24,82 L-8,68 L2,84 L6,22Z M13,20 L24,82 L8,68 L-2,84 L-6,22Z" fill="#c8323d" stroke="#fff" stroke-width="1.5"/>
      <circle r="42" fill="#c8323d"/><circle r="29" fill="#fff"/><circle r="16" fill="#2b4fa0"/><circle r="42" fill="none" stroke="${OR}" stroke-width="2.5"/></g>`; }).join("")}</g>
    <image id="decor" href="img/plateau-fond.jpg" x="8" y="8" width="984" height="984" preserveAspectRatio="xMidYMid slice"/>
  </g>
  <circle cx="${C}" cy="${C}" r="488" fill="none" stroke="url(#g-or)" stroke-width="15"/>
  <circle cx="${C}" cy="${C}" r="480" fill="none" stroke="${NAVY}" stroke-width="2" opacity=".6"/>`;

  // anneau : moulure dorée sur fond bleu nuit
  h += `<circle cx="${C}" cy="${C}" r="${R_ANN}" fill="none" stroke="${NAVY}" stroke-width="${R_ANN_OUT - R_ANN_IN}"/>
    <circle cx="${C}" cy="${C}" r="${R_ANN_IN + 5}" fill="none" stroke="url(#g-or)" stroke-width="6"/>
    <circle cx="${C}" cy="${C}" r="${R_ANN_OUT - 5}" fill="none" stroke="url(#g-or)" stroke-width="6"/>`;

  // cases de l'anneau
  const pas = 360 / N;
  for (let i = 0; i < N; i++) {
    const n = NOEUDS["r" + i];
    if (n.type === "medaillon") continue;
    const a = angleAnneau(i);
    const d = secteur(R_CASE_IN, R_CASE_OUT, a - pas / 2 + .7, a + pas / 2 - .7);
    if (SPECIALES[n.type]) {
      const sp = SPECIALES[n.type];
      h += `<g class="case" data-n="${n.id}"><path class="forme" d="${d}" fill="${sp.fond}" stroke="#fff" stroke-width="3"/>
        <text x="${n.x}" y="${n.y}" font-size="${n.type === "q493" ? 21 : 27}" font-weight="800" fill="#b3222d" font-family="system-ui, sans-serif" text-anchor="middle" dominant-baseline="central" transform="rotate(${a + 90} ${n.x} ${n.y})">${sp.icone}</text></g>`;
    } else {
      h += `<g class="case" data-n="${n.id}"><path class="forme" d="${d}" fill="${teinte(n.cat)}" stroke="#fff" stroke-width="3"/>
        <path d="${d}" fill="url(#g-brille)" pointer-events="none"/></g>`;
    }
  }

  // les 6 rayons vers le centre
  for (let k = 0; k < 6; k++) {
    const a = angleRayon(k);
    const [x1, y1] = pol(R_ANN_IN - 2, a), [x2, y2] = pol(R_HUB - 4, a);
    h += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${OR}" stroke-width="72"/>`;
    h += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${NAVY}" stroke-width="62"/>`;
    for (let j = 1; j <= 5; j++) {
      const n = NOEUDS[`s${k}_${j}`];
      h += `<g class="case" data-n="${n.id}" transform="rotate(${a + 90} ${n.x} ${n.y})">
        <rect class="forme" x="${n.x - 25}" y="${n.y - 20}" width="50" height="40" rx="7" fill="${teinte(n.cat)}" stroke="#fff" stroke-width="3"/>
        <rect x="${n.x - 25}" y="${n.y - 20}" width="50" height="40" rx="7" fill="url(#g-brille)" pointer-events="none"/></g>`;
    }
  }

  // les 6 médaillons : cadre doré, couleur du thème
  for (let k = 0; k < 6; k++) {
    const n = NOEUDS["r" + 7 * k];
    const cat = CATS[k] || {};
    h += `<g class="case medaillon" data-n="${n.id}">
      <circle cx="${n.x}" cy="${n.y}" r="${R_MED + 9}" fill="url(#g-or)" stroke="${NAVY}" stroke-width="4"/>
      <circle class="forme" cx="${n.x}" cy="${n.y}" r="${R_MED - 3}" fill="${teinte(k)}" stroke="#fff" stroke-width="3"/>
      <circle cx="${n.x}" cy="${n.y}" r="${R_MED - 3}" fill="url(#g-brille)" pointer-events="none"/>
      <text x="${n.x}" y="${n.y + 2}" font-size="40" text-anchor="middle" dominant-baseline="central">${esc(cat.icone || "★")}</text>
      <g id="m-ok-${k}" opacity="0"><circle cx="${n.x + 40}" cy="${n.y - 40}" r="17" fill="#fff" stroke="${NAVY}" stroke-width="3"/>
        <path d="M${n.x + 32},${n.y - 40} l6,6 l11,-12" fill="none" stroke="#2f8a3b" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></g>
    </g>`;
  }

  // centre = l'Élysée, entouré des 6 parrainages
  h += `<g class="case" data-n="c">
    <circle class="forme" cx="${C}" cy="${C}" r="${R_HUB}" fill="#fbf6ea" stroke="${OR}" stroke-width="8"/>`;
  for (let k = 0; k < 6; k++) {
    const a = angleRayon(k);
    h += `<path id="hub-${k}" d="${secteur(52, 87, a - 30 + 2, a + 30 - 2)}" fill="${teinte(k)}" stroke="#fff" stroke-width="2" opacity=".2"/>`;
  }
  h += `<image href="img/photos/elysee.jpg" x="${C - 88}" y="${C - 46}" width="176" height="92" preserveAspectRatio="xMidYMid slice" clip-path="url(#clip-centre)"/>
    <circle cx="${C}" cy="${C}" r="45" fill="none" stroke="url(#g-or)" stroke-width="7"/></g>`;

  h += `<g id="halos"></g>`;
  h += `<g id="pions"></g>`;
  svg.innerHTML = h;
  // pas de décor Gemini : on retire l'image pour garder le décor dessiné
  const decor = svg.querySelector("#decor");
  const test = new Image();
  test.onerror = () => decor.remove();
  test.onload = () => svg.querySelector("#cocardes").remove();
  test.src = "img/plateau-fond.jpg";

  svg.addEventListener("click", (ev) => {
    const g = ev.target.closest(".case");
    if (g && g.classList.contains("cible")) choisitDestination(g.dataset.n);
  });
}

/* ===================== jauge (le formulaire et ses 6 tampons) ===================== */
function dessineJauge() {
  const P = [[150, 196], [256, 196], [362, 196], [150, 338], [256, 338], [362, 338]];
  let h = `<g transform="rotate(-3 256 256)"><rect x="62" y="26" width="388" height="460" rx="12" fill="#000" opacity=".28" transform="translate(8 10)"/>
    <rect x="62" y="26" width="388" height="460" rx="12" fill="#fdfaf1"/>
    <path d="M62,38 a12,12 0 0 1 12,-12 h117 v20 H62Z" fill="#2b4fa0"/><path d="M321,26 h117 a12,12 0 0 1 12,12 v8 H321Z" fill="#c8323d"/>
    <text x="256" y="90" text-anchor="middle" font-size="35" font-weight="700" fill="${NAVY}" font-family="Didot, Georgia, serif">Parrainages</text>
    <path d="M110,112 H402 M110,430 H300 M110,452 H250" stroke="#c9c3b2" stroke-width="4"/>
    <path d="M326,446 c14,-32 24,-28 18,-4 s12,-20 20,-14 s-2,18 12,8 s16,-6 26,-2" fill="none" stroke="#2b4fa0" stroke-width="4" stroke-linecap="round"/>`;
  P.forEach(([x, y], k) => {
    h += `<circle cx="${x}" cy="${y}" r="44" fill="none" stroke="#c9c3b2" stroke-width="3" stroke-dasharray="7 7"/>
      <g transform="translate(${x} ${y}) rotate(${[-9, 6, -4, 8, -7, 5][k]})"><g id="j-${k}" class="tampon vide"><circle r="46" fill="${teinte(k)}"/><circle r="38" fill="none" stroke="#fff" stroke-width="3"/>
      <text y="2" font-size="40" text-anchor="middle" dominant-baseline="central">${esc((CATS[k] || {}).icone || "★")}</text></g></g>`;
  });
  document.getElementById("jauge-svg").innerHTML = h + "</g>";

  document.getElementById("legende").innerHTML = CATS.map((c, k) =>
    `<li id="leg-${k}"><i style="background:${teinte(k)}"></i>${esc(c.icone || "")} ${esc(c.nom)}</li>`).join("");
}

function majAffichage(nouveauSeg) {
  const j = J();
  j.segs.forEach((ok, k) => {
    const el = document.getElementById("j-" + k);
    el.classList.toggle("vide", !ok);
    if (k === nouveauSeg) { el.classList.remove("gagne"); void el.getBBox(); el.classList.add("gagne"); }
    document.getElementById("hub-" + k).setAttribute("opacity", ok ? "1" : ".2");
    document.getElementById("m-ok-" + k).setAttribute("opacity", ok ? "1" : "0");
    document.getElementById("leg-" + k).classList.toggle("ok", ok);
  });
  document.body.classList.toggle("multi", !solo());
  document.getElementById("c-tours").textContent = j.tours;
  document.getElementById("c-bonnes").textContent = j.bonnes;
  document.getElementById("c-ratees").textContent = j.ratees;
  document.querySelector("#c-tours + span").textContent = j.tours > 1 ? "tours" : "tour";
  document.getElementById("joueurs").innerHTML = solo() ? "" : etat.joueurs.map((x, i) =>
    `<li class="${i === etat.courant && etat.phase !== "fin" ? "actif" : ""}${etat.gagnant === i ? " gagnant" : ""}">
      <i class="pastille" style="background:${x.couleur}"></i><span class="nom">${esc(x.nom)}</span>
      <span class="mini">${x.segs.map((ok, k) => `<b style="${ok ? `background:${teinte(k)}` : ""}"></b>`).join("")}</span></li>`).join("");
  document.getElementById("jauge").title = `Parrainages de ${j.nom}`;
  const jk = document.getElementById("joker");
  jk.hidden = !j.jokers;
  jk.innerHTML = `<b>49.3</b> en réserve${j.jokers > 1 ? " × " + j.jokers : ""}`;
  const rec = Number(localStorage.getItem(CLE_RECORD));
  document.getElementById("record").textContent = solo() && rec ? `Record en solo : partie gagnée en ${rec} tour${rec > 1 ? "s" : ""}` : "";
  const btn = document.getElementById("btn-de");
  btn.disabled = etat.phase !== "lancer";
  btn.classList.toggle("pret", etat.phase === "lancer");
}

// crée les pions (un par joueur)
function creePions() {
  document.getElementById("pions").innerHTML = etat.joueurs.map((x, i) =>
    `<g class="pion" id="pion-${i}"><g class="corps">
      <ellipse cx="3" cy="8" rx="40" ry="40" fill="#000" opacity=".25"/>
      <circle r="40" fill="${x.couleur}" stroke="${NAVY}" stroke-width="7"/>
      <circle r="27" fill="none" stroke="${NAVY}" stroke-width="2" opacity=".35"/>
      <text y="2" font-size="${solo() ? 34 : 32}" font-weight="700" fill="${x.couleur === "#2b2b2b" ? "#fff" : NAVY}"
        text-anchor="middle" dominant-baseline="central" font-family="system-ui, sans-serif">${solo() ? "★" : i + 1}</text>
    </g></g>`).join("");
}

// place tous les pions ; plusieurs pions sur une même case s'écartent en cercle
function placePions() {
  const parCase = {};
  etat.joueurs.forEach((x, i) => (parCase[x.pos] = parCase[x.pos] || []).push(i));
  const calque = document.getElementById("pions");
  Object.entries(parCase).forEach(([id, liste]) => {
    const n = NOEUDS[id];
    liste.forEach((i, r) => {
      const ecart = liste.length > 1 ? (id === "c" ? 40 : 30) : 0;
      // écart perpendiculaire au rayon : côte à côte sur la case plutôt que sur les cases voisines
      const base = id === "c" ? -Math.PI / 2 : Math.atan2(n.y - C, n.x - C) + Math.PI / 2;
      const a = base + (2 * Math.PI * r) / liste.length;
      deplacePion(i, n.x + ecart * Math.cos(a), n.y + ecart * Math.sin(a));
    });
  });
  // le joueur courant passe au-dessus des autres
  const g = document.getElementById("pion-" + etat.courant);
  if (g) calque.appendChild(g);
}
function deplacePion(i, x, y) {
  const g = document.getElementById("pion-" + i);
  const actif = i === etat.courant;
  const s = solo() ? 0.9 : actif ? 0.78 : 0.6;
  g.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
  g.classList.toggle("actif", actif && !solo());
}

function message(html) { document.getElementById("message").innerHTML = html; }

/* ===================== dé ===================== */
const POINTS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
function afficheDe(v) {
  const f = document.querySelector("#btn-de .faces");
  if (!f.children.length) f.innerHTML = "<i></i>".repeat(9);
  f.classList.toggle("vide", !v);
  [...f.children].forEach((el, i) => el.classList.toggle("on", !!v && POINTS[v].includes(i)));
}

function lance() {
  if (etat.phase !== "lancer") return;
  etat.phase = "roule";
  majAffichage();
  const btn = document.getElementById("btn-de");
  btn.classList.remove("roule"); void btn.offsetWidth; btn.classList.add("roule");
  Sons.de();
  let n = 0;
  const t = setInterval(() => {
    afficheDe(1 + Math.floor(Math.random() * 6));
    if (++n >= 8) {
      clearInterval(t);
      const v = 1 + Math.floor(Math.random() * 6);
      etat.de = v;
      afficheDe(v);
      proposeDestinations(v);
    }
  }, 65);
}

/* ===================== déplacements ===================== */
let chemins = {};
function destinations(depart, d) {
  const res = {};
  const marche = (id, chemin) => {
    if (chemin.length - 1 === d) { if (!res[id]) res[id] = chemin.slice(); return; }
    for (const v of NOEUDS[id].voisins) {
      if (chemin.includes(v)) continue;
      chemin.push(v); marche(v, chemin); chemin.pop();
    }
  };
  marche(depart, [depart]);
  // avec les 6 parrainages, on peut s'arrêter au centre même si le dé dépasse
  if (J().segs.every(Boolean) && depart !== "c" && !res.c) {
    const prec = { [depart]: null }, file = [depart];
    while (file.length) {
      const u = file.shift();
      if (u === "c") break;
      for (const v of NOEUDS[u].voisins) if (!(v in prec)) { prec[v] = u; file.push(v); }
    }
    const ch = []; for (let u = "c"; u !== null; u = prec[u]) ch.unshift(u);
    if (ch.length - 1 <= d) res.c = ch;
  }
  return res;
}

function proposeDestinations(v) {
  chemins = destinations(J().pos, v);
  etat.phase = "choisir";
  majAffichage();
  const ids = Object.keys(chemins);
  // un voile assombrit le plateau ; une copie agrandie de chaque case jouable bat par-dessus le plateau
  const calque = document.getElementById("halos");
  calque.innerHTML = `<circle class="voile" cx="${C}" cy="${C}" r="495"/>`;
  ids.forEach(id => {
    const g = svg.querySelector(`.case[data-n="${id}"]`), n = NOEUDS[id];
    g.classList.add("cible");
    const copie = g.cloneNode(true);
    copie.querySelectorAll("[id]").forEach(e => e.removeAttribute("id"));
    // contour qui suit la forme : sombre dehors, blanc dedans
    const forme = copie.querySelector("circle, .forme");
    ["contour-sombre", "contour-clair"].forEach(c => {
      const o = forme.cloneNode(); o.setAttribute("class", c); o.removeAttribute("stroke"); o.removeAttribute("stroke-width");
      copie.insertBefore(o, forme);
    });
    const place = (x, y) => { const e = document.createElementNS("http://www.w3.org/2000/svg", "g"); e.setAttribute("transform", `translate(${x} ${y})`); return e; };
    const dehors = place(n.x, n.y), bat = place(0, 0), dedans = place(-n.x, -n.y);
    bat.setAttribute("class", "bat" + (n.type === "medaillon" || n.type === "centre" ? " grand" : ""));
    dedans.append(copie); bat.append(dedans); dehors.append(bat); calque.append(dehors);
  });
  Sons.cible();
  message(solo() ? `Vous avez fait <b>${v}</b>. Touchez une case éclairée.` : `${qui()}<b>${v}</b> ! Touche une case éclairée.`);
}

function effaceCibles() {
  document.getElementById("halos").innerHTML = "";
  svg.querySelectorAll(".case.cible").forEach(g => g.classList.remove("cible"));
}

function choisitDestination(id) {
  if (etat.phase !== "choisir" || !chemins[id]) return;
  const chemin = chemins[id];
  effaceCibles();
  etat.phase = "marche";
  message("…");
  const i0 = etat.courant;
  const g = document.getElementById("pion-" + i0);
  let i = 1;
  const pas = () => {
    if (i >= chemin.length) { J().pos = id; sauve(); placePions(); setTimeout(() => arrive(id), 250); return; }
    const n = NOEUDS[chemin[i]];
    deplacePion(i0, n.x, n.y);
    g.classList.remove("saute"); void g.getBBox(); g.classList.add("saute");
    Sons.pas();
    i++;
    setTimeout(pas, 210);
  };
  pas();
}

/* ===================== questions ===================== */
function melange(t) { for (let i = t.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [t[i], t[j]] = [t[j], t[i]]; } return t; }

// une question ratée repasse en fin de paquet : elle revient quand les autres du thème sont passées.
// Une seule fois par tour de paquet ; sinon (ou s'il ne reste presque plus de cartes) elle attend la fin du paquet suivant.
function remetEnFin(cle, idx) {
  const p = etat.paquets[cle] || (etat.paquets[cle] = []);
  const r = etat.rates[cle] || (etat.rates[cle] = { remis: [], attente: [] });
  if (p.length >= 10 && !r.remis.includes(idx)) { p.unshift(idx); r.remis.push(idx); }
  else if (!r.attente.includes(idx)) r.attente.unshift(idx);
}

function tireQuestion(k) {
  const id = CATS[k].id;
  const cle = id;
  let p = etat.paquets[cle];
  let remelange = false;
  if (!p || !p.length) {
    const tous = QUESTIONS.map((q, i) => (q && q.cat === id ? i : -1)).filter(i => i >= 0);
    if (!tous.length) return { q: null };
    remelange = !!p;   // le paquet existait et a été épuisé
    const fin = (etat.rates[cle] || { attente: [] }).attente;   // ratées du paquet précédent : tout au fond
    p = etat.paquets[cle] = fin.concat(melange(tous.filter(i => !fin.includes(i))));
    delete etat.rates[cle];
  }
  const idx = p.pop();
  const revision = !!(etat.rates[cle] && etat.rates[cle].remis.includes(idx));
  sauve();
  return { q: QUESTIONS[idx], idx, remelange, revision };
}

function arrive(id) {
  const n = NOEUDS[id];
  if (n.type === "sondage") {
    etat.phase = "lancer"; sauve(); majAffichage();
    Sons.relance();
    message(`<b>📈 Sondage favorable</b> : ${solo() ? "rejouez" : nomJ() + " rejoue"} !`);
    return;
  }
  if (n.type === "q493") {
    const plein = J().jokers >= 2;
    if (!plein) J().jokers++;
    etat.phase = "lancer"; sauve(); majAffichage();
    Sons.relance();
    message(plein ? `<b>49.3</b> : deux en réserve, c'est le maximum. ${solo() ? "Rejouez" : nomJ() + " rejoue"} !`
      : `<b>49.3 obtenu</b> : il permettra de passer une question sans répondre. ${solo() ? "Rejouez" : nomJ() + " rejoue"} !`);
    return;
  }
  if (n.type === "censure") {   // recul de 2 cases, puis question de la case d'arrivée
    Sons.faux();
    message(`<b>🗳️ Motion de censure</b> : ${solo() ? "vous reculez" : nomJ() + " recule"} de deux cases !`);
    const i0 = Number(id.slice(1)), recul = [1, 2].map(d => "r" + ((i0 - d + N) % N));
    recul.forEach((r, t) => setTimeout(() => { const c = NOEUDS[r]; deplacePion(etat.courant, c.x, c.y); Sons.pas(); }, 900 + t * 350));
    setTimeout(() => { J().pos = recul[1]; sauve(); placePions(); }, 1650);
    setTimeout(() => arrive(recul[1]), 2000);
    return;
  }
  if (n.type === "centre") {
    if (J().segs.every(Boolean)) {
      const k = Math.floor(Math.random() * 6);
      poseQuestion(k, { finale: true });
    } else {
      choixCategorie();
    }
    return;
  }
  poseQuestion(n.cat, { medaillon: n.type === "medaillon" });
}

const voile = document.getElementById("voile");
const carte = document.getElementById("carte");
const contenu = document.getElementById("carte-contenu");
const bandeau = document.getElementById("carte-bandeau");

// bandeaux illustrés présents dans img/ (les autres affichent leur pictogramme)
const DECORS = new Set();
Object.keys(TEINTES).forEach(c => { const im = new Image(); im.onload = () => { DECORS.add(c); if (bandeau.style.backgroundImage.includes(`theme-${c}.`)) bandeau.classList.add("illustre"); }; im.src = `img/theme-${c}.jpg`; });
// couleur : rouge…orange (thèmes), noir (réglages, centre), argent (règles), victoire
// L'illustration img/theme-<couleur>.jpg s'affiche dans le bandeau si elle existe.
function ouvreCarte(couleur, titre, html) {
  carte.style.setProperty("--accent", ACCENTS[couleur] || NAVY);
  carte.style.setProperty("--teinte", TEINTES[couleur] || NAVY);
  bandeau.style.backgroundImage = `url("img/theme-${couleur}.jpg")`;
  bandeau.classList.toggle("illustre", DECORS.has(couleur));
  bandeau.innerHTML = titre;
  contenu.classList.remove("repondu");
  carte.classList.remove("avec-image");
  contenu.innerHTML = html;
  contenu.scrollTop = 0;
  voile.hidden = false;
  carte.style.animation = "none"; void carte.offsetWidth; carte.style.animation = "";
  Sons.carte();
}
function fermeCarte() { voile.hidden = true; carte.classList.remove("avec-image"); }
const titreBandeau = (icone, texte, sous) =>
  `<span class="b-icone">${esc(icone)}</span><span class="b-texte">${esc(texte)}</span>${sous ? `<span class="b-sous">${sous}</span>` : ""}`;

function choixCategorie() {
  etat.phase = "question"; majAffichage();
  ouvreCarte("noir", titreBandeau("🏛️", "Le palais"), `<div class="carte-texte">
    <p style="text-align:center">${solo() ? "Il vous manque" : esc(J().nom) + ", il te manque"} encore des parrainages.<br>Choisissez le thème de la question :</p></div>
    <div class="choix">${CATS.map((c, k) => `<button data-k="${k}" style="border-left:2.4cqw solid ${teinte(k)}">${esc(c.icone)} ${esc(c.nom)}</button>`).join("")}</div>`);
  contenu.querySelectorAll(".choix button").forEach(b => b.onclick = () => poseQuestion(+b.dataset.k, {}));
}

function poseQuestion(k, opts) {
  etat.phase = "question"; majAffichage();
  const cat = CATS[k];
  const j = J();
  const { q, idx, remelange, revision } = tireQuestion(k);
  const etiquettes = [];
  if (q && q.type) etiquettes.push(TYPES[q.type]);
  if (opts.medaillon && !j.segs[k]) etiquettes.push("✍️ parrainage");
  if (opts.finale) etiquettes.push("second tour");
  if (revision) etiquettes.push("🔁 révision");
  if (!solo()) etiquettes.push(esc(j.nom));
  const titre = titreBandeau(cat.icone, cat.nom, etiquettes.join(" · "));

  if (!q) {
    ouvreCarte(cat.couleur, titre, `<p class="carte-q">Pas encore de question dans ce thème.</p>
      <p class="carte-info">Ajoutez-en dans questions.js. En attendant, la case est offerte.</p>
      <div class="boutons"><button class="btn-carte">Continuer</button></div>`);
    contenu.querySelector(".btn-carte").onclick = () => resultat(true, k, opts, null);
    return;
  }

  const note = remelange ? `<p class="carte-info">Toutes les questions de ce thème sont passées : on remélange le paquet.</p>` : "";
  const joker = j.jokers && !opts.finale ? `<button class="btn-carte discret btn-493">Utiliser le 49.3 : passer sans répondre</button>` : "";
  const brancheJoker = () => { const b = contenu.querySelector(".btn-493"); if (b) b.onclick = () => passe493(idx); };
  if (q.etapes) { poseOrdre(q, { cat, titre, note, joker, k, opts, idx }); brancheJoker(); return; }
  const choix0 = choixDe(q);
  if (choix0) {
    const choix = melange(choix0.slice());
    const juste = String(q.reponse);
    ouvreCarte(cat.couleur, titre, `${note}${q.image ? vue(q.image, q.detail) : ""}<p class="carte-q${q.type === "DIT" || q.type === "PROPOSE" ? " citation" : ""}">${typo(q.q)}</p>
      ${q.indices ? `<ol class="indices">${q.indices.map((x, n) => `<li${n ? " hidden" : ""}>${typo(x)}</li>`).join("")}</ol><button class="btn-carte discret btn-indice">Un autre indice</button>` : ""}
      <div class="choix${q.tableaux ? " tableaux" : choix.every(c => c.length <= 24) ? " court" : ""}">${choix.map((c, i) => q.tableaux
        ? `<button data-i="${i}" aria-label="Photo ${i + 1}"><img src="${src(c)}" alt=""><span class="cartel"></span></button>`
        : `<button data-i="${i}">${typo(c)}</button>`).join("")}</div>
      <div id="apres">${joker}</div>`);
    brancheJoker();
    let vus = 1;
    const btnIndice = contenu.querySelector(".btn-indice");
    if (btnIndice) btnIndice.onclick = () => {
      contenu.querySelectorAll(".indices li")[vus++].hidden = false;
      if (vus === 3) btnIndice.remove();
    };
    carte.classList.toggle("avec-image", !!(q.image || q.tableaux));
    const boutons = [...contenu.querySelectorAll(".choix button")];
    boutons.forEach(b => b.onclick = () => {
      const bon = choix[+b.dataset.i] === juste;
      contenu.classList.add("repondu");
      contenu.querySelectorAll(".indices li").forEach(x => { x.hidden = false; });
      if (contenu.querySelector(".btn-indice")) contenu.querySelector(".btn-indice").remove();
      boutons.forEach(x => {
        const c = choix[+x.dataset.i];
        if (c === juste) x.classList.add("juste");
        else if (x === b) x.classList.add("faux");
        else if (!q.tableaux) x.hidden = true;
        if (q.tableaux) {   // après la réponse, chaque photo montre son titre et s'agrandit au toucher
          const o = PHOTOS[c] || {};
          x.querySelector(".cartel").textContent = o.t;
          x.onclick = () => agrandit(c);
        } else x.disabled = true;
      });
      bon ? Sons.bon() : Sons.faux();
      // la photo entière (après un détail), ou celle dont on parle
      const o = q.image || q.apres;
      if (o) {
        const ancien = contenu.querySelector(".photo");
        if (ancien) ancien.remove();
        contenu.insertAdjacentHTML("afterbegin", vue(o, false, true));
        carte.classList.add("avec-image");
      }
      conclut(q, bon, k, opts, idx, bon && q.indices ? ["Du premier coup !", "En deux indices !", "Trouvé !"][vus - 1] : null);
    });
  }
}

const BRAVOS = ["Adopté !", "Majorité absolue !", "Élu !", "Bravo !", "Plébiscité !"], RATES = ["Motion rejetée…", "Battu…", "Recalé…", "Raté…"];
const auHasard = (t) => t[Math.floor(Math.random() * t.length)];
// après la réponse : anecdote, verdict, bouton Continuer
function conclut(q, bon, k, opts, idx, verdict) {
  const ap = document.getElementById("apres");
  ap.innerHTML = `${q.info ? `<p class="carte-info">💡 ${typo(q.info)}</p>` : ""}
    <div class="boutons"><span class="carte-verdict ${bon ? "ok" : "ko"}">${verdict || auHasard(bon ? BRAVOS : RATES)}</span><button class="btn-carte">Continuer</button></div>`;
  ap.querySelector(".btn-carte").onclick = () => resultat(bon, k, opts, idx);
  contenu.scrollTop = 0;
}

// « Avant / après » : toucher les 3 étapes dans l'ordre chronologique (retoucher la dernière l'annule)
function poseOrdre(q, { cat, titre, note, joker, k, opts, idx }) {
  const bonOrdre = [0, 1, 2];
  let ordre; do ordre = melange([0, 1, 2]); while (ordre.join() === bonOrdre.join());
  ouvreCarte(cat.couleur, titre, `${note}<p class="carte-q">${typo(q.q)}</p>
    <div class="choix ordre">${ordre.map(e => `<button data-e="${e}"><i></i><span>${typo(q.etapes[e].t)}</span><small></small></button>`).join("")}</div>
    <div id="apres">${joker}</div>`);
  const boutons = [...contenu.querySelectorAll(".choix button")], choisis = [];
  const affiche = () => boutons.forEach(b => { const r = choisis.indexOf(b); b.querySelector("i").textContent = r >= 0 ? r + 1 : ""; b.classList.toggle("pris", r >= 0); });
  boutons.forEach(b => b.onclick = () => {
    if (choisis[choisis.length - 1] === b) { choisis.pop(); affiche(); return; }
    if (choisis.includes(b)) return;
    choisis.push(b);
    if (choisis.length === 2) choisis.push(boutons.find(x => !choisis.includes(x)));   // la 3e est forcée
    affiche();
    if (choisis.length < 3) return;
    const bon = choisis.every((x, r) => +x.dataset.e === r);
    contenu.classList.add("repondu");
    const zone = contenu.querySelector(".ordre");
    choisis.forEach((x, r) => { x.disabled = true; x.classList.add(+x.dataset.e === r ? "juste" : "faux"); });
    [...boutons].sort((x, y) => x.dataset.e - y.dataset.e).forEach(x => { x.querySelector("small").textContent = q.etapes[x.dataset.e].d; zone.appendChild(x); });
    bon ? Sons.bon() : Sons.faux();
    conclut(q, bon, k, opts, idx);
  });
}

// 49.3 : la question passe sans réponse ; on rejoue, mais sans parrainage
function passe493(idx) {
  J().jokers--;
  fermeCarte();
  Sons.relance();
  etat.phase = "lancer"; sauve(); majAffichage();
  message(`<b>49.3</b> : question adoptée sans vote. ${solo() ? "Rejouez" : nomJ() + " rejoue"} !`);
}

/* ===================== photos ===================== */
const src = (id, detail) => `img/${detail ? "details" : "photos"}/${id}.jpg`;
// une photo sur la carte ; sa légende n'apparaît qu'après la réponse
const legendeDe = (o) => `<b>${esc(o.t)}</b>${o.d ? " · " + esc(o.d) : ""}`;
function vue(id, detail, legende) {
  const o = PHOTOS[id] || {};
  return `<figure class="photo"><img src="${src(id, detail)}" data-id="${esc(id)}" data-detail="${detail ? 1 : ""}" alt="${legende ? esc(o.t) : "Photo à identifier"}">
    ${legende ? `<figcaption>${legendeDe(o)}</figcaption>` : detail ? `<figcaption>Détail de la photo</figcaption>` : ""}</figure>`;
}
const loupe = document.getElementById("loupe");
function agrandit(id, detail) {
  const o = PHOTOS[id] || {};
  const connu = contenu.classList.contains("repondu");
  loupe.innerHTML = `<img src="${src(id, detail)}" alt="">${connu ? `<p>${legendeDe(o)}${o.c ? `<small>Photo : ${esc(o.c)}</small>` : ""}</p>` : ""}`;
  loupe.hidden = false;
}
loupe.onclick = () => { loupe.hidden = true; };
contenu.addEventListener("click", (ev) => {
  const im = ev.target.closest(".photo img");
  if (im) agrandit(im.dataset.id, !!im.dataset.detail);
});

function credits() {
  const l = Object.values(PHOTOS).filter(o => o.c);
  ouvreCarte("argent", titreBandeau("📷", "Sources et photos"), `<div class="carte-texte credits">
    <p>Questions : d'après Wikipédia et les pages candidats de L'Hémicycle, consultées le 24 décembre 2026. Les programmes ont pu changer depuis.</p><p>Photos : Wikimedia Commons, réduites et parfois recadrées. Celles qui ne sont pas dans le domaine public :</p>
    <ul>${l.map(o => `<li><a href="${esc(o.p)}" target="_blank" rel="noopener">${esc(o.t)}</a> : ${esc(o.c)}${o.l ? ` (<a href="${esc(o.l)}" target="_blank" rel="noopener">licence</a>)` : ""}</li>`).join("")}</ul></div>
    <div class="boutons"><button class="btn-carte">Fermer</button></div>`);
  contenu.querySelector(".btn-carte").onclick = regles;
}

function resultat(bon, k, opts, idx) {
  fermeCarte();
  const j = J();
  let nouveau = null;
  if (idx !== null && idx !== undefined) {
    if (!bon) {
      remetEnFin(CATS[k].id, idx);
      if (!j.manques.includes(idx)) j.manques.push(idx);
    }
  }
  if (bon) {
    j.bonnes++;
    if (opts.finale) { return victoire(); }
    if (opts.medaillon && !j.segs[k]) { j.segs[k] = true; nouveau = k; setTimeout(Sons.bobine, 350); }
    const reste = j.segs.filter(s => !s).length;
    const rejoue = solo() ? "Rejouez." : `${nomJ()} rejoue.`;
    if (nouveau !== null) {
      message(reste ? `Parrainage <b>${esc(CATS[k].nom)}</b> signé ! Encore ${reste}. ${rejoue}`
                    : `Six parrainages ! ${solo() ? "Rejoignez" : nomJ() + " doit rejoindre"} <b>l'Élysée</b> au centre pour le second tour.`);
    } else {
      message(j.segs.every(Boolean) ? `Bonne réponse ! Cap sur <b>l'Élysée</b>, au centre. ${rejoue}` : `Bonne réponse : ${solo() ? "rejouez." : nomJ() + " rejoue."}`);
    }
  } else {
    j.ratees++;
    j.tours++;
    if (solo()) {
      message(opts.finale ? "Second tour perdu ! Ressortez et revenez à l'Élysée retenter votre chance." : `Raté. Tour n° ${j.tours} : lancez le dé.`);
    } else {
      etat.courant = (etat.courant + 1) % etat.joueurs.length;
      setTimeout(Sons.tour, 900);
      message(`Raté${opts.finale ? " (second tour)" : ""}. ${qui()}à toi de jouer !`);
      placePions();
    }
  }
  etat.phase = "lancer";
  sauve();
  majAffichage(nouveau);
}

// la liste des questions ratées d'un joueur, pour réviser après la partie
function listeARevoir(x) {
  const l = (x.manques || []).map(i => QUESTIONS[i]).filter(Boolean).slice(-6);
  if (!l.length) return "";
  return `<p class="reg-titre">À revoir${solo() ? "" : " : " + esc(x.nom)}</p><ul class="a-revoir">${l.map(q => {
    const o = q.tableaux ? q.reponse : q.image || q.apres;
    const rep = q.tableaux ? PHOTOS[o].t : q.reponse;
    return `<li>${o ? `<img src="${src(o)}" alt="">` : ""}<span>${typo(q.indices ? q.indices.join(" ") : q.q)} <b>${typo(rep)}</b></span></li>`;
  }).join("")}</ul>`;
}

function victoire() {
  const j = J();
  etat.phase = "fin"; etat.fini = true; etat.gagnant = etat.courant; sauve();
  setTimeout(Sons.victoire, 300);
  let corps;
  if (solo()) {
    const rec = Number(localStorage.getItem(CLE_RECORD));
    const record = !rec || j.tours < rec;
    if (record) localStorage.setItem(CLE_RECORD, j.tours);
    corps = `<p style="text-align:center">Vous voilà à l'Élysée ! Le chien est au jardin et la cave est au sous-sol.</p>
      <p style="text-align:center"><b>${j.tours}</b> tour${j.tours > 1 ? "s" : ""} · ${j.bonnes} bonnes réponses · ${j.ratees} ratées</p>
      ${record ? `<p class="carte-verdict ok">Nouveau record !</p>` : `<p class="carte-info">Record : ${rec} tours</p>`}`;
  } else {
    const classement = etat.joueurs.map((x, i) => ({ ...x, i }))
      .sort((a, b) => (b.i === etat.gagnant) - (a.i === etat.gagnant) || b.segs.filter(Boolean).length - a.segs.filter(Boolean).length || b.bonnes - a.bonnes);
    corps = `<p style="text-align:center">Six parrainages et un second tour réussi : les clés du palais sont là !</p>
      <ol class="classement">${classement.map(x => `<li><i class="pastille" style="background:${x.couleur}"></i>${esc(x.nom)}
        <span>${x.segs.filter(Boolean).length} ✍️ · ${x.bonnes} ✓</span></li>`).join("")}</ol>`;
  }
  corps += etat.joueurs.map(listeARevoir).join("");
  majAffichage();
  message(solo() ? "Partie gagnée !" : `${nomJ()} a gagné la partie !`);
  ouvreCarte("victoire", titreBandeau("🏆", solo() ? "Élu à l’Élysée !" : "Victoire " + (/^[aeiouyhàâéèêëîïôöûü]/i.test(j.nom) ? "d’" : "de ") + j.nom + " !"),
    `<div class="carte-texte">${corps}</div>
    <div class="boutons"><button class="btn-carte">Nouvelle partie</button></div>`);
  contenu.querySelector(".boutons .btn-carte").onclick = () => { fermeCarte(); reglages(false); };
}

/* ===================== règles, nouvelle partie ===================== */
// dé ou pion en mouvement : on attend la fin avant d'ouvrir une carte
const enMouvement = () => etat.phase === "roule" || etat.phase === "marche";
function regles() {
  if (enMouvement()) return;
  ouvreCarte("argent", titreBandeau("📖", "Règles"), `<div class="carte-texte regles">
    <p>On part de <b>l'Élysée</b>, au centre. Lancez le dé, puis touchez une case éclairée : on avance exactement du nombre indiqué, sans revenir en arrière.</p>
    <p>Chaque couleur est un thème. Bonne réponse : on rejoue. Mauvaise réponse : ${solo() ? "un tour de plus au compteur" : "la main passe au joueur suivant"}.</p>
    <p>Sur un grand <b>médaillon</b>, une bonne réponse donne un <b>parrainage</b>. Avec les six, revenez au centre (pas besoin du compte exact) pour le <b>second tour</b> : ${solo() ? "une bonne réponse et c'est gagné" : "le premier qui y répond juste gagne"}.</p>
    <ul class="speciales"><li><b>📈 Sondage favorable</b> : on rejoue.</li><li><b>🗳️ Motion de censure</b> : on recule de deux cases.</li><li><b>49.3</b> : à garder pour passer une question sans répondre (jamais au second tour, et sans gagner de parrainage).</li></ul>
    <p>Touchez une photo pour l'<b>agrandir</b>. Les questions ratées repassent <b>en fin de paquet</b>, après les autres questions du thème.</p></div>
    <div class="boutons"><button class="btn-carte discret" id="voir-credits">Sources et photos</button><button class="btn-carte" id="compris">Compris</button></div>`);
  contenu.querySelector("#voir-credits").onclick = credits;
  contenu.querySelector("#compris").onclick = () => { fermeCarte(); majAffichage(); };
}

// écran de début : nombre de joueurs (solo par défaut) et prénoms
function reglages(annulable) {
  let liste;
  try { liste = JSON.parse(localStorage.getItem(CLE_NOMS)); } catch (e) {}
  if (!Array.isArray(liste) || !liste.length) liste = [{ nom: "Joueur 1" }];
  liste = liste.map((p, i) => ({ nom: p.nom || "Joueur " + (i + 1) }));
  let n = 1;
  const avant = etat && etat.phase;
  if (etat) { etat.phase = "reglages"; majAffichage(); }
  const ligne = (i) => {
    const p = liste[i] || { nom: "Joueur " + (i + 1) };
    liste[i] = p;
    return `<div class="ligne-joueur"><i class="pastille" style="background:${COULEURS_J[i]}"></i>
      <input type="text" maxlength="14" value="${esc(p.nom)}" data-i="${i}" autocomplete="off" aria-label="Prénom du joueur ${i + 1}"></div>`;
  };
  ouvreCarte("noir", titreBandeau("🗳️", "Nouvelle partie"), `
    <p class="reg-titre">Combien de joueurs ?</p>
    <div class="nb-joueurs">${Array.from({ length: MAX_JOUEURS }, (_, i) => `<button data-n="${i + 1}">${i + 1}</button>`).join("")}</div>
    <p class="reg-titre">Prénoms</p>
    <div class="noms"></div>
    <div class="boutons">${annulable ? `<button class="btn-carte discret" id="reg-annule">Annuler</button>` : ""}<button class="btn-carte" id="reg-ok">Jouer</button></div>`);
  const zone = contenu.querySelector(".noms");
  const lit = () => zone.querySelectorAll("input").forEach(x => { liste[+x.dataset.i].nom = x.value.trim() || "Joueur " + (+x.dataset.i + 1); });
  const affiche = () => {
    lit();
    zone.innerHTML = Array.from({ length: n }, (_, i) => ligne(i)).join("");
    contenu.querySelectorAll(".nb-joueurs button").forEach(b => b.classList.toggle("choisi", +b.dataset.n === n));
  };
  contenu.querySelectorAll(".nb-joueurs button").forEach(b => b.onclick = () => { n = +b.dataset.n; affiche(); });
  affiche();
  contenu.querySelector("#reg-ok").onclick = () => {
    lit();
    const choisis = liste.slice(0, n);   // les prénoms des autres joueurs restent mémorisés
    try { localStorage.setItem(CLE_NOMS, JSON.stringify(liste)); } catch (e) {}
    demarre(nouvelEtat(choisis));
    message(solo() ? "Nouvelle partie. Lancez le dé !" : `Nouvelle partie à ${n}. ${qui()}à toi de commencer !`);
  };
  if (annulable) contenu.querySelector("#reg-annule").onclick = () => { fermeCarte(); etat.phase = avant === "reglages" ? "lancer" : avant; majAffichage(); };
}

function nouvellePartie() {
  if (enMouvement()) return;
  const enCours = etat && !etat.fini && etat.joueurs.some(x => x.bonnes || x.ratees);
  if (enCours && !confirm("Abandonner la partie en cours et en commencer une nouvelle ?")) return;
  reglages(true);
}

function demarre(e) {
  etat = e;
  chemins = {}; effaceCibles(); fermeCarte();
  creePions(); placePions(); afficheDe(etat.de); sauve(); majAffichage();
}

// « Prénom : » coloré, ou rien en solo
function nomJ() { return `<b class="nom-j" style="--c:${J().couleur}">${esc(J().nom)}</b>`; }
function qui() { return solo() ? "" : nomJ() + ", "; }

// texte affiché sur les cartes : échappé + espaces insécables de la typographie française
function typo(s) {
  return esc(s).replace(/« /g, "«&nbsp;").replace(/ ([»?!:;])/g, "&nbsp;$1");
}
function esc(s) { return String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

/* ===================== démarrage ===================== */
dessinePlateau();
dessineJauge();
verifieQuestions();
const sauvee = charge();
if (sauvee) {
  demarre(sauvee);
  if (etat.phase === "fin") message("Partie terminée. Touchez « Nouvelle partie » pour rejouer.");
  else if (etat.joueurs.some(x => x.bonnes || x.ratees)) message(`Partie reprise. ${qui()}${solo() ? "Lancez" : "lance"} le dé.`);
} else {
  demarre(nouvelEtat());
  reglages(false);
}

document.getElementById("btn-de").onclick = lance;
document.getElementById("btn-regles").onclick = regles;
const btnSon = document.getElementById("btn-son");
const majSon = () => { const on = !window.Sons || Sons.actif(); btnSon.textContent = on ? "🔔" : "🔕"; btnSon.title = on ? "Couper les bruitages" : "Remettre les bruitages"; btnSon.setAttribute("aria-label", btnSon.title); };
btnSon.onclick = () => { if (window.Sons) Sons.bascule(); majSon(); };
majSon();
document.getElementById("btn-nouvelle").onclick = nouvellePartie;
document.addEventListener("keydown", (e) => {
  if ((e.key === " " || e.key === "Enter") && etat.phase === "lancer" && voile.hidden) { e.preventDefault(); lance(); }
});
})();
