/* =====================================================================
   ÉLYSÉE 2027 — LES THÈMES ET LE FORMAT DES QUESTIONS
   =====================================================================
   Les questions sont dans questions/<thème>.js, UNE PAR LIGNE :

     candidat: TYPE @photo Question ? | bonne réponse | faux | faux | faux | anecdote

   candidat:  (facultatif) lepen, melenchon, lisnard… Pour retirer un candidat du
              jeu, ajouter son identifiant dans RETIRES ci-dessous.
   TYPE       (facultatif, en majuscules) DIT = Qui a dit ça ?   PROPOSE = Qui propose ça ?
              PHOTO = Photo mystère   INTRUS = L'intrus   et trois formats particuliers :
     VRAI affirmation | anecdote            (ou INTOX affirmation | anecdote)
     PORTRAIT indice 1 // indice 2 // indice 3 | bonne | faux | faux | faux | anecdote
     ORDRE consigne | étape 1 ~date | étape 2 ~date | étape 3 ~date | anecdote   (dans le bon ordre)
   @faure     montre la photo « faure » avec la question ; @@faure : un détail seulement
   #  …       les 4 réponses sont 4 photos à toucher (identifiants)
   En 7e partie, on peut mettre une photo à montrer après la réponse :  … | anecdote | coty

   Les identifiants des photos sont ceux de outils/photos.txt.
   À éviter dans le texte : le caractère | et l'accent grave seul (`).
   ===================================================================== */

// L'ordre compte : 1er = médaillon du haut, puis dans le sens des aiguilles d'une montre.
window.CATEGORIES = [
  { id: "enfance",   nom: "Avant la gloire",  couleur: "rouge",  icone: "🍼" },
  { id: "cv",        nom: "Le CV",            couleur: "bleu",   icone: "🧳" },
  { id: "programme", nom: "Le programme",     couleur: "jaune",  icone: "📜" },
  { id: "phrases",   nom: "Petites phrases",  couleur: "vert",   icone: "🎤" },
  { id: "jardin",    nom: "Jardin secret",    couleur: "violet", icone: "🐈" },
  { id: "elysee",    nom: "L’Élysée",         couleur: "orange", icone: "🏛️" },
];
window.CANDIDATS = {
  lepen: "Marine Le Pen", melenchon: "Jean-Luc Mélenchon", lisnard: "David Lisnard", glucksmann: "Raphaël Glucksmann",
  philippe: "Édouard Philippe", attal: "Gabriel Attal", retailleau: "Bruno Retailleau", zemmour: "Éric Zemmour",
  villepin: "Dominique de Villepin", roussel: "Fabien Roussel",
};
const RETIRES = [];   // ex. ["lisnard"] : ses questions ne sont plus posées

window.QUESTIONS = [];
window.questions = function (cat, texte) {
  texte.split("\n").map(l => l.trim()).filter(Boolean).forEach(ligne => {
    let m, type = "", qui = "";
    ligne = ligne.replace(/'/g, "’");
    if ((m = ligne.match(/^([a-z]+):\s+(.*)$/))) { qui = m[1]; ligne = m[2]; }
    if ((m = ligne.match(/^(VRAI|INTOX|DIT|PROPOSE|PHOTO|INTRUS|PORTRAIT|ORDRE)\s+(.*)$/))) { type = m[1]; ligne = m[2]; }
    const p = ligne.split("|").map(x => x.trim());
    const q = { cat, type, qui, q: p[0] };
    let attendu = 6;
    if (type === "VRAI" || type === "INTOX") {
      attendu = 2; q.type = "VRAI";
      q.reponse = type === "VRAI" ? "Vrai" : "Intox"; q.faux = [type === "VRAI" ? "Intox" : "Vrai"];
    } else if (type === "ORDRE") {
      attendu = 5;
      q.etapes = p.slice(1, 4).map(e => { const [t, d] = e.split("~").map(x => x.trim()); return { t, d }; });
      q.reponse = q.etapes.map(e => e.t).join(" → ");
      if (q.etapes.some(e => !e.d)) q.probleme = "chaque étape doit finir par ~date";
    } else {
      q.reponse = p[1]; q.faux = p.slice(2, 5);
      if (type === "PORTRAIT") { q.indices = p[0].split("//").map(x => x.trim()); q.q = "Qui suis-je ?"; if (q.indices.length !== 3) q.probleme = "il faut 3 indices séparés par //"; }
    }
    q.info = p[attendu - 1];
    if (p[attendu]) q.apres = p[attendu];
    if (p.length !== attendu && p.length !== attendu + 1) q.probleme = `il faut ${attendu} parties séparées par | (trouvé ${p.length})`;
    if ((m = q.q.match(/^(@@?)(\w+)\s+(.*)$/))) { q.image = m[2]; q.detail = m[1] === "@@"; q.q = m[3]; }
    else if ((m = q.q.match(/^#\s+(.*)$/))) { q.tableaux = true; q.q = m[1]; }
    // après « Qui a dit / propose ça ? », les portraits chinois et les noms de candidats : la photo du candidat
    if (!q.image && !q.apres && ["DIT", "PROPOSE", "PORTRAIT"].includes(q.type)) {
      const id = Object.keys(window.CANDIDATS).find(k => window.CANDIDATS[k] === q.reponse);
      if (id) q.apres = id;
    }
    if (qui && !window.CANDIDATS[qui]) q.probleme = `candidat « ${qui} » inconnu`;
    if (RETIRES.includes(qui)) return;
    window.QUESTIONS.push(q);
  });
};
