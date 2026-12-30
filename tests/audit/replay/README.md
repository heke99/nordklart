# Omprov i Chromium

Kör från projektroten med projektets Node-beroenden, esbuild, Playwright och Chromium. Ange vid behov sökvägen till Chromium med `CHROMIUM_PATH`. Varje fil körs fristående. För samtliga prov i följd kan du köra

```sh
for test in tests/audit/replay/*.mjs tests/audit/replay/*.cjs
do
  node "$test" || exit 1
done
```

Proven bygger riktiga komponenter med esbuild. De använder syntetiska uppgifter, simulerade API-svar och i vissa fall förenklade gränssnittskomponenter. De verifierar bland annat klick, fältvärden, begärda belopp och omförsök. Inloggning, verkliga banktjänster, e-postleveranser och myndighetsanslutningar ingår inte. Se respektive filnamn i `docs/audits/system/bevis-*.md` för berörda fynd.
