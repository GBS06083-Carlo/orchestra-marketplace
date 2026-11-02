#!/usr/bin/env node
// Genera un certificato HTTPS localmente attendibile per lo sviluppo, con mkcert
// (https://github.com/FiloSottile/mkcert).
//
// Perché mkcert e non un self-signed con openssl: mkcert emette da una CA locale
// registrata nel trust store di sistema (`mkcert -install`), quindi il certificato
// è attendibile anche per le sotto-risorse — fetch, iframe, worker — non solo per
// la navigazione diretta. Un self-signed supera l'avviso del browser sulla pagina
// e poi fa fallire in silenzio tutto ciò che la pagina carica.
//
// Personalizzabile dall'ambiente, con default adatti a un progetto qualunque:
//   SSL_DIR    cartella di destinazione          (default: ssl)
//   SSL_NAME   nome dei due file, senza suffisso (default: localhost)
//   SSL_HOSTS  host coperti dal certificato, separati da spazi (default: localhost "*.localhost" 127.0.0.1 ::1)
//   SSL_PORT   porta citata nei messaggi finali  (default: 4200)

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { execFileSync } = require('child_process');

const SSL_DIR = process.env.SSL_DIR || 'ssl';
const SSL_NAME = process.env.SSL_NAME || 'localhost';
const SSL_PORT = process.env.SSL_PORT || '4200';
const CERT = path.join(SSL_DIR, `${SSL_NAME}.crt`);
const KEY = path.join(SSL_DIR, `${SSL_NAME}.key`);

// Parola per parola, così un SSL_HOSTS con più host resta più argomenti e non uno solo.
const HOSTS = process.env.SSL_HOSTS
  ? process.env.SSL_HOSTS.split(/\s+/).filter(Boolean)
  : ['localhost', '*.localhost', '127.0.0.1', '::1'];

// --force salta la conferma interattiva: è così che la invoca check-ssl-cert.js.
const FORCE = process.argv.includes('--force') || process.argv.includes('-f');

function has(command) {
  try {
    execFileSync(process.platform === 'win32' ? 'where' : 'which', [command], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

// Il comando da suggerire dipende dal package manager del progetto, e dirne
// uno sbagliato manda l'utente a installare ciò che non usa.
function runCmd() {
  if (fs.existsSync('pnpm-lock.yaml')) return 'pnpm run';
  if (fs.existsSync('yarn.lock')) return 'yarn';
  if (fs.existsSync('bun.lockb')) return 'bun run';
  return 'npm run';
}

async function main() {
  console.log('🔐 Generazione del certificato HTTPS locale (mkcert)...');

  if (!has('mkcert')) {
    console.log('❌ mkcert non è installato.');
    console.log('   macOS:    brew install mkcert nss');
    console.log('   Linux:    consulta https://github.com/FiloSottile/mkcert#installation');
    console.log('   Windows:  choco install mkcert  (oppure scoop bucket add extras && scoop install mkcert)');
    console.log('   Poi, una volta sola: mkcert -install');
    process.exit(1);
  }

  fs.mkdirSync(SSL_DIR, { recursive: true });

  if (fs.existsSync(CERT) && fs.existsSync(KEY) && !FORCE) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const answer = await new Promise((resolve) => {
      rl.question(`⚠️  Il certificato esiste già in ${SSL_DIR}/. Vuoi rigenerarlo? (s/n): `, resolve);
    });
    rl.close();
    if (!/^s/i.test(answer.trim())) {
      console.log('✅ Operazione annullata: certificato esistente mantenuto.');
      return;
    }
  }

  try {
    execFileSync('mkcert', ['-cert-file', CERT, '-key-file', KEY, ...HOSTS], { stdio: 'inherit' });
  } catch {
    console.log('❌ Generazione del certificato fallita.');
    process.exit(1);
  }

  console.log('✅ Certificato generato.');
  console.log('');
  console.log('📁 File:');
  console.log(`   - ${CERT} (certificato)`);
  console.log(`   - ${KEY} (chiave privata)`);
  console.log('');
  console.log(`🚀 Avvio in HTTPS:  ${runCmd()} start:https`);
  console.log(`🌐 Indirizzo:       https://${SSL_NAME}:${SSL_PORT}`);
  console.log('');
  console.log('🔒 Il certificato è emesso dalla CA locale di mkcert. Se il browser mostra');
  console.log('   ancora un avviso, quella CA non è nel trust store: eseguila una volta con');
  console.log('   mkcert -install');
  console.log('');
  console.log(`⚠️  ${SSL_DIR}/ contiene una chiave privata: tienila fuori dal versionamento.`);
}

main();
