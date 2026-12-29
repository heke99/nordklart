# Checklista för 317 granskade poster

[Arbetsordning och instruktioner för nya fel](plan.md). Bekräfta varje ID med angivet omprov och tillhörande källprov. Anteckna ansvarig person, version, bevis och oberoende granskare före avslut. Två utredningar kräver ett dokumenterat ställningstagande.

## 1.01 · Verkligt schema och migreringar

**Databas** · [G1](plan-regler.md) · [G7](plan-regler.md)

Jämför installerade definitioner med rätt kodversion. Förklara 36 fält, en saknad historikpost, 19 textskillnader och två regler. Välj rätt namn eller ny migrering med datakontroll.

**Godkännandekrav**

Varje skillnad har beslut. Tom installation och uppgraderad kopia har samma kontrakt, återställningsprovet fungerar och befintliga rader bevaras.

- [ ] **F05 · P1** Avvikande kolumnnamn och uteblivna standardvärden · [fynd.md rad 51](fynd.md#L51)
- [ ] **R3 · P1** Migration saknas i liggaren och 19 aktiva texter avviker · [produktion.md rad 29](produktion.md#L29)
- [ ] **R4 · P2** Två databasregler väntar på formell validering · [produktion.md rad 31](produktion.md#L31)

## 1.02 · Kunder, bolag och fakturautkast

**API** · [G1](plan-regler.md) · [M](plan-lon-moms.md)

Anpassa anrop och standardvärden till beslutat schema. Återanvänd samma kund- och fakturatjänster för webb, import och v1.

**Godkännandekrav**

Ny kund får rätt villkor, befintlig kan faktureras och listan öppnas. Läs tillbaka exakt en kund och ett utkast per avsett försök i rätt bolag.

- [ ] **F01 · P0** Ny kund går inte att spara · [fynd.md rad 7](fynd.md#L7)
- [ ] **F02 · P0** Fakturautkast misslyckas också med befintlig kund · [fynd.md rad 17](fynd.md#L17)
- [ ] **F41 · P0** Bolagslistan ger 500 · [integration.md rad 67](integration.md#L67)
- [ ] **F42 · P0** Kund- och fakturafelen finns även i v1 · [integration.md rad 69](integration.md#L69)
- [ ] **F57 · P1** Kundimporten stannar efter godkänd förhandsgranskning · [bokningar.md rad 102](bokningar.md#L102)

## 1.03 · Registrering och inloggning

**Plattform** · [G3](plan-regler.md) · [G5](plan-regler.md)

Återställ lösenordssteget och destinationsvalet. Kvalificera tvetydiga kolumner. Gör demoroll och installation återupptagbara.

**Godkännandekrav**

E-postbekräftelse och inbjudan landar i rätt arbetsyta. Samtliga tio startval sparas på avsedd väg. Avbrott lämnar inget tomt exempelbolag.

- [ ] **F11 · P0** E-post bekräftas men lösenordsval uteblir · [fortsatt.md rad 36](fortsatt.md#L36)
- [ ] **F117 · P1** Accepterad inbjudan landar på marknadsföringen · [kundarbete.md rad 153](kundarbete.md#L153)
- [ ] **F177 · P1** Varje provat startval gick via reservvägen i databasen · [knappar.md rad 124](knappar.md#L124)
- [ ] **F180 · P1** En avbruten demo lämnar ett tomt exempelbolag · [knappar.md rad 140](knappar.md#L140)
- [ ] **F178 · P2** Även byråknappen leder till vanlig översikt · [knappar.md rad 130](knappar.md#L130)
- [ ] **F179 · P2** Pågående installation beskrivs som misslyckad · [knappar.md rad 136](knappar.md#L136)

## 1.04 · Skrivgräns, datum och verifikationsserier

**Bokföring** · [G1](plan-regler.md) · [B](plan-bokslut.md)

Dela validering mellan förhandsvisning och bokning. Kontrollera balans, datum, serie och luckor i transaktionen. Bevara kontering vid kopiering.

**Godkännandekrav**

Bara rätt år, öppen period och giltig serie tillåts. Även serie B kan läsas. En bekräftelse skapar en balanserad post, en nekad ingen.

- [ ] **F71 · P0** Bokföring utanför räkenskapsåret · [bokslut.md rad 39](bokslut.md#L39)
- [ ] **F04 · P1** Serie B visas som tom · [fynd.md rad 39](fynd.md#L39)
- [ ] **F43 · P1** Bekräfta efter förhandsvisning skapar ingen post · [integration.md rad 71](integration.md#L71)
- [ ] **F44 · P1** Förhandsvisningen godtar ofullständiga verifikationer · [integration.md rad 73](integration.md#L73)
- [ ] **F58 · P1** Kopiering och radrättelse tappar konteringsuppgifter · [bokningar.md rad 108](bokningar.md#L108)
- [ ] **F61 · P1** Utkast blir obalanserat vid avrundning · [bokningar.md rad 124](bokningar.md#L124)
- [ ] **F198 · P1** Manuell verifikationsserie avvisas på grund av 14 dolda val · [tryck.md rad 91](tryck.md#L91)
- [ ] **F98 · P2** V1 sparar en förklaring utan verifikationslucka · [bokslut.md rad 189](bokslut.md#L189)

## 1.05 · Tal, valuta och grundregister

**Import** · [G1](plan-regler.md) · [B](plan-bokslut.md)

Inför formatstyrd inläsning av minustecken, tusental, decimaler och datum. Behåll mappning och rättelser från förhandsvisning till sparande.

**Godkännandekrav**

−14 380,55 förblir negativt, 54 öre syns och alla IB-rader läses. Dubblett, tolkningskonflikt eller 31 februari ger radbesked och oförändrad huvudbok.

- [ ] **F54 · P0** Decimalkomma döljer differens och ändrar pris, enhet och moms · [bokningar.md rad 84](bokningar.md#L84)
- [ ] **F166 · P0** Negativt tusental tolkas som positiv insättning · [knappar.md rad 60](knappar.md#L60)
- [ ] **F55 · P1** Tillbaka förlorar rättelser och fel adress kan importeras · [bokningar.md rad 92](bokningar.md#L92)
- [ ] **F76 · P1** Svensk IB-fil tappar rader och ören · [bokslut.md rad 69](bokslut.md#L69)
- [ ] **F168 · P1** Dubbletter räknas som nya importer och ogiltig kalenderdag ger serverfel · [knappar.md rad 74](knappar.md#L74)

## 1.06 · SIE och status efter import

**Import** · [G1](plan-regler.md) · [B](plan-bokslut.md)

Separera IB, rörelse och jämförelseår. Spara mappning, radutfall och status samordnat. Ångra med spårbar historik och återkalla inaktuell verifiering.

**Godkännandekrav**

Export och återimport ger 900 kr en gång, rätt kontotyp för ränta och oförändrad balans. Återställd transaktion visas som misslyckad även via v1.

- [ ] **F72 · P0** SIE räknar ingående balans två gånger · [bokslut.md rad 45](bokslut.md#L45)
- [ ] **F107 · P0** Integrationens SIE-import rapporterar framgång efter återställd transaktion · [kundarbete.md rad 89](kundarbete.md#L89)
- [ ] **F15 · P1** Övergång mellan år och SIE · [fortsatt.md rad 62](fortsatt.md#L62)
- [ ] **F56 · P1** SIE-mappning bekräftas utan sparat resultat · [bokningar.md rad 98](bokningar.md#L98)
- [ ] **F93 · P1** Importen skapar räntekostnad som intäkt · [bokslut.md rad 165](bokslut.md#L165)
- [ ] **F94 · P1** Ångrad SIE lämnar kvar en verifieringsmarkering · [bokslut.md rad 169](bokslut.md#L169)
- [ ] **R1 · P1** Bankimport och verifikationsluckor kan sakna slutstatus · [produktion.md rad 10](produktion.md#L10)
- [ ] **F95 · P2** Misslyckad obokförd import ger fel vid borttagning · [bokslut.md rad 175](bokslut.md#L175)

## 1.07 · Svar, datatyper och leverantörsavbrott

**API** · [G4](plan-regler.md) · [G7](plan-regler.md)

Stäm av dokumenterade scheman mot svar. Validera datum och lås historisk kurs med källa. Gör tjänstefel särskiljbara från tomma svar.

**Godkännandekrav**

Alla 31 tidigare avvikelser provas med genererad klient. Saknad kurs ändrar inget belopp. Omöjligt datum och leverantörsfel får skilda besked.

- [ ] **F06 · P1** Externa tjänster och saknade förutsättningar · [fynd.md rad 60](fynd.md#L60)
- [ ] **F45 · P1** Genererade API-klienter får andra svar än schemat beskriver · [integration.md rad 75](integration.md#L75)
- [ ] **F143 · P1** Historisk valutakurs ersätts utan varning vid avbrott · [leverans.md rad 137](leverans.md#L137)
- [ ] **F144 · P2** Kursdatum och kommunlista ger svårtolkade fel · [leverans.md rad 143](leverans.md#L143)

## 1.08 · Urval, saldo och filer

**Rapporter** · [G1](plan-regler.md) · [B](plan-bokslut.md)

Använd samma period, kontofilter, sida och dataversion för skärm, PDF och Excel. Avvisa sena svar och för vidare balansvarningar.

**Godkännandekrav**

4–6 april ger 300 kr i alla format. Enkontouttag ger ett konto. Frågefel, felaktigt datum och obalans syns. Omladdning och sidbyte bevarar urval.

- [ ] **F188 · P0** Resultaträkning, PDF och Excel tar med belopp före vald period · [knappar.md rad 178](knappar.md#L178)
- [ ] **F189 · P0** Ett äldre svar ersätter det valda periodbeloppet utan varning · [knappar.md rad 192](knappar.md#L192)
- [ ] **F12 · P1** Kontosummorna blir ofullständiga utan felmeddelande · [fortsatt.md rad 42](fortsatt.md#L42)
- [ ] **F18 · P1** Huvudbokens Excel-fil innehåller fler konton än vyn · [granssnitt.md rad 34](granssnitt.md#L34)
- [ ] **F59 · P1** Kontosumman visar minus efter nollställning · [bokningar.md rad 114](bokningar.md#L114)
- [ ] **F190 · P1** Anpassat övergår till helår vid omladdning · [knappar.md rad 200](knappar.md#L200)
- [ ] **F205 · P1** Excel tappar varningen för en obalanserad balansräkning · [tryck.md rad 131](tryck.md#L131)
- [ ] **F207 · P1** Felaktigt datum återgår tyst till föregående bokföringsfilter · [tryck.md rad 149](tryck.md#L149)
- [ ] **V7 · P1** Rapportsidan uppmanar till att skapa ett år när läsningen misslyckas · [hel-webb.md rad 41](hel-webb.md#L41)
- [ ] **V8 · P1** Verifikationer från sida två står kvar under rubriken för sida ett · [hel-webb.md rad 47](hel-webb.md#L47)

## 1.09 · Fullständighet och återläsning

**Arkiv** · [G1](plan-regler.md) · [G3](plan-regler.md)

Generera delar i kontrollerade omgångar. Förteckna antal, storlek och fel per fil. Led avslut till faktisk export och ge nytt försök vid avbrott.

**Godkännandekrav**

Alla register, inklusive de fyra felande, kan öppnas och stämmas av efter återläsning av ett stort år. Saknad del blockerar klarstatus.

- [ ] **F68 · P0** Fullständigt arkiv ger HTTP 200 med fyra trasiga register · [bokningar.md rad 172](bokningar.md#L172)
- [ ] **F69 · P1** Storlekskontrollen stoppar arkiv för stort år · [bokningar.md rad 178](bokningar.md#L178)
- [ ] **V6 · P2** Exportlänken inför kontoavslut leder till rapportbiblioteket · [hel-webb.md rad 35](hel-webb.md#L35)

## 1.10 · Regler, gränser och formulär

**Bokföring** · [G1](plan-regler.md) · [G7](plan-regler.md)

Skilj tomt från explicit noll. Validera färdig inmatning. Kassera sena förslag när konto, post eller formulär byts.

**Godkännandekrav**

Noll förblir noll, 89 procent läses tillbaka som 89 och avbrutet val förändrar aldrig nästa post.

- [ ] **F36 · P1** Noll ersätts med standardvärden · [integration.md rad 53](integration.md#L53)
- [ ] **F60 · P1** Avbrutet konto och sent svar kan ändra nästa registrering · [bokningar.md rad 118](bokningar.md#L118)
- [ ] **F88 · P1** 89 procent sparas som 100 · [bokslut.md rad 143](bokslut.md#L143)
- [ ] **F201 · P1** Maxbelopp för automatisk bokföring ändras från noll till en krona · [tryck.md rad 105](tryck.md#L105)
- [ ] **F37 · P2** Oväntade förslag och tom beskrivning · [integration.md rad 55](integration.md#L55)

## 2.01 · Mottagare och personalkort

**Lön** · [L](plan-lon-moms.md) · [G3](plan-regler.md) · [G4](plan-regler.md)

Separera lön, förmån och konto. Töm värden uttryckligt, förhindra dubbla aktiva anställningsposter och kontrollera mottagaren igen när filen skapas.

**Godkännandekrav**

Ett rensat eller ogiltigt konto stoppar berörd fil. Ingen reserv med nollor. Enter sparar bara rätt formulär. Läs om alla värden efter nytt försök.

- [ ] **F193 · P0** Rensat lönekonto används i nästa betalfil · [tryck.md rad 59](tryck.md#L59)
- [ ] **F194 · P0** Ett ogiltigt kontonummer blir tio nollor i betalfilen · [tryck.md rad 67](tryck.md#L67)
- [ ] **F195 · P0** Enter tar bort en befintlig förmån och sparar en osparad lön · [tryck.md rad 73](tryck.md#L73)
- [ ] **F13 · P1** Dubbla aktiva anställda · [fortsatt.md rad 50](fortsatt.md#L50)
- [ ] **F196 · P1** Slutdatum, e-post och telefon ligger kvar efter rensning · [tryck.md rad 79](tryck.md#L79)
- [ ] **F197 · P1** Löneinställningarna går att välja men försvinner vid omladdning · [tryck.md rad 87](tryck.md#L87)

## 2.02 · Tid, frånvaro och attest

**Lön** · [L](plan-lon-moms.md) · [G3](plan-regler.md)

Versionsbind tid, avtal, ledighet och förmåner till beräkningen. Kräv ny attest efter ändring. Bevara giltig tid vid avslag.

**Godkännandekrav**

Sjukprovet ger 20 224,62 kr med ett avdrag. Pröva hel och del av dag, VAB, semestergrundande undantag, bonus, radering och omräkning mot lönebesked.

- [ ] **F27 · P0** Dubbelt sjukavdrag · [integration.md rad 33](integration.md#L33)
- [ ] **F28 · P0** Inaktuellt underlag kan granskas · [integration.md rad 35](integration.md#L35)
- [ ] **F29 · P0** Nekad ändring raderar tidigare tid · [integration.md rad 37](integration.md#L37)
- [ ] **F30 · P0** Raderade underlag påverkar fortsatt lön · [integration.md rad 39](integration.md#L39)
- [ ] **L5 · P0** Obetald ledighet ger full semesterersättning · [hel-lon.md rad 31](hel-lon.md#L31)
- [ ] **F31 · P1** Förhandsvisning och lönebesked skiljer sig · [integration.md rad 41](integration.md#L41)
- [ ] **F32 · P1** VAB och föräldraledighet ger 500 · [integration.md rad 43](integration.md#L43)
- [ ] **F33 · P1** Tid och anställningsvillkor · [integration.md rad 45](integration.md#L45)
- [ ] **L9 · P1** Negativ bonus sänker enbart semesterunderlaget · [hel-lon.md rad 55](hel-lon.md#L55)

## 2.03 · Lönebokning, semester och ackumulatorer

**Lön** · [L](plan-lon-moms.md) · [G1](plan-regler.md)

Separera bankutbetalning från fordran. Använd samma tecken för avdrag i beräkning och bokning. Stäm av semesteravsättning och historiska justeringar.

**Godkännandekrav**

Bankkontot motsvarar faktiskt urval även med negativt netto. 2920 och årsvärden kan återskapas per person. Historikfel stoppar beloppsbesked.

- [ ] **L2 · P0** Negativ nettolön ger fel totalsumma på bankkontot i bokföringsförslaget · [hel-lon.md rad 13](hel-lon.md#L13)
- [ ] **L3 · P0** Två nettoavdrag kvittas i lön men summeras vid bokning · [hel-lon.md rad 19](hel-lon.md#L19)
- [ ] **L4 · P1** Avsättningar på 2920 täcker inte årets tillägg · [hel-lon.md rad 25](hel-lon.md#L25)
- [ ] **L6 · P1** Nästa lönebesked tappar föregående skattejustering · [hel-lon.md rad 37](hel-lon.md#L37)
- [ ] **L7 · P1** Fel vid läsning av tidigare löner nollställer historiken i årssumman · [hel-lon.md rad 43](hel-lon.md#L43)

## 2.04 · AGI och skattebetalning

**Lön** · [L](plan-lon-moms.md) · [G4](plan-regler.md)

Dela utbetalningsdatum, frånvarodata, skattebelopp och bankdag. Behåll första bekräftelse. Skilj genererad, inskickad och kvitterad AGI.

**Godkännandekrav**

Decemberlön tillgänglig i januari redovisas rätt månad. Ingen differens på 200 kr. Saknad frånvaroläsning blockerar fil och fristen följer verklig status.

- [ ] **F84 · P0** Anställning från integrationen blockerar AGI · [bokslut.md rad 117](bokslut.md#L117)
- [ ] **F100 · P0** Skattebetalningens belopp skiljer sig mellan lön, AGI, skärm och betalfil · [kundarbete.md rad 49](kundarbete.md#L49)
- [ ] **L1 · P0** AGI följer arbetsmånaden när lönen betalas nästa år · [hel-lon.md rad 7](hel-lon.md#L7)
- [ ] **L8 · P0** AGI skapas utan frånvarouppgifter vid läsfel · [hel-lon.md rad 49](hel-lon.md#L49)
- [ ] **F101 · P1** Betalfilen kan ange en lördag och förfallodagen varierar mellan vyer · [kundarbete.md rad 55](kundarbete.md#L55)
- [ ] **F102 · P1** Ny betalningsbekräftelse skriver över första tidpunkten · [kundarbete.md rad 59](kundarbete.md#L59)
- [ ] **R2 · P1** Genererad AGI kan lämna fristen oförändrad · [produktion.md rad 11](produktion.md#L11)

## 2.05 · Besked och leverans

**Lön** · [L](plan-lon-moms.md) · [G3](plan-regler.md)

Namnge med unikt dokument-ID, bädda in teckensnitt och visa tillgängliga utskick först efter kontroll av kanal.

**Godkännandekrav**

Fyra personer får fyra olika öppningsbara besked även vid samma namn och Ł. Avstängd leverans utlovas inte.

- [ ] **F153 · P1** Namnar skriver över varandras lönebesked i ZIP-filen · [leverans.md rad 191](leverans.md#L191)
- [ ] **F154 · P1** Bokstaven Ł i efternamnet stoppar PDF-svaret · [leverans.md rad 197](leverans.md#L197)
- [ ] **F155 · P2** Personalformuläret utlovar ett avstängt utskick · [leverans.md rad 203](leverans.md#L203)

## 2.06 · Bankrader, delbetalning och vändning

**Reskontra** · [G1](plan-regler.md) · [G4](plan-regler.md)

Koppla bankrad och reskontrapost under lås. Kontrollera belopp, verifikationsreferens och rest. Vänd bara avsedd effekt och bevara källfakturan.

**Godkännandekrav**

125 minus 50 lämnar 75. Parallella försök ger 127 742 en gång. Rättning av dubblett lämnar övriga betalningar och saldon oförändrade.

- [ ] **F10 · P0** Betalning på 50 kr slutbetalade 125 kr · [fortsatt.md rad 23](fortsatt.md#L23)
- [ ] **F46 · P0** Samlingsbokning kan bokföras igen · [bokningar.md rad 38](bokningar.md#L38)
- [ ] **F47 · P0** Direktbokning godtar fel bankbelopp · [bokningar.md rad 46](bokningar.md#L46)
- [ ] **F49 · P0** Ta bort lämnar en bokförd skuld utan faktura · [bokningar.md rad 54](bokningar.md#L54)
- [ ] **F99 · P0** Rättning av en dubbelbokning återöppnar betalda fakturor · [kundarbete.md rad 43](kundarbete.md#L43)
- [ ] **F48 · P1** Betalda fakturor återkommer i Att bokföra · [bokningar.md rad 50](bokningar.md#L50)

## 2.07 · Betalfiler, urval och valuta

**Reskontra** · [G1](plan-regler.md) · [G4](plan-regler.md) · [M](plan-lon-moms.md)

Dela urvalsfråga, valuta, betalstatus, OCR och kursvinst mellan lista, matchning, förslag och fil. Visa avstämningslänk och hela urvalet.

**Godkännandekrav**

100 EUR vid kurs 11 redovisas som 1 100 SEK eller särredovisas. En okänd rad slutbetalar inget. Äldre exakta träffar hittas efter rad 50.

- [ ] **F34 · P1** Valutan försvinner i matchningsförslaget · [integration.md rad 49](integration.md#L49)
- [ ] **F50 · P1** Ändring kringgår kontroller för OCR och datum · [bokningar.md rad 60](bokningar.md#L60)
- [ ] **F52 · P1** Filstatus kan bli slutbetald på okänd rad · [bokningar.md rad 70](bokningar.md#L70)
- [ ] **F53 · P1** Urvalet i Att betala skiljer sig från filen · [bokningar.md rad 76](bokningar.md#L76)
- [ ] **F109 · P1** Massmatchning föreslår ignorerade och redan behandlade rader · [kundarbete.md rad 105](kundarbete.md#L105)
- [ ] **F110 · P1** En äldre exakt träff nås aldrig bakom 50 nyare bankrader · [kundarbete.md rad 111](kundarbete.md#L111)
- [ ] **F111 · P1** Bankrapporten visar en differens men saknar vägen till verifikationen · [kundarbete.md rad 115](kundarbete.md#L115)
- [ ] **M12 · P1** Förhandsvisning av delbetalning i euro utelämnar valutavinst · [hel-belopp.md rad 80](hel-belopp.md#L80)
- [ ] **V1 · P1** Genvägen till obetalda kundfakturor visar även betalda · [hel-webb.md rad 5](hel-webb.md#L5)
- [ ] **V2 · P1** Fakturalistan räknar 100 euro som 100 kronor · [hel-webb.md rad 11](hel-webb.md#L11)

## 2.08 · Överlåtelse och finansiering

**Krav** · [G4](plan-regler.md) · [G1](plan-regler.md)

Pröva ägare till fordran, regressval, giltighet, rest och betalning på nytt vid beslut. Separera lån och försäljning.

**Godkännandekrav**

Betald faktura kan inte finansieras. Överlåten fordran kan inte regleras en andra gång. Utgånget erbjudande kan ersättas.

- [ ] **F128 · P0** En överlåten fordran ligger kvar och kan betalas två gånger i bokföringen · [leverans.md rad 51](leverans.md#L51)
- [ ] **F129 · P0** Gammalt erbjudande betalar ut pengar på en redan betald faktura i simulatorn · [leverans.md rad 57](leverans.md#L57)
- [ ] **F138 · P1** Ogiltigt regressval blir ansökan utan regress · [leverans.md rad 113](leverans.md#L113)
- [ ] **F139 · P2** Lånet beskrivs som försäljning och en utgången offert blockerar omstart · [leverans.md rad 117](leverans.md#L117)

## 2.09 · Påminnelser och svar

**Krav** · [G4](plan-regler.md) · [G2](plan-regler.md)

Inför unikt utskickssteg, kontroll av avgiftsgrund och aktuell rest före varje körning. Ge avsedd mottagare en fungerande svarsväg.

**Godkännandekrav**

Tre försök ger högst en tillåten avgift för samma steg. Betald del krävs aldrig igen. Båda kundsvaren syns efter omläsning.

- [ ] **F130 · P0** Omtag ger tre avgifter och påminnelser i omvänd ordning · [leverans.md rad 63](leverans.md#L63)
- [ ] **F131 · P0** Svarssidan kräver den redan betalda delen igen · [leverans.md rad 69](leverans.md#L69)
- [ ] **F133 · P1** Kunden möts av inloggning och båda svarsknapparna misslyckas · [leverans.md rad 83](leverans.md#L83)

## 2.10 · Krediter, rabatter och moms

**Fakturor** · [M](plan-lon-moms.md) · [G1](plan-regler.md)

Lagra faktisk rabatt, momsandel, momstyp, avdragsandel och avrundning per rad. Vänd exakt ursprunget. Avbryt vid okänt momsbeslut eller saknad verifikation.

**Godkännandekrav**

Helkredit på 1 237 ger 1 237 och PDF visar 225 i provet för 25 procent. Delkredit och slutkredit tömmer rätt rest, inklusive nollmoms och varuexport.

- [ ] **M1 · P0** Helkredit efter rabatt bokar 250 kr mer än kreditfakturan · [hel-belopp.md rad 14](hel-belopp.md#L14)
- [ ] **M2 · P0** PDF visar för hög moms per skattesats efter rabatt · [hel-belopp.md rad 20](hel-belopp.md#L20)
- [ ] **M4 · P0** Varuexport krediteras som tjänst · [hel-belopp.md rad 32](hel-belopp.md#L32)
- [ ] **M9 · P0** Leverantörskredit återför dubbelt så mycket moms som företaget drog av · [hel-belopp.md rad 62](hel-belopp.md#L62)
- [ ] **M10 · P0** Uttryckligen nollställd radmoms återkommer som leverantörsskuld · [hel-belopp.md rad 68](hel-belopp.md#L68)
- [ ] **M11 · P0** Läsfel vid blandad verksamhet ger fullt momsavdrag · [hel-belopp.md rad 74](hel-belopp.md#L74)
- [ ] **M13 · P0** Kredit kan markeras färdig utan verifikation när återläsning misslyckas · [hel-belopp.md rad 86](hel-belopp.md#L86)
- [ ] **M7 · P1** Läsfel vid momsregistrering kan lägga 250 kr på fakturan · [hel-belopp.md rad 50](hel-belopp.md#L50)
- [ ] **M8 · P1** PDF avrundar trots uttryckligt val på fakturan · [hel-belopp.md rad 56](hel-belopp.md#L56)
- [ ] **M14 · P1** Textrad kan sänka restbeloppet utan avdrag på någon bokförd rad · [hel-belopp.md rad 92](hel-belopp.md#L92)

## 2.11 · ROT och RUT

**Fakturor** · [M](plan-lon-moms.md)

Fördela arbetskostnad inklusive moms per person och betalningsdatum. Kontrollera känt årsutrymme och separera ansökt, beslutad och återförd del.

**Godkännandekrav**

Kredit stämmer av skattefordran. Två personer och båda typerna av avdrag prövas vid gränsen. Okänt utrymme presenteras aldrig som beviljat.

- [ ] **M3 · P0** Krediterad ROT-faktura lämnar fordran på Skatteverket · [hel-belopp.md rad 26](hel-belopp.md#L26)
- [ ] **M5 · P1** ROT och RUT beräknas på arbetspris exklusive moms · [hel-belopp.md rad 38](hel-belopp.md#L38)
- [ ] **M6 · P1** ROT och RUT överskrider tillsammans personens tak utan varning · [hel-belopp.md rad 44](hel-belopp.md#L44)

## 2.12 · Representation och privata utlägg

**Utlägg** · [M](plan-lon-moms.md) · [G1](plan-regler.md)

Beräkna moms per tillfälle med deltagare och syfte. Skilj egen betalning från leverantörsskuld efter företagsform. Dela metod, datum och status.

**Godkännandekrav**

Samma måltid ger samma avdrag vid delade rader. Obesvarad deltagarfråga stoppar automatiken. Betalning, rättelse och rest stämmer i detalj och lista.

- [ ] **F163 · P0** Samma måltid ger olika moms beroende på radindelningen · [knappar.md rad 35](knappar.md#L35)
- [ ] **F164 · P0** Utläggsformuläret saknar antal deltagare och visar inte momsvarningen · [knappar.md rad 48](knappar.md#L48)
- [ ] **F165 · P0** Privat utlägg blir obetald leverantörsskuld · [knappar.md rad 54](knappar.md#L54)
- [ ] **F19 · P1** Kvitto och privat utlägg leder fel · [granssnitt.md rad 42](granssnitt.md#L42)
- [ ] **F172 · P1** Samma privata betalning har två datum och en dold förfallodag · [knappar.md rad 98](knappar.md#L98)
- [ ] **F173 · P1** Genvägen till betalda utlägg visar också obetalda · [knappar.md rad 104](knappar.md#L104)
- [ ] **F174 · P1** Utläggets detaljvy förklarar inte genomförd rättelse · [knappar.md rad 108](knappar.md#L108)
- [ ] **F175 · P2** Fel metodtext och ett otillåtet momsval · [knappar.md rad 112](knappar.md#L112)

## 2.13 · Momsperiod och rättelser

**Skatt** · [M](plan-lon-moms.md) · [G1](plan-regler.md)

Uteslut IB som ny omsättning. Koppla omvänd och blandad moms till ursprunglig bas och rättelserad.

**Godkännandekrav**

IB ändrar ingen periodruta. Rättning och omkörning ger exakt ett justerat underlag och öppningsbar momsrapport.

- [ ] **F126 · P0** Ingående balans blir ny moms · [leverans.md rad 37](leverans.md#L37)
- [ ] **F127 · P0** Automatisk rättelse överdriver underlaget för omvänd moms · [leverans.md rad 43](leverans.md#L43)
- [ ] **F142 · P1** Rättning av blandad moms släcker rapportvyn · [leverans.md rad 131](leverans.md#L131)

## 2.14 · Frister och skattekonto

**Skatt** · [L](plan-lon-moms.md) · [M](plan-lon-moms.md) · [B](plan-bokslut.md)

Skapa ny fristuppsättning i transaktion, bevara klara poster och skilj ångra från växla. Kontrollera verifikationsstatus och isolera kontaktfält.

**Godkännandekrav**

Årsjobb skapar förväntat antal unika datum. Vid avbrott ligger förra listan kvar. Tomt konto, frågefel, utkast och bokfört visas var för sig.

- [ ] **F103 · P0** Avklarad systemfrist raderas när nya datum inte går att skapa · [kundarbete.md rad 63](kundarbete.md#L63)
- [ ] **F132 · P0** Årets skattejobb rapporterar framgång utan att skapa frister · [leverans.md rad 75](leverans.md#L75)
- [ ] **F38 · P1** Ångra kan slutföra en post · [integration.md rad 59](integration.md#L59)
- [ ] **F39 · P1** Skatteuppgifter går förlorade · [integration.md rad 61](integration.md#L61)
- [ ] **F167 · P1** Skattekontot kallar en obokförd verifikation bokförd · [knappar.md rad 68](knappar.md#L68)
- [ ] **F169 · P1** Ett saknat skattefält hindrar även sparande av kontaktuppgifter · [knappar.md rad 80](knappar.md#L80)
- [ ] **F170 · P1** Otillgänglig skattetjänst visas som tomt konto · [knappar.md rad 86](knappar.md#L86)
- [ ] **F40 · P2** Kalenderurval och mallordning · [integration.md rad 63](integration.md#L63)

## 2.15 · Kund- och leverantörskort

**Fakturor** · [G1](plan-regler.md) · [G3](plan-regler.md) · [M](plan-lon-moms.md)

Sök i hela registret på servern, bevara sammanhang och uppdatera enbart ändrade fält. Skydda utkast mot förlust av motpart.

**Godkännandekrav**

Aktiv post efter rad 1 000 kan väljas, arkiverad utesluts från nya fakturor. Ommarkering bevarar historik. Tom frivillig uppgift fungerar.

- [ ] **F03 · P1** Sökning missar kunder, leverantörer och artiklar · [fynd.md rad 27](fynd.md#L27)
- [ ] **F20 · P1** En valfri leverantörsuppgift stoppar sparandet · [granssnitt.md rad 53](granssnitt.md#L53)
- [ ] **F112 · P1** Arkiverad kund går att välja för en ny faktura medan en aktiv kund saknas · [kundarbete.md rad 121](kundarbete.md#L121)
- [ ] **F113 · P1** Borttagning lämnar ett fakturautkast utan kund · [kundarbete.md rad 127](kundarbete.md#L127)
- [ ] **F114 · P1** Kundredigering riskerar att ändra språk och Peppol när bara en anteckning ändras · [kundarbete.md rad 133](kundarbete.md#L133)
- [ ] **F204 · P1** Ny faktura från en leverantör öppnar ett tomt leverantörsval · [tryck.md rad 123](tryck.md#L123)
- [ ] **F115 · P2** Omarkivering flyttar tidpunkten och kundkortet tappar sammanhang · [kundarbete.md rad 139](kundarbete.md#L139)

## 2.16 · Utkast, omvandling och leverans

**Fakturor** · [M](plan-lon-moms.md) · [G4](plan-regler.md)

Dela dokumentmodell, betalvillkor och kontroller mellan editor, proforma, självfaktura, schemakörning och v1. Bevara ändringar vid fel.

**Godkännandekrav**

0 dagar kvarstår. Momsmenyn har val. Redigering, kreditlänk, förhandsvisning och leverans fungerar. Två schemakörningar skapar en faktura per tillfälle.

- [ ] **F63 · P1** Omvandlad proforma förlorar moms, kontering och varuuppgifter · [bokningar.md rad 134](bokningar.md#L134)
- [ ] **F64 · P1** Utkast kan inte uppdateras från editorn och självfaktura hittar inte kunden · [bokningar.md rad 140](bokningar.md#L140)
- [ ] **F134 · P1** Schemat sparas men ingen återkommande faktura skapas · [leverans.md rad 89](leverans.md#L89)
- [ ] **F135 · P1** Leverans i v1 stannar före förhandsvisningen · [leverans.md rad 95](leverans.md#L95)
- [ ] **F199 · P1** Fakturainställningar ger serverfel även när bara betalningsfristen ändras · [tryck.md rad 95](tryck.md#L95)
- [ ] **F200 · P1** Noll dagars betalningsfrist skickas som 30 dagar · [tryck.md rad 101](tryck.md#L101)
- [ ] **F202 · P1** En intern länk tappar fakturaändringar efter sparfel · [tryck.md rad 111](tryck.md#L111)
- [ ] **F203 · P1** Detaljvyn saknar en synlig väg till redigering av ett utkast · [tryck.md rad 119](tryck.md#L119)
- [ ] **F51 · P2** Kreditnotan leder till fel adress · [bokningar.md rad 64](bokningar.md#L64)
- [ ] **F62 · P2** Otydliga svar på borttagna poster och underlagskrav · [bokningar.md rad 128](bokningar.md#L128)
- [ ] **F218 · P2** Momsmenyn öppnas utan några val på ny faktura · [tryck.md rad 224](tryck.md#L224)

## 2.17 · Inkorg och kopplingar

**Underlag** · [G1](plan-regler.md) · [G3](plan-regler.md)

Validera datum och valuta. Hantera koppling, borttagning och omtolkning konsekvent i båda riktningar. Filtrera och räkna på samma grundmängd.

**Godkännandekrav**

Avkopplad bilaga syns på rätt plats, länken är borttagen och historik finns. Konflikt ger tydligt besked. Sida två och frågefel skapar inga falska luckor.

- [ ] **F35 · P1** En bortkopplad bilaga ligger kvar i inkorgen · [integration.md rad 51](integration.md#L51)
- [ ] **F96 · P1** Konflikter vid dokumentkoppling ger 500 · [bokslut.md rad 179](bokslut.md#L179)
- [ ] **F148 · P1** Dubblettvarning saknas i dokumentlistan · [leverans.md rad 165](leverans.md#L165)
- [ ] **F149 · P1** Omtolkning sparas utan händelse och lämnar dokumentet i felkön · [leverans.md rad 169](leverans.md#L169)
- [ ] **F150 · P1** Omöjligt datum och ogiltig valuta sparas i inkorgen · [leverans.md rad 175](leverans.md#L175)
- [ ] **F151 · P1** Transaktionen behåller dokumentlänken efter byte och radering · [leverans.md rad 179](leverans.md#L179)
- [ ] **F152 · P1** Åtgärder på borttagen inkorgspost ger motstridiga besked · [leverans.md rad 185](leverans.md#L185)
- [ ] **V3 · P1** Uppgiften om saknade underlag öppnar en ofiltrerad lista · [hel-webb.md rad 17](hel-webb.md#L17)
- [ ] **V4 · P1** Antalet saknade underlag växlar mellan noll och ett vid sidbyte · [hel-webb.md rad 23](hel-webb.md#L23)
- [ ] **V5 · P1** Läsfel för bilagor får 20 kompletta verifikationer att se ofullständiga ut · [hel-webb.md rad 29](hel-webb.md#L29)

## 2.18 · Bankgiro och ansökningar

**Bank** · [G2](plan-regler.md) · [G4](plan-regler.md)

Rätta vägen från tillägg till inställning. Skilj lokal ansökan, extern referens, mottagen och aktiverad. Frigör datumfältet.

**Godkännandekrav**

Aktiv kund når rätt vy med tangentbord. Simulerat svar ger aldrig bekräftelse på skarp ansökan. Partnerns testkvittens krävs.

- [ ] **F21 · P1** Historiken blockerar bankavstämningens datumfält · [granssnitt.md rad 57](granssnitt.md#L57)
- [ ] **F22 · P1** Aktivering av Bankgiro öppnar fel inställning · [granssnitt.md rad 70](granssnitt.md#L70)
- [ ] **F136 · P1** Bankgiro visar felsida även efter aktiverat tillägg · [leverans.md rad 101](leverans.md#L101)
- [ ] **F137 · P1** Förhandsreferens ger skenbart inskickad Bankgiroansökan · [leverans.md rad 107](leverans.md#L107)

## 3.01 · Katalog, pris och omfattning

**Köp** · [G2](plan-regler.md) · [B](plan-bokslut.md) · [Å](plan-arsredovisning.md)

Knyt varje säljbar version till verifierat pris och exakt leverans per bolagsform, period och funktion. Visa överlapp och eventuell extra rätt uttryckligt.

**Godkännandekrav**

Kontrollera alla sju versioner. Saknad referens spärrar kassan. Aktivt inkluderad funktion ger ingen onödig extrabetalning. Enskild firma får rätt dokumentlöfte.

- [ ] **Å1 · P0** Prisreferens saknas för alla sju versioner · [arskontroll.md rad 19](arskontroll.md#L19)
- [ ] **F85 · P1** Fel prisplan följer med vid byte av målgrupp · [bokslut.md rad 125](bokslut.md#L125)
- [ ] **KÖP-1 · P1** Extra betalning erbjuds befintlig abonnent · [ars-kop.md rad 22](ars-kop.md#L22)
- [ ] **KÖP-7 · P1** Fel dokumentlöfte för enskild firma · [ars-kop.md rad 46](ars-kop.md#L46)
- [ ] **KÖP-8 · P1** Prisvillkor och planbyte ger olika besked · [ars-kop.md rad 50](ars-kop.md#L50)

## 3.02 · År, rättigheter och omköp

**Köp** · [G2](plan-regler.md) · [B](plan-bokslut.md)

Låt kund välja eller ange giltig period före köp. Överför samma år till rättighetskontroll, import, bokslut, rapport och export. Hantera slutdatum.

**Godkännandekrav**

Gammalt och brutet år fungerar. Nästa öppna år är valbart. Länkar behåller köpt år efter ny inloggning. Testa ögonblicken före, vid och efter utgång.

- [ ] **KÖP-2 · P1** Rapportknappen kan leda tillbaka till betalning · [ars-kop.md rad 26](ars-kop.md#L26)
- [ ] **KÖP-3 · P1** Låsning om rätt år saknas · [ars-kop.md rad 30](ars-kop.md#L30)
- [ ] **KÖP-4 · P1** Utgånget köp visas som aktivt och spärrar omköp · [ars-kop.md rad 34](ars-kop.md#L34)
- [ ] **E1 · P1** Kassa och bokslut väljer olika räkenskapsår · [hel-kop.md rad 5](hel-kop.md#L5)
- [ ] **E2 · P1** Ett färdigt bokslut döljer valet av nästa år · [hel-kop.md rad 15](hel-kop.md#L15)

## 3.03 · Betalningsstart och avbrott

**Köp** · [G2](plan-regler.md) · [G4](plan-regler.md)

Skapa en spårbar lokal beställning med unik betalningsavsikt. Stäm av okänt utfall med betaltjänsten före nytt försök.

**Godkännandekrav**

Dubbelklick, lagringsfel, avbruten retur och sent betalt besked ger högst en debitering och en riktig aktivering i testmiljön.

- [ ] **KÖP-5 · P1** Kassan fortsätter efter databasfel och kan fastna vid lagringsfel · [ars-kop.md rad 38](ars-kop.md#L38)
- [ ] **KÖP-6 · P1** Avbrott och sena betalningsbesked behöver stämmas av · [ars-kop.md rad 42](ars-kop.md#L42)

## 3.04 · Abonnemang och planbyte

**Köp** · [G2](plan-regler.md) · [G4](plan-regler.md)

Matcha fakturaversion, kundkredit och slutligt utfall. Avsluta tidigare rätt först vid verifierad ersättare. Spara misslyckad uppsägning för omförsök.

**Godkännandekrav**

Betald faktura på 125 står kvar efter äldre utkast på 100. Obetalt byte lämnar gammal plan aktiv. Med kredit stämmer fakturabelopp, tillgodohavande och betalning var för sig.

- [ ] **BET-2 · P0** Äldre utkast ändrar beloppet på en betald abonnemangsfaktura · [djup-kop.md rad 11](djup-kop.md#L11)
- [ ] **BET-3 · P0** Obetalt ersättningsabonnemang kan utlösa uppsägning · [djup-kop.md rad 17](djup-kop.md#L17)
- [ ] **BET-4 · P1** Misslyckad uppsägning markeras som färdigbehandlad · [djup-kop.md rad 23](djup-kop.md#L23)
- [ ] **BET-5 · P1** Kundkredit kan förväxlas med lägre fakturabelopp · [djup-kop.md rad 29](djup-kop.md#L29)

## 3.05 · Tvist och återbetalning

**Köp** · [G2](plan-regler.md) · [G4](plan-regler.md)

Särskilj tvist, betalning, återbetalning, abonnemang och köp. Läs aktuellt utfall före ändrad rättighet och gör omtag säkra.

**Godkännandekrav**

Vunnen tvist förblir avgjord efter gammalt besked. Rättad återbetalning återställer korrekt rätt. Abonnemang utan engångsköp ger ingen felkö.

- [ ] **BET-1 · P0** Äldre besked öppnar en redan avgjord tvist och drar in köpet · [djup-kop.md rad 5](djup-kop.md#L5)
- [ ] **BET-6 · P1** Rättad återbetalning lämnar köpet indraget · [djup-kop.md rad 35](djup-kop.md#L35)
- [ ] **BET-7 · P1** Tvistens ID skickas som betalningens ID · [djup-kop.md rad 41](djup-kop.md#L41)
- [ ] **BET-8 · P1** Återbetalning av abonnemang får upprepade fel utan engångsköp · [djup-kop.md rad 45](djup-kop.md#L45)

## 4.01 · Tillgångar och lager

**Bokslut** · [B](plan-bokslut.md) · [Å](plan-arsredovisning.md)

Kontrollera förvärvsdatum, pris, moms, restvärde och lagerpostens senaste version. Pröva nedskrivning enligt valt regelverk före summering.

**Godkännandekrav**

60000,00 och 60000.00 ger 60 000, varav moms 12 000 i provet. Ingen förtida avskrivning. Inget överskott på 37 000 eller överskriven inventering.

- [ ] **F65 · P0** Avyttring bokförs före inköp och avskrivning föreslås före inköpsåret · [bokningar.md rad 148](bokningar.md#L148)
- [ ] **F67 · P0** Äldre lagerinventering kan skriva över nyare rättelse · [bokningar.md rad 160](bokningar.md#L160)
- [ ] **F217 · P0** Decimaltecknet avgör om en försäljning bokförs som förlust · [tryck.md rad 205](tryck.md#L205)
- [ ] **B4 · P0** Lager kan övervärderas med 37 000 kr · [ars-bok.md rad 27](ars-bok.md#L27)
- [ ] **F66 · P1** Svensk decimal kan visa försäljningspris noll · [bokningar.md rad 154](bokningar.md#L154)

## 4.02 · Periodisering och kredit

**Bokslut** · [B](plan-bokslut.md) · [M](plan-lon-moms.md)

Knyt varje intäkts- och kostnadsrad till belopp och tjänsteperiod. Fördela med öresrest och återför rätt del vid kredit.

**Godkännandekrav**

Omvänd radordning ger samma utfall. Summan över perioderna motsvarar underlaget. Full kredit lämnar ingen falsk kostnad eller rest på 2970.

- [ ] **F104 · P0** Leverantörsfakturan kostnadsför hela beloppet före avtalstiden · [kundarbete.md rad 71](kundarbete.md#L71)
- [ ] **F105 · P0** Periodiserad kundintäkt lämnas på 2970 · [kundarbete.md rad 77](kundarbete.md#L77)
- [ ] **F106 · P0** Full kreditering lämnar kostnad och negativ periodisering · [kundarbete.md rad 83](kundarbete.md#L83)
- [ ] **B9 · P1** Fakturaradernas ordning styr periodiseringsförslaget · [ars-bok.md rad 65](ars-bok.md#L65)

## 4.03 · Stängning, omöppning och historik

**Bokslut** · [B](plan-bokslut.md) · [G1](plan-regler.md)

Gör körningar versionsbundna. Lås först efter bokslutskontroller. Skapa spårbart omöppningsärende, markera ersatt version och undersök två tidigare misslyckanden.

**Godkännandekrav**

Dubbelt godkännande ger samma resultat. Följande IB motsvarar UB och 10 000 förblir 10 000 i deklarationen. Å2 får egen förklaring med belägg eller kvarstår öppen.

- [ ] **F73 · P0** Föregående resultat saknas efter låsning utan bokslut · [bokslut.md rad 51](bokslut.md#L51)
- [ ] **F125 · P0** Omöppning fördubblar resultatet i deklarationen · [leverans.md rad 31](leverans.md#L31)
- [ ] **F14 · P1** Bokslutsjusteringar kan inte sparas om · [fortsatt.md rad 56](fortsatt.md#L56)
- [ ] **F74 · P1** Begäran om omöppning skapar inget ärende · [bokslut.md rad 57](bokslut.md#L57)
- [ ] **F75 · P1** År låses med utkast och felbesked saknas · [bokslut.md rad 63](bokslut.md#L63)
- [ ] **F108 · P1** Dokumenterad ordning för bokslut går inte att slutföra · [kundarbete.md rad 95](kundarbete.md#L95)
- [ ] **F141 · P1** Ett andra godkännande av samma omöppning ger serverfel · [leverans.md rad 127](leverans.md#L127)
- [ ] **F160 · P1** Skapat räkenskapsår visas som fel · [leverans.md rad 229](leverans.md#L229)
- [ ] **Å2 · Utred** Två misslyckade körningar före stängt år · [arskontroll.md rad 25](arskontroll.md#L25)

## 4.04 · Periodiseringsfond och skatt i AB

**Bokslut** · [B](plan-bokslut.md) · [Å](plan-arsredovisning.md)

Beräkna i rätt ordning från samma underlag vid förslag och godkännande. Bevara fondår, ränta och justerad periodlängd. Stäm av pensionsskatt och juridisk person.

**Godkännandekrav**

Pröva första och sista fond, hel återföring och kort år. Ingen dubbel fond eller skatt. Schablonintäkten blir 1 960 vid simulerade 1,96 procent och 2 550 vid 2,55 procent för ett helt år på 100 000.

- [ ] **B1 · P0** Beloppet ändras vid godkännande · [ars-bok.md rad 9](ars-bok.md#L9)
- [ ] **B2 · P0** För stort förslag till periodiseringsfond · [ars-bok.md rad 15](ars-bok.md#L15)
- [ ] **B3 · P0** K3 för juridisk person föreslår extra skatt · [ars-bok.md rad 21](ars-bok.md#L21)
- [ ] **T6 · P0** Full återföring döljer saknad ränta · [djup-bok.md rad 37](djup-bok.md#L37)
- [ ] **T8 · P0** Redan bokförd löneskatt föreslås igen och pensionsunderlaget saknas i filen · [djup-bok.md rad 49](djup-bok.md#L49)
- [ ] **B5 · P1** Schablonintäkt för helår används · [ars-bok.md rad 33](ars-bok.md#L33)
- [ ] **T4 · P1** Samma fond kan räknas vid varje tidigare årsskifte · [djup-bok.md rad 25](djup-bok.md#L25)
- [ ] **T5 · P1** Första fondavsättningen blockerar export med missvisande besked · [djup-bok.md rad 31](djup-bok.md#L31)

## 4.05 · INK2 och SRU

**Skatt** · [B](plan-bokslut.md) · [G1](plan-regler.md)

Versionera fältkatalogen. Skilj väntande från beslutad justering. Stäm av tecken, underskottsspärr, identitet och slutlig fil innan export.

**Godkännandekrav**

125 kr blir 125 även efter omsparning. Konto 1930 verifieras mot rätt utgåva. Fel vid läsning eller sparande ändrar inga belopp och ger ingen slutfil. Filnamn särskiljer år och status.

- [ ] **F81 · P0** Samma skattejustering dubbleras i deklaration och SRU · [bokslut.md rad 99](bokslut.md#L99)
- [ ] **T1 · P0** Spärrat underskott når inte huvudblanketten · [djup-bok.md rad 7](djup-bok.md#L7)
- [ ] **T2 · P0** Väntande granskning tar bort automatisk återläggning · [djup-bok.md rad 13](djup-bok.md#L13)
- [ ] **T3 · P0** Läsfel ger exportklar deklaration utan godkänd justering · [djup-bok.md rad 19](djup-bok.md#L19)
- [ ] **F82 · P1** Misslyckad deklarationssparning ändrar ändå belopp · [bokslut.md rad 105](bokslut.md#L105)
- [ ] **T7 · P1** Saknat organisationsnummer ersätts med tolv nollor · [djup-bok.md rad 43](djup-bok.md#L43)
- [ ] **T9 · P1** Minus i underskottsfältet ökar överskottet · [djup-bok.md rad 55](djup-bok.md#L55)
- [ ] **F26 · P2** Olika SRU-koder för 1930 · [granssnitt.md rad 115](granssnitt.md#L115) + [arskontroll.md rad 77](arskontroll.md#L77)
- [ ] **T10 · P2** Utkast och slutlig fil för olika perioder får identiskt namn · [djup-bok.md rad 61](djup-bok.md#L61)

## 4.06 · Enskild firma och NE

**Bokslut** · [B](plan-bokslut.md)

Använd gemensam beräkning i guide, API och agentverktyg. Anslut rätt bokslutshandling, underskrift och skatteavstämning.

**Godkännandekrav**

Samma fall ger samma NE-rutor och tillåtna belopp i alla vägar. Kunden kan ta fram sin daterade handling och skilja den från deklarationen.

- [ ] **B7 · P0** Andra beräkningsvägen ger fel belopp och rutor · [ars-bok.md rad 47](ars-bok.md#L47)
- [ ] **B6 · P1** Guiden och tjänsten talar förbi varandra · [ars-bok.md rad 41](ars-bok.md#L41)
- [ ] **B8 · P1** Stängd period behöver följas av ett färdigt dokument · [ars-bok.md rad 57](ars-bok.md#L57)

## 4.07 · Projekt, resultat och paket

**Bokslut** · [B](plan-bokslut.md) · [Å](plan-arsredovisning.md) · [G1](plan-regler.md)

Separera laddning, kontrollfel, stängd period, färdigt dokument och komplett paket. Avsluta återkommande hämtning vid slutstatus.

**Godkännandekrav**

Läsfel ger inget godkänt resultat. Nytt försök tar bort gammalt fel. Ett misslyckat projekt med PDF och arkiverad SIE ger noll färdiga paket.

- [ ] **E3 · P1** Misslyckad kontroll visas som noll avvikelser · [hel-kop.md rad 23](hel-kop.md#L23)
- [ ] **E6 · P1** Ett stängt år utan läsbart resultat fastnar på första steget · [hel-kop.md rad 41](hel-kop.md#L41)
- [ ] **E7 · P1** En PDF och en arkiverad SIE-fil blir två färdiga exportpaket · [hel-kop.md rad 49](hel-kop.md#L49)
- [ ] **E4 · P2** Knappen Försök igen lämnar kvar ett inaktuellt fel · [hel-kop.md rad 29](hel-kop.md#L29)
- [ ] **E5 · P2** Slutfört bokslut fortsätter att hämta samma resultat · [hel-kop.md rad 35](hel-kop.md#L35)

## 5.01 · Regelval och modell

**Årsredovisning** · [Å](plan-arsredovisning.md) · [B](plan-bokslut.md)

Välj tillåten regelversion per period. Validera presentationsval, jämförelseår, händelser och noter före lagring. Ge en väg till komplettering.

**Godkännandekrav**

Fel företagsform eller otillräckligt stöd stoppar slutversion med orsak. Obesvarad uppgift förblir öppen. Prova brand, personal, omsättningsändring och årsskifte.

- [ ] **F16 · P1** Felkod vid saknat bokslutsunderlag och fel bolagsform · [fortsatt.md rad 72](fortsatt.md#L72)
- [ ] **F77 · P1** Godkänd presentationsändring gör rapport och PDF oläsbara · [bokslut.md rad 77](bokslut.md#L77)
- [ ] **F78 · P1** Fel år kan markeras som verifierat · [bokslut.md rad 83](bokslut.md#L83)
- [ ] **F79 · P1** Årsbyte och komplettering leder inte vidare · [bokslut.md rad 87](bokslut.md#L87)
- [ ] **F80 · P1** Kända hinder ger serverfel · [bokslut.md rad 91](bokslut.md#L91)
- [ ] **Å3 · P1** Ramverksval och begränsat stöd för K3 · [arskontroll.md rad 35](arskontroll.md#L35)
- [ ] **Å4 · P1** Jämförelser, noter och omsättningskommentar · [arskontroll.md rad 45](arskontroll.md#L45)
- [ ] **Å5 · P1** Brand, personal och obesvarade noter blir fel · [arskontroll.md rad 57](arskontroll.md#L57)

## 5.02 · Jämförelser och anläggningsnot

**Årsredovisning** · [Å](plan-arsredovisning.md) · [B](plan-bokslut.md)

Frys rörelser till periodens slut. Beräkna not och båda jämförelsekolumnerna en gång och validera PDF och digitala fakta efter export.

**Godkännandekrav**

Nästföljande års inköp påverkar ingenting. Not 48 041 mot noll och differens 9 900 stoppar båda formaten. Korrigerade värden passerar.

- [ ] **X3 · P0** Anläggningsnoten visar 48 041 kr trots noll i balansräkningen · [djup-digital.md rad 21](djup-digital.md#L21)
- [ ] **X4 · P0** Obalanserad jämförelse passerar trots 9 900 kr i differens · [djup-digital.md rad 29](djup-digital.md#L29)
- [ ] **X1 · P1** Samma fjolår får olika omsättning och resultat i PDF och iXBRL · [djup-digital.md rad 5](djup-digital.md#L5)
- [ ] **X2 · P1** Efterföljande års köp och försäljning styr tidigare års avskrivningsnot · [djup-digital.md rad 13](djup-digital.md#L13)

## 5.03 · Kassaflöde

**Årsredovisning** · [Å](plan-arsredovisning.md) · [B](plan-bokslut.md)

Utgå från verkliga betalningar. Dela investering, finansiering och drift. Behandla väsentliga bruttoflöden, ränta, skatt och kvittning var för sig.

**Godkännandekrav**

Ingående likvida medel plus verklig förändring stämmer mot utgående. Två motriktade betalningar syns, kvittning ger inget påhittat kassaflöde.

- [ ] **C1 · P1** Försäljningsbetalningen delas fel mellan rörelse och investering · [djup-kassa.md rad 7](djup-kassa.md#L7)
- [ ] **C2 · P1** Två väsentliga betalningar försvinner när nettot blir noll · [djup-kassa.md rad 13](djup-kassa.md#L13)
- [ ] **C3 · P1** Kvittning av lån visas som kontant emission och återbetalning · [djup-kassa.md rad 19](djup-kassa.md#L19)
- [ ] **C4 · P1** Inbetald och utbetald ränta framgår inte separat · [djup-kassa.md rad 25](djup-kassa.md#L25)
- [ ] **C5 · P1** Uppskjuten skatt blir betald inkomstskatt · [djup-kassa.md rad 31](djup-kassa.md#L31)

## 5.04 · Stämma, intyg och mottagande

**Årsredovisning** · [Å](plan-arsredovisning.md) · [G1](plan-regler.md)

Knyt datum, behörig undertecknare, beslut och resultatdisposition till exakt dokumentversion. Tolka myndighetsstatus per besked.

**Godkännandekrav**

Avslag flyttar inte 7 940 kr. Fel datum och saknat beslut stoppar intyg. Avslutat utan registrering ger ingen registreringstid. Godkänd testsändning krävs per stödd kanal.

- [ ] **D1 · P0** Avslagen utdelning intygas som godkänd · [ars-digital.md rad 7](ars-digital.md#L7)
- [ ] **D2 · P0** Ej registrerad blir registrerad · [ars-digital.md rad 20](ars-digital.md#L20)
- [ ] **F83 · P1** Avvisat utdelningsbeslut flyttar 7 940 kr · [bokslut.md rad 109](bokslut.md#L109)
- [ ] **F140 · P1** Framtida underskrift godkänns och en felaktig dag går inte att rätta · [leverans.md rad 121](leverans.md#L121)
- [ ] **Å6 · P1** Stämma den 1 juli passerar sexmånaderskontrollen · [arskontroll.md rad 71](arskontroll.md#L71)
- [ ] **D3 · P1** Digitalt intyg kan skapas utan fastställelse · [ars-digital.md rad 33](ars-digital.md#L33)
- [ ] **D4 · P1** Datum för handling och intyg kan bli missvisande · [ars-digital.md rad 41](ars-digital.md#L41)

## 6.01 · Bolagsuppgifter och register

**Plattform** · [G3](plan-regler.md) · [G7](plan-regler.md) · [M](plan-lon-moms.md)

Nollställ inkommande registerdata vid byte. Validera momsnummer och nyckeltal. Markera tillämpat först efter omläsning. Sök på bokstavligt prefix över alla sidor.

**Godkännandekrav**

Första bolagets uppgifter följer aldrig med till nästa. Avbruten läsning syns och inga fält får falsk sparstatus. Hela bolagslistan går att filtrera.

- [ ] **F86 · P1** Guiden sparar fel momsnummer och skatteformuläret kan inte rätta det · [bokslut.md rad 131](bokslut.md#L131)
- [ ] **F87 · P1** Nyckeltal går inte att spara · [bokslut.md rad 137](bokslut.md#L137)
- [ ] **F123 · P1** Bolagsuppgifter visas som om de sparats trots 500 · [kundarbete.md rad 183](kundarbete.md#L183)
- [ ] **F156 · P1** Uppgifter från första företaget följer med vid byte av organisationsnummer · [leverans.md rad 207](leverans.md#L207)
- [ ] **F157 · P1** Misslyckad registerimport markeras med tillämpade fält · [leverans.md rad 213](leverans.md#L213)
- [ ] **F159 · P1** Administratören kan inte nå alla bolag och kontrollfiltret missar träffar · [leverans.md rad 223](leverans.md#L223)
- [ ] **F124 · P2** Prefix med understreck omfattar även andra nycklar · [kundarbete.md rad 189](kundarbete.md#L189)
- [ ] **F158 · P2** Avbruten läsning visas som att registerkopian saknas · [leverans.md rad 219](leverans.md#L219)

## 6.02 · Byrå, team och inbjudan

**Plattform** · [G3](plan-regler.md) · [G5](plan-regler.md)

Samordna arbetsyta, roll, uppdrag och kundval. Separera skickat från leveransfel och nekad från avslutad. Möjliggör ny förfrågan.

**Godkännandekrav**

Rätt bolag och roll visas efter varje byte. Avslutat uppdrag saknar aktiv öppning. Ny inbjudan går att fylla i, läsa och följa på mobil.

- [ ] **F118 · P1** Team visar tre olika sammanhang och byråmenyn tappar sitt läge · [kundarbete.md rad 157](kundarbete.md#L157)
- [ ] **F119 · P1** Avslutat byråuppdrag står kvar med aktiv Öppna-knapp · [kundarbete.md rad 163](kundarbete.md#L163)
- [ ] **F120 · P1** Inbjudan går knappt att fylla i på mobil · [kundarbete.md rad 167](kundarbete.md#L167)
- [ ] **F145 · P1** Inbjudan visas som skickad trots avvisad leverans · [leverans.md rad 149](leverans.md#L149)
- [ ] **F146 · P1** Avslutad eller nekad byråkoppling kan inte begäras på nytt · [leverans.md rad 155](leverans.md#L155)
- [ ] **F121 · P2** Rollval och borttagningsknappar saknar tillgängliga namn · [kundarbete.md rad 171](kundarbete.md#L171)
- [ ] **F147 · P2** Kundvalet saknar namn och ett nej beskrivs som återkallad åtkomst · [leverans.md rad 161](leverans.md#L161)

## 6.03 · Förslag, profil och anteckningar

**Assistent** · [G3](plan-regler.md) · [G5](plan-regler.md) · [G6](plan-regler.md)

Separera användarbeslut, reservsvar och tekniska fel. Bevara utkast och val. Gör omförsök unika och följ verklig funktionsstatus.

**Godkännandekrav**

54 av 54 förslag nås. Avbrott ger varken borttappad eller dubbel anteckning. Reservsvar märks rätt. Nytt minne följer aktuellt filter.

- [ ] **F90 · P1** Väntande förslag går inte att redigera · [bokslut.md rad 153](bokslut.md#L153)
- [ ] **F91 · P1** Tekniskt fel registreras som användarens avvisning · [bokslut.md rad 157](bokslut.md#L157)
- [ ] **F92 · P1** Fyra av 54 förslag går inte att nå · [bokslut.md rad 161](bokslut.md#L161)
- [ ] **F181 · P1** En osparad anteckning försvinner vid bekräftelse · [knappar.md rad 148](knappar.md#L148)
- [ ] **F182 · P1** Omförsök efter nätavbrott dubblerar anteckningen · [knappar.md rad 152](knappar.md#L152)
- [ ] **F183 · P1** Sparade profilval saknas när guiden öppnas igen · [knappar.md rad 156](knappar.md#L156)
- [ ] **F184 · P1** Reservprofil registreras som ett svar från en AI-modell · [knappar.md rad 160](knappar.md#L160)
- [ ] **F186 · P1** Fästning och arkivering ser sparade ut efter avbrott · [knappar.md rad 168](knappar.md#L168)
- [ ] **F122 · P2** Dolda minnen ligger kvar och tomma minnen godtas · [kundarbete.md rad 179](kundarbete.md#L179)
- [ ] **F185 · P2** En avstängd intervju erbjuds ändå · [knappar.md rad 164](knappar.md#L164)
- [ ] **F187 · P2** Namn och väg tillbaka saknas i assistentens gränssnitt · [knappar.md rad 172](knappar.md#L172)
- [ ] **F208 · P2** Ny faktauppgift visas trots att Preferenser är valt · [tryck.md rad 155](tryck.md#L155)
- [ ] **F211 · P2** Anteckningens två ikonknappar saknar namn · [tryck.md rad 169](tryck.md#L169)

## 6.04 · Länkar, mobil och tangentbord

**Webb** · [G5](plan-regler.md)

Rätta varje dokumenterad destination, dialog, beskrivning och fokusordning i delad komponent och lokal vy. Ge synlig åtgärd även på smal skärm.

**Godkännandekrav**

Omprova varje angivet reglage. Alla 100 öppningsknappar nås. Testa tabbordning, Escape, bakåt, valt läge, felnamn och faktisk effekt på mobil och dator.

- [ ] **F23 · P1** Rapporter och mobilmeny är svåra att använda med tangentbord · [granssnitt.md rad 76](granssnitt.md#L76)
- [ ] **F24 · P1** Saknade texter och åtgärder utanför skärmen · [granssnitt.md rad 83](granssnitt.md#L83)
- [ ] **F116 · P1** Samtliga 100 Öppna-knappar klipps på mobil · [kundarbete.md rad 147](kundarbete.md#L147)
- [ ] **F206 · P1** Bokför hamnar utanför skärmen vid markering av flera bankrader · [tryck.md rad 139](tryck.md#L139)
- [ ] **F07 · P2** Rendering, mobil och tillgänglighet · [fynd.md rad 66](fynd.md#L66)
- [ ] **F25 · P2** Genvägar och formulär behöver tydligare beteende · [granssnitt.md rad 105](granssnitt.md#L105)
- [ ] **F89 · P2** Tre knappar leder till översikten · [bokslut.md rad 147](bokslut.md#L147)
- [ ] **F97 · P2** Förhandsgranskning och filval saknar fungerande tangentbordsstöd · [bokslut.md rad 185](bokslut.md#L185)
- [ ] **F161 · P2** Alla bolag försvinner utanför mobilens högra kant · [leverans.md rad 235](leverans.md#L235)
- [ ] **F162 · P2** Avbryt och Escape ger olika resultat i supporten · [leverans.md rad 241](leverans.md#L241)
- [ ] **F171 · P2** Synkronisering hamnar utanför mobilskärmen · [knappar.md rad 92](knappar.md#L92)
- [ ] **F176 · P2** Kontoförslagen ryms inte på mobil · [knappar.md rad 116](knappar.md#L116)
- [ ] **F191 · P2** Rapportval och datumfält saknar tillräcklig märkning · [knappar.md rad 204](knappar.md#L204)
- [ ] **F192 · P2** Mobilmenyn ligger kvar vid byte och går inte att stänga från bakgrunden · [knappar.md rad 230](knappar.md#L230)
- [ ] **F209 · P2** Fakturaradens inmatningar och felmeddelande saknar begripliga namn · [tryck.md rad 159](tryck.md#L159)
- [ ] **F210 · P2** Bekräftelsen vid avaktivering av artikel saknar artikelns namn · [tryck.md rad 165](tryck.md#L165)
- [ ] **F212 · P2** Valda alternativ och utfällda bokföringsmallar saknar maskinläsbart läge · [tryck.md rad 173](tryck.md#L173)
- [ ] **F213 · P2** Superadmin aktiv ser ut som en åtgärd · [tryck.md rad 179](tryck.md#L179)
- [ ] **F215 · P2** Företagskortets datum och flera listval saknar namn · [tryck.md rad 193](tryck.md#L193)
- [ ] **F216 · P2** Periodvalen i två skatterapporter saknar koppling till rubrikerna · [tryck.md rad 199](tryck.md#L199)
- [ ] **F219 · P2** Första fliken för leverantörsfakturor klipps på mobil · [tryck.md rad 228](tryck.md#L228)

## 6.05 · Belastning och datamängd

**Drift** · [G7](plan-regler.md)

Mät med samma dataset. Begränsa frågor, undvik dubbelt saldo och strömma stora uttag. Utred temporära skrivningar separat.

**Godkännandekrav**

Jämför p50, p95, fel, saknade poster och databasarbete med baslinjen på samma maskin. R5 kräver underbyggd slutsats före eventuell optimering.

- [ ] **F09 · P1** Lång väntetid vid samtidig last · [fynd.md rad 80](fynd.md#L80)
- [ ] **F17 · P1** Svarstider vid inloggad last och export · [fortsatt.md rad 78](fortsatt.md#L78)
- [ ] **F70 · P1** Blandat byråarbete ger långa väntetider · [bokningar.md rad 184](bokningar.md#L184)
- [ ] **F214 · P2** Översikten beräknar samma ingående balans två gånger · [tryck.md rad 185](tryck.md#L185)
- [ ] **R5 · Utred** Temporära skrivningar och frågetider behöver följas upp · [produktion.md rad 33](produktion.md#L33)

## 6.06 · Tidzoner och dokumentprov

**Test** · [G7](plan-regler.md) · [Å](plan-arsredovisning.md)

Frys provklocka och skilj svensk kalenderdag från tidsstämpel. Kontrollera PDF-innehåll, sidföljd och läsbarhet även när text bryts.

**Godkännandekrav**

Båda tidszonerna ger avsedd dag. En verklig belopps- eller layoutavvikelse ska fortfarande fälla provet. Behåll granskad referensfil.

- [ ] **F08 · P2** Testresultat som beror på miljön · [fynd.md rad 74](fynd.md#L74)
- [ ] **R6 · P2** Sidbrytningar får PDF-testet att misslyckas · [produktion.md rad 37](produktion.md#L37)
