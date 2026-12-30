# Omgång 117 · SIE-export och samtidiga kundbyten

30 december 2026. F17 och F70 är delvis verifierade. Samma lokala maskin, syntetiska bolag, PostgreSQL, PostgREST, lokal inloggning och byggd Next-server. Jämförelse mellan `ad3ecded` och `b49e54f6`. Inga anrop till produktion.

## F17 · Rättade fel och mätning

Den tidigare exporten tog bara med aktiva konton och objekt i registren. En historisk transaktion kunde då hänvisa till ett konto, kostnadsställe eller projekt utan motsvarande förklaring i filen. I [regressionsprovet](../../../lib/reports/__tests__/sie-export.test.ts) fanns ett av fem förväntade konton före rättning. Nu finns alla fem, även det som bara användes i föregående års resultat. Inaktiva objekt som enbart förekom i undantagna bokslutsposter utelämnas.

[Exporten](../../../lib/reports/sie-export.ts) startar nu läsningen av jämförelseresultat samtidigt med ingående balanser. Båda läsningarna måste lyckas. Testet av samtidig start föll före ändringen. 93 av 93 riktade prov i fyra filer godkändes efteråt. Uppslagen har fortfarande separata databasögonblicksbilder. Vid parallell hämtning kan en export använda två anslutningar samtidigt.

### Resultat i sekunder

[Alla mätvärden](underlag/sie-117.tsv). HTTP-tid från anrop till mottagen sista byte, inklusive behörighetskontroll och framställning av fil. Inloggning och jämförelse mot facit ligger utanför tiden. Medianen är medelvärdet av de två mittersta observationerna när antalet är jämnt. P95 är närmaste rang uppåt och i dessa små serier samma som det högsta värdet.

| Belastning | Version | Antal | Median | P95 | Ingående balans, SQL medel | Resultat, SQL medel |
|---|---|---:|---:|---:|---:|---:|
| Upprepade exporter, en i taget | Före | 4 | 14,19 | 19,52 | 6,28 | 7,92 |
| Upprepade exporter, en i taget | Efter | 4 | 6,95 | 8,10 | 5,83 | 6,52 |
| 50 samtidiga användare | Före | 2 | 22,55 | 25,47 | 9,41 | 8,38 |
| 50 samtidiga användare | Efter | 6 | 13,00 | 18,90 | 7,87 | 8,90 |

Medianen för upprepade enskilda exporter sjönk med 51 procent. Summan av de två frågornas genomsnittliga exekveringstider sjönk från 14,20 till 12,35 sekunder. Efter ändringen överlappar frågorna i tid. Summerad exekveringstid är inget mått på CPU-tid. Under blandad last ökade medeltiden för resultatfrågan något. Litet urval, olika antal serier och varierande lokal maskinlast begränsar jämförelsen.

Första anropet efter enbart serverstart i den nya versionen tog 9,62 sekunder. I tre separata omstarter av både app och PostgreSQL tog de första exporterna 12,72, 11,00 respektive 6,11 sekunder. Följande anrop tog 9,61, 8,01 respektive 5,99 sekunder. Operativsystemets filcache tömdes inte. Före tidtagningen gjordes inloggning och kontrollfrågor för facit. Omstarterna visar därför inte en helt kall maskin.

### Filens innehåll

[Volymunderlaget](../../../tests/audit/volume.mjs) innehåller 100 000 verifikationer med 300 000 rader under 2025. De används som jämförelseår i 2026 års export. [Kontrollen](../../../tests/audit/extended/sie-previous.mjs) jämförde alla 121 verifikationer och 363 transaktionsrader under 2026 med SQL, inklusive serie, nummer, datum, konto och belopp. Varje fil var 17 806 byte och deklarerade PC8. Båda räkenskapsåren samt samtliga IB-, UB- och resultatrader jämfördes. Resultatet på 3001 för föregående år var −10 000 000 kr.

Det syntetiska föregående året är öppet och saknar bokslutspost. Därför summerar de två ingående balansraderna till 10 000 000 kr. Provet visar att exporten återger källan. Det intygar inte en avstämd årsövergång. Filen ska inte användas som ett färdigt bokslut. Volymprovet har endast tre använda konton och prövar ingen samtidig ändring av verifikationerna.

## F70 · Kundbyten med pågående export

[Två webbläsare](../../../tests/audit/extended/agency-switch.mjs) bytte bolag och återvände till utgångsbolaget. Vid varje riktning startade ytterligare 47 användare läsningar och en användare hämtade SIE-filen. [Listunderlag](underlag/listor-117.tsv) omfattar kundfakturor, leverantörsfakturor, kontoplan, verifikationer och kundbolag. Databasräknarna avser hela läsomgången och upprepas på varje rad i den gruppen.

| Version | Godkända läsningar | Godkända byten | Median byte | P95 byte | Byten inom 3 s |
|---|---:|---:|---:|---:|---:|
| Före | 94/94 | 4/4 | 7,54 s | 9,08 s | 0 |
| Efter | 282/282 | 12/12 | 6,26 s | 10,42 s | 0 |

[Tider per byte](underlag/byten-117.tsv) avser 390 respektive 1 440 pixlar. Rätt bolag, sparat val, utfärdad cookie och en enda navigering kontrollerades. Alla 250 konsulter hade ursprungsbolaget efter provet. Vid det långsammaste bytet efter ändringen gick 4,64 sekunder till bolagsvalet och 3,22 sekunder till nästa sidas svarshuvuden. Resterande 2,56 sekunder gick till dokumentet och synlig uppdatering. Tre sekunder är ett lokalt arbetsmål. Den tidigare störningen med [250 användare](slutprov-omgang-113.md) kan inte avskrivas utifrån denna lägre last.

## Reproduktion och kvarstående prov

I det isolerade laboratoriet körs `node tests/audit/extended/sie-previous.mjs 5` och därefter `AUDIT_SWITCH_TIMING=1 node tests/audit/extended/agency-bursts.mjs --switch --sie`. Kräver det lokala byråunderlaget, 250 konsulter, samma perioder och belopp som i provet, pg_stat_statements i extensions och tidsmätning på den lokala servern. Här användes en kopia av laboratoriets lokala anslutningsfil med port 58488 i stället för 58431. De lokala tjänsterna och inloggningarna hölls åtskilda från drift.

Fortsätt med flera samtidiga exporter, bred kontoplan och en separat lastgenerator för F09. Pröva avbrutna anslutningar och högre byrålast med kontroller av hela kundurvalet. Databasens buffertar och anslutningskö måste mätas separat från webbläsartiden.

## Samlad verifiering

Bygget av b49e54f6 skapade 365 av 365 sidor och rutter. 8 780 av 8 780 enhetsprov i 678 filer, typkontroll, ESLint på ändrade filer och projektkontroller passerade. 23 SIE-filer kontrollerades före och efter ändringen. Medianen för fyra upprepade exporter per version sjönk från 14,19 till 6,95 sekunder. Efter ändringen klarades 282 av 282 listkontroller och 12 av 12 kundbyten, men inget byte klarade tre sekunder. Bank- och AI-tjänster var inte konfigurerade lokalt. Inga nya migreringar, produktionsändringar, betalningar eller inlämningar.
