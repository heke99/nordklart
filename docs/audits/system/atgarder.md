# Rättningsordning för Nordklart

**Skydda nästa utbetalning först.** Stäm av konton, ersättningar, förmåner och skattebelopp mot godkänt underlag innan berörda filer används. I testmiljön gav även en grön bekräftelse fel mottagare. Stäm av både belopp och mottagare i själva filen. Undvik att redigera en förmån med osparad lön på personalkortet.

Nedan fördelas samtliga 47 P0 på tio arbeten. Numren hänvisar till bevis och omprov i fyndregistret. Flera tester kan ha hittat följder av samma grundfel. Ordningen bygger på risken att pengar, krav eller deklarationsunderlag blir fel och på vilka rättningar som krävs för att nästa led ska kunna provas. Börja med skrivskyddad jämförelse av versionshistorik och verkligt schema parallellt med de första omproven.

## Innan en betalning eller ett krav lämnar systemet

| Arbete | Fynd | Första rättning | Godkänn när |
|---|---|---|---|
| 1. Personalkort och betalfil | F193, F194, F195 | Skilj rensade uppgifter från oförändrade. Validera mottagare innan filen byggs. Separera formulären för lön och förmåner. | Tömning stoppar betalfilen, rättning ger bara den nya mottagaren och Enter kan aldrig radera en annan rad eller spara en lön av misstag. |
| 2. Löneberäkning och skatt | F27, F28, F29, F30, F84, F100 | Bevara tidigare tid vid avslag. Räkna om från aktuella underlag och begär ny attest vid ändring. Låt samma fastställda belopp styra alla utdata. | En sjukdag ger ett avdrag. Raderade timmar eller förmåner påverkar inte nästa beräkning. Underlag, lönebesked, journal, bägge betalfilerna och AGI går att stämma av per person och period även efter import. |
| 3. Bank, betalning och reskontra | F10, F46, F47, F49, F99, F128 | Knyt varje bankrad, betalning, överlåtelse och rättelse till rätt fordran eller skuld. Förhindra dubbel användning och förlust av underlag. | 50 kr på en kundfaktura om 125 kr lämnar 75 kr. Omförsök, dubbeltryck och samtidiga anrop bokför beloppet en gång. Rättelse återställer exakt avsedda poster i båda reskontrorna. |
| 4. Finansiering och påminnelser | F129, F130, F131 | Kontrollera restbelopp och aktuellt erbjudande före varje beslut, utskick och omtag. | Betald faktura kan inte finansieras i efterhand. Påminnelse och avgift skapas högst en gång per steg. Betald del begärs aldrig på nytt. |

## Innan bokföring, rapporter eller deklaration godkänns

| Arbete | Fynd | Första rättning | Godkänn när |
|---|---|---|---|
| 5. Import och utlägg | F54, F107, F163, F164, F165, F166 | Använd samma tecken, decimaler och momsfördelning i tolkning, formulär och bokföring. Bekräfta import först efter sparande. | −14 380,55 kr har rätt tecken och storlek efter import. Privat utlägg lämnar rätt skuld. Samma kvitto ger samma moms oavsett radindelning. En återställd import visas som misslyckad. |
| 6. Avyttring, datum, lager och periodisering | F65, F67, F71, F104, F105, F106, F217 | Validera pris och moms före avyttring. Kontrollera datum, giltig version och period innan någon del av en bokning eller rättelse sparas. | Svenskt decimaltecken och punkt ger samma bokförda 60 000 kr, utgående moms och jämkning. Avyttring kan inte föregå inköp. Ingen bokning hamnar utanför året. Ett äldre försök skriver inte över ny inventering. Fördelningen över avtalsperioden stämmer även efter full kredit. |
| 7. Bokslut, skatt och frister | F72, F73, F81, F103, F125, F126, F127, F132 | Stäm av varje års utgående saldo mot nästa års ingående saldo. Gör omkörningar av deklarationer, rättelser och fristjobb säkra att upprepa. | Omsparning och omöppning ger samma belopp. Ingående balans blir aldrig ny moms. SIE, bokföring, deklaration och SRU stämmer efter rättelse. Frister överlever avbrott och kan återskapas utan dubbletter. |
| 8. Rapporter och arkiv | F68, F188, F189 | Dela datumurval mellan vy och filer. Ignorera föråldrade svar. Läs tillbaka varje del av arkivet innan det förklaras komplett. | Aprilprovet ger 300 kr i alla format även när svaren kommer i omvänd ordning. Varje register i arkivet är öppningsbart och avstämt innan någon radering övervägs. |

## Parallellt för att kunna prova ett helt nytt företag

| Arbete | Fynd | Första rättning | Godkänn när |
|---|---|---|---|
| 9. Registrering | F11 | Följ bekräftelselänk, lösenordsval och första arbetsyta med samma godkända testdomän och inloggningstjänst som ska användas vid leverans. | En helt ny användare kan slutföra registrering, logga in igen och nå exakt ett nyskapat bolag. Avbrott kan återupptas utan en omdirigeringsloop. |
| 10. Kund, faktura och integration | F01, F02, F41, F42 | Jämför först schema och appkontrakt. Inför eventuella databasändringar framåt och rätta webb och v1 tillsammans. | Samma testfall skapar, läser om och redigerar en kund och ett utkast via båda ingångarna. Kör därefter kedjan från nyregistrering till bokförd delbetalning och avstämd rapport utan förinlagda utkast. |

## Så följs en rättning upp

1. Bind varje avvikelse till ett versionerat prov som först visar felet. Notera bolagstyp, roll, period, skärmbredd, förväntat belopp och oberoende facit.
2. Prova lyckat svar, avslag, avbrutet svar, omförsök och två samtidiga försök där det är relevant. Läs om från en ny vy och jämför med sparade rader, händelser och filer.
3. Kontrollera redan sparade uppgifter separat med skrivskyddade summeringar. Ett nytt godkänt prov säger inget om gamla belopp. Bedöm behovet av rättelser tillsammans med ekonomiansvarig. Bevara bokföringsspåret vid varje rättelse.
4. Kör berörda P1 och hela kedjan i [flödesmatrisen](matris.md). Testa därefter tjänsternas testmottagare och [prestanda](prestanda.md). Koppla omprovet till den version som ska levereras och dokumentera kvarstående risker.

Detta är en rättningsordning. Inga av dessa produktändringar har genomförts inom granskningen.
