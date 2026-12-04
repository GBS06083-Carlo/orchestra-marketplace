# Regole React, per soglia di versione

Blocco da inserire al posto di `{{FRAMEWORK_SECTION}}` nel `CLAUDE.md` di un
progetto React. Ogni voce porta la major da cui è valida: includi **solo**
quelle che la versione dichiarata in `.claude/frontend-kit.json` raggiunge, senza
intestazioni di soglia nel file finale.

Questo file contiene **solo fatti verificabili sulla documentazione di React**
(guida di upgrade a React 19, release notes). Non contiene scelte di team —
stato condiviso, caricamento dei dati, stile dei componenti, politica di
`useMemo`/`useCallback`: quelle le decide il progetto, e `init` le chiede o le
legge dal codice. Prescrivere un'API che non esiste ancora, o vietarne una
ancora legittima, è peggio che tacere.

---

## Sempre (qualsiasi major)

### React
- Le liste hanno una `key` stabile, ricavata dall'identificatore dell'elemento, non dall'indice, salvo liste puramente posizionali.
- Un componente non modifica le proprie props né lo stato direttamente: lo stato si aggiorna solo con la funzione di aggiornamento.

## Da React 16.8

- Gli Hook esistono solo da questa versione: si chiamano al livello superiore di un componente funzione o di un Hook custom, mai in condizioni, cicli o funzioni annidate (lo verifica `eslint-plugin-react-hooks`).

## Da React 18

- L'entry point usa `createRoot` (o `hydrateRoot` per il server rendering) da `react-dom/client`: `ReactDOM.render` e `ReactDOM.hydrate` restano in modalità legacy e segnalano un avviso.

## Da React 19

- **Rimossi**: `propTypes` (silenziosamente ignorato: usa TypeScript o un altro controllo dei tipi), `defaultProps` sui componenti funzione (usa i valori predefiniti dei parametri; i componenti a classe lo supportano ancora), Legacy Context (`contextTypes`, `getChildContext`: usa `createContext`), ref di tipo stringa (usa un ref callback o `useRef`), `React.createFactory` (usa JSX), `ReactDOM.render`, `ReactDOM.hydrate`, `unmountComponentAtNode` (usa `root.unmount()`), `ReactDOM.findDOMNode` (usa un ref al nodo DOM), `react-dom/test-utils` salvo `act`, `react-test-renderer/shallow`.
- `ref` è una prop normale nei componenti funzione: un componente nuovo non ha bisogno di `forwardRef`, che non è ancora rimosso (la rimozione è annunciata).
- `<Context value={...}>` si può usare al posto di `<Context.Provider>`, che sarà deprecato in una versione futura.
- `useFormState` è deprecato: usa `useActionState`.
- `act` si importa da `react`, non da `react-dom/test-utils`; `react-test-renderer` è deprecato a favore di React Testing Library.
