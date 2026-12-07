const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { isSpec } = require('./lib');

const CODE_FILE = /\.(?:ts|tsx|js|jsx|mjs|cjs|vue|svelte)$/;
// Documenti che non descrivono il comportamento attuale: storia delle versioni,
// piani e specifiche datati (registrano una decisione, non si riscrivono) e la
// skill graphify, che graphify copia nel repository e aggiorna da sé.
const IGNORED_DOC = /(?:^|\/)(?:CHANGELOG|HISTORY|LICENSE)[^/]*$|(?:^|\/)node_modules\/|(?:^|\/)docs\/superpowers\/(?:plans|specs)\/|(?:^|\/)\.claude\/skills\/graphify\//i;
const MAX_DOC_BYTES = 300 * 1024;
const MAX_REPORTED = 5;

/**
 * Nomi con cui un documento può citare un file di codice: il nome completo
 * (`record-test-result.js`) e, se è abbastanza specifico, quello senza
 * estensione. Uno stem generico (`index`, `config`, `utils`) comparirebbe in
 * qualunque testo e farebbe scattare il promemoria a vuoto: si accetta solo
 * uno stem con trattino, trattino basso o maiuscole interne.
 * @param {string} file Percorso del file di codice.
 * @returns {string[]} I nomi da cercare.
 */
function namesOf(file) {
  const name = path.basename(file);
  const stem = name.replace(/\.[^.]+$/, '');
  const names = [name];
  if (stem.length >= 6 && /[-_]|[a-z][A-Z]/.test(stem)) {
    names.push(stem);
  }
  return names;
}

/**
 * Riconosce un nome citato come parola, non dentro un altro identificatore:
 * `lib` non è citato da `calibrate`, `lib.js` non da `mylib.js`.
 * @param {string} text Contenuto del documento.
 * @param {string} name Nome da cercare.
 * @returns {boolean} Vero se il nome compare.
 */
function cites(text, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\w-])${escaped}(?![\\w-])`).test(text);
}

/**
 * Elenca i documenti scritti a mano che citano file di codice nel commit e non
 * sono essi stessi nel commit: sono i candidati a essere rimasti indietro. Non
 * decide se lo sono, perché dipende da cosa è cambiato: lo fa chi committa.
 * La documentazione generata (`docs.dir` con `docs.generate`) è esclusa: si
 * rigenera solo in release, e citarla a ogni commit spingerebbe a rigenerarla.
 * @param {string} dir Cartella del progetto o del sottoprogetto.
 * @param {string[]} staged File nel commit, relativi alla radice del repository.
 * @param {object} cfg Configurazione del progetto.
 * @returns {{doc: string, files: string[]}[]} Fino a cinque documenti, con i file che citano.
 */
function docsToReview(dir, staged, cfg) {
  const code = staged.filter((file) => CODE_FILE.test(file) && !isSpec(file));
  if (code.length === 0) {
    return [];
  }
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  let top;
  let tracked;
  try {
    top = git('rev-parse', '--show-toplevel').trim();
    tracked = git('ls-files', '--full-name', '-z', '--', '*.md').split('\0').filter(Boolean);
  } catch {
    return [];
  }
  let generated = null;
  if (cfg.docs?.generate && cfg.docs?.dir) {
    generated = cfg.docs.dir.replace(/\/+$/, '');
  }
  const found = [];
  tracked
    .filter((doc) => !staged.includes(doc) && !IGNORED_DOC.test(doc))
    .filter((doc) => generated === null || !(doc === generated || doc.startsWith(`${generated}/`)))
    .forEach((doc) => {
      let text;
      try {
        if (fs.statSync(path.join(top, doc)).size > MAX_DOC_BYTES) {
          return;
        }
        text = fs.readFileSync(path.join(top, doc), 'utf8');
      } catch {
        return;
      }
      const files = code.filter((file) => namesOf(file).some((name) => cites(text, name)));
      if (files.length > 0) {
        found.push({ doc, files: files.map((file) => path.basename(file)) });
      }
    });
  // Più file citati prima; a parità i documenti più in superficie (README, guide), poi per nome.
  const depth = (doc) => doc.split('/').length;
  return found
    .sort((a, b) => b.files.length - a.files.length || depth(a.doc) - depth(b.doc) || a.doc.localeCompare(b.doc))
    .slice(0, MAX_REPORTED);
}

module.exports = { docsToReview };
