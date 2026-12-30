# F185 · Intervju om företaget

[Originalfyndet](knappar.md#L164) gäller ett intervjuval som skickade användaren tillbaka till översikten när modellen var avstängd. Det felet återkom inte i de lokala proven. De riktade proven omfattade också följande fel.

| Före rättning | Efter rättning |
| --- | --- |
| Modell avstängd efter att sidan öppnats. HTTP 503 gav ett allmänt anslutningsfel. | Serverns svenska förklaring visas med en länk till översikten. Inmatningen döljs. |
| Ett nekat första svar följt av `turn_complete` öppnade en tom konversation och dolde felet. | Felet visas i intervjun. Ett manuellt omförsök återanvänder känt samtals-id. |
| En ström som avslutades för tidigt gav antingen en fastnad profilguide eller en tom intervju. | Båda visar ett fel och erbjuder omförsök. |
| Knappen Generera om på första frågan saknade verkan. | Knappen visas först när användaren har svarat och fått ett svar. |
| Efter ett misslyckat användarsvar hamnade Generera om under en äldre hälsning. | Knappen kräver att den sista raden är ett assistentsvar utan pågående fel. |
| Ett lagringsfel i samtalet kunde följas av ett lyckat slutbesked. | Fel vid historikläsning eller sparande av användarens eller assistentens meddelande stoppar turen före `turn_complete`. Redan sparade rader finns kvar. |
| Vid läsfel kunde ett befintligt samtal se tomt ut eller ge en felsida för saknad konversation. | Ett meddelande och Försök igen läser om samma samtal utan att skicka ett nytt meddelande. |
| En direktlänk öppnade profilguiden för användare med enbart läsbehörighet, trots att bekräftelsen krävde skrivrätt. | Guiden visar ett besked och väg tillbaka. Även anropet som bygger och sparar profilen kräver skrivrätt. |

Ändringarna finns i [AgentOnboarding](../../../components/onboarding/agent/AgentOnboarding.tsx), [AgentChat](../../../components/agent/AgentChat.tsx), [samtalstjänsten](../../../lib/agent/chat/run-turn.ts), [samtalssidan](../../../app/(dashboard)/chat/[id]/page.tsx), [guiden](../../../app/(onboarding)/onboarding/agent/page.tsx) och [profilbygget](../../../app/api/agent/onboarding/stream/route.ts).

## Verifiering

Chromium med tangentbord i 390 och 1 280 pixlars bredd. Både snabbstarten i ett tomt företag och länken i en aktiv översikt öppnade guiden. Efter bekräftelse av ny respektive sparad profil öppnades den skapade konversationen med en fråga. Svar och Generera om använde samma id. Avstängd modell, läsbehörighet och sandlåda dolde båda ingångarna. Direktlänken till guiden tillät profilsparande med avstängd modell. Direktlänken till intervjun förklarade avstängd modell eller obekräftad profil. I sandlådan gick guiden till översikten och intervjulänken till förhandsvisningen. Omförsök fungerade efter misslyckad bekräftelse, avbruten profilström med omladdning, avbruten intervju och nekad startfråga.

Dessutom prövades direktlänken till guiden med läsbehörighet i båda modellägena. Fel vid hämtning av samtal respektive meddelanden följdes av omläsning på samma adress, med återställd syntetisk historik. Ett avvisat svar efter första frågan visade felet utan att lägga Generera om under den äldre frågan.

72 enhetstester godkändes i tio filer. [Prov av samtalstjänsten](../../../lib/agent/chat/__tests__/run-turn-thinking.test.ts) simulerade tre olika databasfel och kontrollerade att inget lyckat slutbesked skickades. Det nya [API-provet](../../../app/api/agent/invoke/__tests__/interview.test.ts) kör den riktiga intervjumallen och kontrollerar att den dolda startfrågan inte markerar deltagande. Första synliga användarsvaret begär en tidsstämpel. Avstängd modell och sandlåda gav 503 respektive 403 utan modell- eller skrivförsök.

```sh
CHROMIUM=/usr/bin/chromium node tests/audit/interview.mjs
node node_modules/.bin/vitest run --project unit --maxWorkers=1 lib/agent/chat/__tests__ app/api/agent/invoke/__tests__/interview.test.ts app/api/agent/onboarding/stream/__tests__/route.test.ts 'app/(dashboard)/chat/__tests__/availability.test.ts' lib/navigation/__tests__/nav-builder.test.ts
```

[Webbprovet](../../../tests/audit/interview.mjs) monterar sidornas komponenter lokalt. Navigering, inloggning, företagsdata, HTTP och modellsvar simuleras. API-proven körs separat. `AgentSetupBanner`, `NewUserChecklist` och `WelcomeGate` saknar anropande sida och räknas inte som aktiva ingångar. Återstår att pröva hela flödet i Next.js med testkonto, riktig modell, flera följdfrågor och beständig lagring inklusive omladdning.
