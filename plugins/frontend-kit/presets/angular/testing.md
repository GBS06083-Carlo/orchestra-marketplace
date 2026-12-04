# Regole di testing Angular

Blocco da inserire al posto di `{{TESTING_FRAMEWORK_RULES}}` nella sezione Testing del `CLAUDE.md` di un progetto Angular.

---

- File: `{file-sorgente}.spec.ts` accanto al sorgente.
- Setup: `TestBed.configureTestingModule` con i provider di test per HTTP e router secondo necessità. Servizi con `TestBed.inject`; interceptor forniti e iniettati dal `TestBed`.
- HTTP: `HttpTestingController` con `expectOne`, verifica di `request.method`, poi `flush`. Observable: `of(data)` / `throwError(() => err)`. Proprietà reattive dei servizi: `BehaviorSubject`. I mock restituiscono i tipi reali; aggiornali quando cambia la firma di un servizio condiviso.
- Membri privati: notazione a parentesi quadre, `component['privateProp']`, `component['privateMethod'](arg)`; per gli spy `{{SPY_API}}(component as any, 'privateMethod')`.
- Preferisci `async`/`await` a `fakeAsync`.
