const { atLeast, FRAMEWORK_SINCE } = require('./lib');

/**
 * Regola di riga: `test` riceve la riga pulita (senza commenti né stringhe) e
 * quella originale; `since` è la major da cui vale, `null` se vale sempre.
 * @typedef {{ since: number|null, test: (line: string, raw: string) => boolean, message: string }} LineRule
 */

/**
 * Riconosce una riga che è solo commento, dove un'API citata non è codice.
 * @param {string} raw Riga originale.
 * @returns {boolean} Vero per righe che iniziano con `//`, `/*` o `*`.
 */
function isCommentLine(raw) {
  return /^\s*(?:\/\/|\/\*|\*)/.test(raw);
}

const REACT_DOM_REMOVED = /\bReactDOM\.(?:render|hydrate|unmountComponentAtNode|findDOMNode)\s*\(|\b(?:unmountComponentAtNode|findDOMNode)\s*\(/;
const REACT_LEGACY_CONTEXT = /\b(?:childContextTypes|contextTypes|getChildContext|createFactory)\b/;
const REACT_STRING_REF = /<[A-Za-z][\w.]*\s[^>]*\bref=["']/;
const REACT_REMOVED_TEST_MODULES = /\b(?:from\s+|require\(\s*)['"](?:react-dom\/test-utils|react-test-renderer\/shallow)['"]/;

/** @type {Map<string, LineRule[]>} */
const RULES = new Map([
  ['angular', [
    {
      since: null,
      test: line => /\bconstructor\s*\(\s*[^)\s]/.test(line),
      message: 'constructor injection (usa inject())',
    },
    {
      since: FRAMEWORK_SINCE.angular.noAllowSignalWrites,
      test: line => /allowSignalWrites/.test(line),
      message: 'allowSignalWrites è vietato',
    },
    {
      since: null,
      test: line => /\bisDevMode\(\)/.test(line) && !/\bif\s*\(\s*isDevMode\(\)\s*\)/.test(line) && !/\bimport\b/.test(line),
      message: 'isDevMode() va usato solo come `if (isDevMode()) { ... }` diretto',
    },
  ]],
  ['react', [
    {
      since: FRAMEWORK_SINCE.react.removedApis,
      test: (line, raw) => !isCommentLine(raw) && REACT_DOM_REMOVED.test(line),
      message: 'API di react-dom rimossa in React 19 (usa createRoot/hydrateRoot da react-dom/client e root.unmount())',
    },
    {
      since: FRAMEWORK_SINCE.react.removedApis,
      test: (line, raw) => !isCommentLine(raw) && /\bpropTypes\s*=/.test(line),
      message: 'propTypes è ignorato da React 19 (usa TypeScript o un altro controllo dei tipi)',
    },
    {
      since: FRAMEWORK_SINCE.react.removedApis,
      test: (line, raw) => !isCommentLine(raw) && REACT_LEGACY_CONTEXT.test(line),
      message: 'Legacy Context e createFactory sono rimossi in React 19 (usa createContext e JSX)',
    },
    {
      since: FRAMEWORK_SINCE.react.removedApis,
      test: (line, raw) => !isCommentLine(raw) && (REACT_STRING_REF.test(raw) || /\bthis\.refs\b/.test(line)),
      message: 'ref di tipo stringa rimosso in React 19 (usa un ref callback o useRef)',
    },
    {
      since: FRAMEWORK_SINCE.react.removedApis,
      test: (line, raw) => !isCommentLine(raw) && REACT_REMOVED_TEST_MODULES.test(raw),
      message: 'modulo di test rimosso in React 19: importa act da react e usa Testing Library al posto dei renderer',
    },
  ]],
]);

/**
 * Regole di riga valide per il framework della configurazione e per la sua
 * major: una major non dichiarata le lascia tutte attive, come `atLeast`.
 * @param {object} cfg Configurazione del kit.
 * @returns {LineRule[]} Le regole applicabili, `[]` per un framework assente o sconosciuto.
 */
function applicableRules(cfg) {
  const rules = RULES.get(cfg.framework?.name) ?? [];
  return rules.filter(rule => rule.since === null || atLeast(rule.since, cfg));
}

module.exports = { applicableRules };
