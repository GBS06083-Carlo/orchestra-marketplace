#!/usr/bin/env node
// Verifica che il certificato HTTPS locale esista e sia ancora valido; se manca,
// è scaduto o è illeggibile, lo rigenera con generate-ssl-cert.js.
//
// Pensato per stare davanti allo script `start:https`, dove un certificato scaduto
// si manifesta altrimenti come un errore oscuro del dev server.
//
// Legge le stesse variabili di generate-ssl-cert.js: SSL_DIR, SSL_NAME.
//
// Usa `crypto.X509Certificate`, nativo in Node, invece di invocare `openssl`:
// nessun binario esterno da avere installato, su nessuna piattaforma.

const fs = require('fs');
const path = require('path');
const { X509Certificate } = require('crypto');
const { execFileSync } = require('child_process');

const SSL_DIR = process.env.SSL_DIR || 'ssl';
const SSL_NAME = process.env.SSL_NAME || 'localhost';
const CERT = path.join(SSL_DIR, `${SSL_NAME}.crt`);
const KEY = path.join(SSL_DIR, `${SSL_NAME}.key`);
// Soglia a 24 ore: rigenerare oggi evita di scoprirlo domani a metà lavoro.
const MARGIN_MS = 24 * 60 * 60 * 1000;

let needsRegen = false;

if (!fs.existsSync(CERT) || !fs.existsSync(KEY)) {
  console.log('🔍 Certificato HTTPS non trovato.');
  needsRegen = true;
} else {
  try {
    const cert = new X509Certificate(fs.readFileSync(CERT));
    // Prima la leggibilità: un file corrotto farebbe fallire anche il
    // confronto di scadenza, ma il messaggio direbbe "scaduto", che manda a
    // cercare la causa sbagliata.
    if (new Date(cert.validTo).getTime() - Date.now() < MARGIN_MS) {
      console.log('🔍 Certificato HTTPS scaduto o in scadenza entro 24 ore.');
      needsRegen = true;
    }
  } catch {
    console.log('🔍 Certificato HTTPS illeggibile o corrotto.');
    needsRegen = true;
  }
}

if (needsRegen) {
  execFileSync(process.execPath, [path.join(__dirname, 'generate-ssl-cert.js'), '--force'], { stdio: 'inherit' });
} else {
  console.log('✅ Certificato HTTPS valido.');
}
