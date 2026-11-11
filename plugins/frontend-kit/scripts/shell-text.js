// Testo di un comando come lo esegue la shell: ciò che è citato o sta dentro un
// heredoc quotato non viene eseguito, quindi non si giudica. Condiviso dai guard
// che leggono i comandi, perché la definizione di "eseguito" deve coincidere.

// Il corpo di un heredoc quotato (`<<'EOF'`) è letterale: nessuna espansione,
// nessuna esecuzione. Documentare un comando distruttivo nel messaggio di una
// PR non è eseguirlo, e un blocco che scatta su ciò che stai scrivendo invece
// che su ciò che stai eseguendo è un blocco che verrà disattivato.
//
// Solo quotato: `<<EOF` nudo espande `$(...)`, quindi il suo corpo resta sotto
// esame. E solo se il delimitatore non va a un interprete, perché lì il corpo
// È lo script — `bash <<'EOF'` esegue tutto quello che contiene.
const INTERPRETER = /\b(?:(?:ba|z|k|da|fi)?sh|python3?|node|perl|ruby|xargs|eval|sudo)\b/;

function withoutQuotedHeredocs(source) {
  return source.replace(
    /<<-?\s*(['"])(\w+)\1([^\n]*)\n([\s\S]*?)^\s*\2\s*$/gm,
    (whole, quote, delimiter, rest, body, offset) => {
      // L'intera riga di apertura: ciò che precede il `<<` dice a chi va il
      // corpo, ciò che segue può ridirigerlo altrove (`<<'EOF' | bash`).
      const opener = source.slice(0, offset).split('\n').pop() + rest;
      if (INTERPRETER.test(opener)) {
        return whole;
      }
      // Si conservano le righe, così i numeri e i confini dei comandi restano
      // quelli del comando originale.
      return whole.replace(body, body.replace(/[^\n]/g, ' '));
    },
  );
}

// Una stringa quotata è un argomento, non un comando: il corpo di `--body
// "..."` o di `-m "..."` viene passato, non eseguito. Si svuota quindi il
// contenuto delle stringhe, conservandone la lunghezza perché i confini fra
// comandi restino dove sono.
//
// Gli apici singoli sono letterali e si svuotano interi. Nei doppi apici
// sopravvivono le sostituzioni — `$(...)` e i backtick vengono eseguiti anche
// lì dentro — quindi quelle si conservano e solo il resto viene svuotato.
const SUBSTITUTION = new RegExp(String.raw`\$\([\s\S]*?\)|` + '`[^`]*`', 'g');

function maskDoubleQuoted(whole, blank) {
  const inner = whole.slice(1, -1);
  SUBSTITUTION.lastIndex = 0;
  let masked = '';
  let cursor = 0;
  let found = SUBSTITUTION.exec(inner);
  while (found !== null) {
    masked += blank(inner.slice(cursor, found.index)) + found[0];
    cursor = found.index + found[0].length;
    found = SUBSTITUTION.exec(inner);
  }
  return `"${masked}${blank(inner.slice(cursor))}"`;
}

function withoutQuotedText(source) {
  const blank = (text) => text.replace(/[^\n]/g, ' ');
  return source
    .replace(/'[^'\n]*'/g, (whole) => `'${blank(whole.slice(1, -1))}'`)
    .replace(/"(?:\\.|[^"\\\n])*"/g, (whole) => maskDoubleQuoted(whole, blank));
}

module.exports = { withoutQuotedHeredocs, withoutQuotedText };
