# Lab 1: Anteckningar och svar

Anteckningar från Lab 1 (The harness). Uppgifterna finns i [docs/breakout-sessions.md](../docs/breakout-sessions.md) och [docs/lab-assignments.md](../docs/lab-assignments.md).

Lab 1 har två delar:

1. **Breakout-session**, där vår grupp har topic 2: sessionsloggar.
2. **Labbuppgiften**, där vi bygger ut startern i [coding-harness/src/loop.ts](../coding-harness/src/loop.ts).

---

## Förberedelser

| Steg | Status | Anteckning |
| --- | --- | --- |
| Node.js 22.19 eller senare | ✅ | v26.13.1 |
| Konto på OpenRouter | ✅ | |
| API-nyckel | ✅ | Skapad under Keys på OpenRouter, med en låg kreditgräns |
| Nyckeln i en miljövariabel | ✅ | `OPENROUTER_API_KEY`, satt för användarkontot |
| Startern svarar på en prompt | ✅ | Svarade "Jag har verktygen read, write, edit och bash." |
| Kodagent | ✅ | Claude Code i desktop-appen |

Så sätter man nyckeln i PowerShell. Den sparas för användarkontot, och man måste öppna en ny terminal efteråt:

```powershell
[Environment]::SetEnvironmentVariable("OPENROUTER_API_KEY", "sk-or-...", "User")
```

Så kontrollerar man att den är satt. Kommandot visar bara `True` eller `False`, aldrig nyckeln:

```powershell
[bool][Environment]::GetEnvironmentVariable("OPENROUTER_API_KEY", "User")
```

**Lärdomar:**

- Skicka inte nyckeln till agenten. Allt man skriver i chatten sparas i klartext i sessionsloggen.
- Agenten kan inte heller sätta variabeln åt en. Varje kommando som agenten kör startar en egen process, och variabeln försvinner när processen avslutas.

---

## Del 1: Breakout-session, topic 2 sessionsloggar

> Most coding agents save each session in a file on your machine. What does your agent save about a session, and how do you add a session log to the starter?

### 1. Var sparar agenten sina loggar, och i vilket format?

Claude Code sparar en fil per session:

```
~/.claude/projects/<projektmapp>/<session-id>.jsonl
```

- `<projektmapp>` är projektets sökväg, där `\`, `:` och mellanslag har bytts mot `-`. Exempel: `C--Users-...-tech-evo-ai-masterclass`.
- `<session-id>` är ett UUID.
- Formatet är **JSONL**, alltså ett JSON-objekt per rad. Claude Code lägger till nya rader under hela sessionen, så filen överlever en krasch.

### 2. Var ligger en prompt, ett verktygsanrop och ett verktygsresultat i filen?

Här är tre rader från en riktig session. De är förkortade, och `…` markerar borttagen text.

**Rad A: prompten**

```json
{"parentUuid":null,"type":"user",
 "message":{"role":"user","content":"Vi har fått topic 2, vad ska vi göra?"},
 "uuid":"2efc83cd-…","timestamp":"2026-11-26T13:27:40.711Z",
 "permissionMode":"default","cwd":"C:\\…\\tech-evo-ai-masterclass",
 "sessionId":"f2c9a6c1-…","version":"2.1.330","gitBranch":"main"}
```

- `message` är exakt det som skickas till API:t.
- `parentUuid: null` betyder att det är första meddelandet. Varje rad pekar på sin förälder, så loggen är ett **träd** och inte en lista.
- Resten är metadata som aldrig skickas till modellen.

**Rad B: ett verktygsanrop**

```json
{"type":"assistant","message":{"model":"claude-opus-5-5","id":"msg_…",
  "content":[{"type":"tool_use","id":"toolu_016qN5hx…","name":"Glob",
              "input":{"pattern":"**/*.md"}}],
  "stop_reason":"tool_use",
  "usage":{"input_tokens":2,"cache_creation_input_tokens":24520,
           "cache_read_input_tokens":46648,"output_tokens":415,
           "output_tokens_details":{"thinking_tokens":120}}},
 "requestId":"req_…","effort":"medium"}
```

- Verktygsanropet är ett strukturerat `tool_use`-block med ett `id`, ett namn och `input` som JSON. Det är inte text som tolkas med regex, som i startern.
- `stop_reason: "tool_use"` betyder att modellen stannar och väntar på resultatet.
- `usage` visar tokens. Bara 2 input-tokens var nya, och resten låg i prompt-cachen.

**Rad C: ett verktygsresultat**

```json
{"type":"user","parentUuid":"26201d04-…",
 "message":{"role":"user","content":[{"tool_use_id":"toolu_01K2KAd6…",
   "type":"tool_result","content":"docs\\presentation.html:970: … topic 2 · part 2 …"}]},
 "toolUseResult":{"mode":"content","numLines":2,"totalLines":2},
 "permissionDecision":{"decision":"accept","source":"config","reasonType":"mode"}}
```

- Resultatet skickas med `role: "user"` och kopplas till anropet via `tool_use_id`.
- Det här resultatet hör till ett **Grep**-anrop och inte till Glob-anropet i rad B. De två anropen kördes parallellt, och det är bara id:t som visar vilket resultat som hör till vilket anrop.
- `permissionDecision` loggar varför verktyget fick köras.

### 3. Vad sparar filen utöver meddelandena?

- **Tid och plats:** `timestamp`, `cwd`, `gitBranch`, `sessionId` och vilken version av Claude Code som användes.
- **Tokens och modell:** `usage` (input, cache, output och thinking), `model`, `requestId` och `effort`.
- **Behörigheter:** `permissionMode` och `permissionDecision`.
- **Rader som inte är meddelanden:**
  - `queue-operation`: när prompten skickades.
  - `file-history-snapshot`: backup av filer, så att man kan ångra ändringar.
  - `custom-title` och `last-prompt`.
  - `tools-used`: vilka verktyg som har använts.
- **`attachment`-rader:** vad harnessen lade till i kontexten, till exempel CLAUDE.md, datum, modell och tillgängliga skills.
- **`api-request-shape`:** hur hela requesten såg ut, inklusive systemprompten. Raden är ungefär 160 kB.

**Varning:** loggen innehåller även privat information, till exempel e-postadress och hela den globala CLAUDE.md. Visa bara utdrag när ni presenterar.

### 4. Vad sparar startern, och när tappar den konversationen?

- Konversationen finns bara i minnet, i arrayen `conversation` ([loop.ts:74](../coding-harness/src/loop.ts)).
- Den skrivs ut på stderr med `console.error` ([loop.ts:98](../coding-harness/src/loop.ts)), men **bara** när stdin stängs.
- Inget sparas om tid, tokens eller modell, och det finns inget sätt att läsa in en konversation igen.

Startern tappar konversationen när:

- Användaren trycker Ctrl+C.
- Ett verktyg kastar ett fel, till exempel `read` på en fil som inte finns (`ENOENT`).
- Ett verktygsanrop har ogiltig JSON. Då kraschar `JSON.parse` i `extractToolCall`.
- Modellen ber om ett verktyg som inte finns.
- Modellen svarar `null`. Då kraschar `text.split` ([loop.ts:47](../coding-harness/src/loop.ts)). Vi såg det hända under testerna.
- API-svaret saknar `choices`, till exempel vid fel nyckel.

### 5. Design av en sessionslogg för startern

Ett utkast att diskutera i gruppen:

- **Var:** `.sessions/<tidsstämpel>-<sessionId>.jsonl` i arbetsmappen, eller `~/.coding-harness/sessions/`. Lägg mappen i `.gitignore`.
- **När:** lägg till en rad med `appendFile` direkt efter varje `conversation.push`. Det gäller systemprompten, varje prompt, varje svar och varje verktygsresultat. Då överlever loggen en krasch.
- **En rad:**

  ```json
  {"timestamp":"2026-12-03T10:15:00.000Z","sessionId":"…","role":"assistant",
   "content":"tool: read({\"path\":\"README.md\"})","model":"deepseek/deepseek-v4-flash",
   "usage":{"prompt_tokens":512,"completion_tokens":24}}
  ```

- **För att få med `usage`** måste `sendMessages` returnera mer än bara texten. OpenRouter skickar `data.usage` i svaret, men startern slänger det i dag.
- **Bonus:** med ett `sessionId` och en logg som innehåller allt kan man bygga funktionen "Återuppta en session" i Part 3.

### Verktyg och prompter

- **Verktyg:** Claude Code i desktop-appen, med verktygen Read, Grep och Bash för att läsa loggfilen.
- **Det här fungerade:**
  - Be agenten öppna den riktiga loggfilen och visa rader, i stället för att svara ur minnet.
  - Be agenten jämföra svaren med frågorna i uppgiften: "Har vi svarat på alla frågor?"
- **Det här fungerade sämre:** att fråga generellt om var loggar sparas. Svaren kommer då ur modellens minne och måste kontrolleras.

### Öppen fråga

- Hur länge sparar Claude Code sessionsloggarna innan de rensas? Vi tror att det finns en inställning för det, men vi har inte bekräftat det.
- Används trädet av `parentUuid` när man backar eller förgrenar en session?

---

## Del 2: Labbuppgiften

### Part 1: Följ en tur

**Windows-problem:** Ctrl+D och Ctrl+Z gav inget slut på inmatningen. De skickades som vanlig text till modellen. När man avslutar med Ctrl+C hinner startern inte skriva konversationen, så `conversation.json` blev tom.

**Lösning:** skicka prompten via `echo`. När texten tar slut får startern ett riktigt slut på inmatningen och skriver hela konversationen:

```powershell
cmd /c "echo Read coding-harness/README.md and tell me how to exit the agent.| node coding-harness/src/loop.ts 2> conversation.json"
```

**Steg 1–2: Starta och skicka prompten.** Prompten var `Read coding-harness/README.md and tell me how to exit the agent.`

**Steg 3: Vad skrivs ut?**

- Verktygsanropet skrivs ut: `tool: read({"path": "coding-harness/README.md"})`
- Svaret skrivs ut: "To exit the agent, press **Ctrl+D** at the `>` prompt."
- **Verktygsresultatet skrivs inte ut**, alltså innehållet i README. Det syns bara i konversationen.

**Steg 4–5: Meddelandena i `conversation.json`**

| # | role | Innehåll |
| --- | --- | --- |
| 0 | `system` | Systemprompten med verktygen och cwd |
| 1 | `user` | Prompten |
| 2 | `assistant` | `tool: read({"path": "coding-harness/README.md"})` |
| 3 | `user` | `tool_result("# Coding harness ...")`, hela filen |
| 4 | `assistant` | Svaret om Ctrl+D |

Verktygsresultatet har `role: "user"`, eftersom startern saknar en egen roll för verktyg.

**Steg 6: Antal requests**

- Startern skickade **två** requests för en enda prompt.
- Den andra innehöll även meddelande 2 och 3, alltså verktygsanropet och resultatet.
- Hela konversationen skickas om vid varje request.

**Steg 7–8: En fil som inte finns**

```
tool: read({"path": "docs/does-not-exist.md"})
[Error: ENOENT: no such file or directory, open '...\docs\does-not-exist.md']
```

- Felet fångades inte, så Node avslutades.
- **Konversationen finns ingenstans**, eftersom den bara låg i minnet.

**Det Part 1 visar:**

1. Man ser verktygsresultaten och hela konversationen först när man avslutar.
2. Ett verktyg som misslyckas stoppar agenten, och konversationen går förlorad.

### Part 2: Miniminivån

**Steg 1: Sessionslogg**

- [x] Skriv varje meddelande som en JSONL-rad i samma stund som det händer: systemprompten, prompter, svar och verktygsresultat.
- [x] Skriv ut verktygsresultaten i terminalen. Korta långa resultat i terminalen, men spara dem kompletta i loggen.

Så här byggde vi det i [loop.ts](../coding-harness/src/loop.ts):

- Loggen hamnar i `.sessions/<tidsstämpel>.jsonl` i arbetsmappen. Vid start skriver harnessen ut sökvägen: `Session log: ...`.
- Alla meddelanden går genom `recordMessage`, som lägger meddelandet i `conversation` och lägger till en rad i loggen med `appendFile`. Därför kan loggen och konversationen aldrig skilja sig åt.
- En rad i loggen ser ut så här: `{"timestamp":"...","role":"...","content":"..."}`.
- `printToolResult` skriver ut verktygsresultatet kortat till 300 tecken och anger hur långt hela resultatet är.
- `.sessions/` ligger i `.gitignore` i repots rot, eftersom loggarna innehåller allt man skriver.

**Test 1: Trace.** Kör README-prompten utan att avsluta och öppna loggen i en annan terminal.

- [x] Loggen visar systemprompten, prompten, verktygsanropet, resultatet och svaret.

Resultat: ✅ Godkänt. Vi läste loggen medan harnessen fortfarande körde, och den innehöll fem rader:

```
22:48:01.496Z  system     "You are a coding assistant operating inside a coding agent harness. ..."
22:48:01.502Z  user       "Read coding-harness/README.md and tell me how to exit the agent."
22:48:02.854Z  assistant  "\ntool: read({\"path\": \"coding-harness/README.md\"})"
22:48:02.860Z  user       "tool_result(\"# Coding harness\\r\\n\\r\\n ..."
22:48:03.948Z  assistant  "To exit the agent, press **Ctrl+D** at the `>` prompt."
```

**Steg 2: Fel som feedback.** Fånga felen och skicka texten till modellen som verktygsresultat.

- [x] Ett verktyg kastar ett fel, till exempel `read` på en fil som inte finns.
- [x] Ett okänt verktygsnamn.
- [x] Ogiltig JSON i argumenten.
- [x] Extra: modellen svarar `null`. Det fångas med `?? ""`.
- [ ] Extra: API:t svarar utan `choices`, till exempel vid fel nyckel. Det är inte hanterat och hör till Part 3 under OpenAI SDK.

Så här byggde vi det: `extractToolCall` hittar bara anropet. Den nya funktionen `runToolCall` kör det och gör om varje fel till text som börjar med `error:`:

| Fel | Vad modellen får |
| --- | --- |
| Okänt verktyg | `error: unknown tool "search". Available tools: read, write, edit, bash` |
| Ogiltig JSON | `error: arguments for read are not valid JSON: ...` |
| Verktyget kastar | `error: read failed: ENOENT: no such file or directory, ...` |

**Test 2: Recover.** Kör `Read docs/does-not-exist.md and tell me what it says.`

- [x] Agenten lever kvar och visar `>`.
- [x] Svaret säger att filen inte finns.
- [x] Loggen visar felet som ett verktygsresultat.

Resultat: ✅ Godkänt.

```
22:48:05.565Z  assistant  "tool: read({\"path\": \"docs/does-not-exist.md\"})"
22:48:05.568Z  user       "tool_result(\"error: read failed: ENOENT: no such file or directory, open '...docs\\does-not-exist.md'\")"
22:48:06.338Z  assistant  "The file `docs/does-not-exist.md` does not exist in the repository. There is nothing to read."
```

**Extra test: okänt verktyg.** Vi bad modellen anropa `search`. Den försökte två gånger, fick felet båda gångerna och föreslog sedan att använda `bash` i stället. Harnessen fortsatte att köra.

**Inte testat hela vägen: ogiltig JSON.** När vi bad modellen skicka `read({path: README.md})` rättade den själv till giltig JSON, så felvägen kördes aldrig. Koden är ett enkelt `try/catch` runt `JSON.parse`.

**Upptäckt:** Windows PowerShell 5.1 tar bort dubbla citattecken när man skickar en sträng som argument till ett externt program. Det gör det svårt att testa prompter som innehåller JSON från PowerShell.

### Part 3: Gör den till vår egen

Funktionen vi valde: **Återuppta en session**. Den bygger direkt på vårt topic och på loggen från Part 2.

**Hur den används:**

```powershell
node coding-harness/src/loop.ts --resume .sessions/<tidsstämpel>.jsonl
```

**Vad vi byggde** i [loop.ts](../coding-harness/src/loop.ts):

- `readResumePath` läser flaggan `--resume <fil>`.
- `loadSessionLog` läser loggen rad för rad och laddar in `role` och `content` i konversationen. En rad som inte är giltig JSON hoppas över med en varning. Det kan hända om harnessen kraschade mitt i en skrivning.
- Harnessen fortsätter att skriva i **samma loggfil**, så att en session alltid är en fil.
- Den använder systemprompten från loggen. Modellen fortsätter då med samma kontext som tidigare.
- Om loggfilen inte finns avslutas harnessen vid start med ett tydligt felmeddelande och felkod 1.

**När loggen och filerna på disk inte stämmer överens** lägger harnessen till ett meddelande från sig själv:

```
[harness] Session resumed at <tid>. Files on disk may have changed since the earlier messages.
Read a file again before you rely on its content or edit it.
```

**Testet:**

1. Starta en ny session och skriv `Remember the word banana.`
2. Avsluta och starta igen med `--resume`.
3. Skriv `What did I ask you before?`

**Resultat:** ✅ Godkänt. Svaret var: "You asked me to "Remember the word banana. Just confirm briefly." I confirmed it, and now you've resumed the session."

Loggfilen innehåller båda sessionerna:

```
1  22:54:27.929Z  system     "You are a coding assistant ..."
2  22:54:27.932Z  user       "Remember the word banana. Just confirm briefly."
3  22:54:29.228Z  assistant  "I remember the word: banana. What would you like to do next?"
4  22:54:29.442Z  user       "[harness] Session resumed at 2026-12-03T22:54:29.441Z. Files on disk may have changed ..."
5  22:54:29.445Z  user       "What did I ask you before?"
6  22:54:31.449Z  assistant  "You asked me to \"Remember the word banana. ...\" I confirmed it, and now you've resumed the session."
```

Ett extra test med en fil som inte finns gav `Cannot resume from .sessions/does-not-exist.jsonl: ENOENT ...` och felkod 1.

**Avvägningar:**

- **Samma fil eller en ny fil:** samma fil gör att en session alltid är en fil. Nackdelen är att man inte kan förgrena en session. Claude Code löser det med trädet av `parentUuid`.
- **Gammal systemprompt:** den ger samma kontext som tidigare. Nackdelen är att `cwd` kan vara fel om man startar från en annan mapp.
- **Meddelandet från harnessen** skickas med `role: "user"`, eftersom startern bara har tre roller. Prefixet `[harness]` gör det tydligt att det kommer från harnessen och inte från användaren. Modellen förstod det: den skrev "now you've resumed the session".
- **Ingår inte:** `--resume latest` för att automatiskt välja den senaste loggen.

---

## Att visa på presentationen

**Breakout-sessionen, ungefär 5 minuter**

- [ ] Ämnet: vad en sessionslogg är och vad Claude Code sparar.
- [ ] Verktygen vi använde.
- [ ] Prompter som fungerade och som inte fungerade.
- [ ] Tre loggrader med förklaringar, och vår design för startern.
- [ ] En öppen fråga.

**Labbuppgiften**

- [ ] Sessionsloggen från Test 2, med det misslyckade verktygsanropet, felet och svaret.
- [ ] En funktion från Part 3 och dess test.
- [ ] Något som överraskade oss. Kandidater:
  - Ctrl+D fungerar inte i Windows.
  - Modellen kan svara `null` och krascha startern.
  - Claude Code-loggen innehåller mycket mer än bara meddelandena.
