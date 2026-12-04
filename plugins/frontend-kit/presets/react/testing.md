# Regole di testing React

Blocco da inserire al posto di `{{TESTING_FRAMEWORK_RULES}}` nella sezione
Testing del `CLAUDE.md` di un progetto React. Solo regole derivate dal
progetto e fatti sulla documentazione: gli strumenti di test non si impongono.

---

- File: il test sta accanto al sorgente, con il suffisso già in uso nel progetto (`{file-sorgente}.test.tsx` o `.spec.tsx`; `.jsx` se il progetto non usa TypeScript).
- Strumenti: usa quelli già presenti nel progetto (React Testing Library se c'è) e non introdurne di nuovi senza dirlo. Si testa il comportamento visibile all'utente: ruoli, testi, eventi; non lo stato interno né i dettagli di implementazione.
- Hook custom: testali attraverso un componente o con gli strumenti di test degli Hook già presenti nel progetto, non chiamandoli fuori da un componente.
- Asincronia: preferisci `async`/`await` e le query asincrone della libreria di test ai timer reali.
