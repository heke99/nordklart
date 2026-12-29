"""Generate a standalone register and a filterable Excel workbook. Python 3.10+, openpyxl."""
from pathlib import Path
from collections import Counter, defaultdict
from urllib.parse import unquote
import json, csv, re, sys
from openpyxl import Workbook, load_workbook
from openpyxl.worksheet.hyperlink import Hyperlink
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

here=Path(__file__).resolve().parent
docs=here.parents[1]/'docs/audits/system'
out=Path(sys.argv[1])
out.mkdir(exist_ok=True,parents=True)
def read(file):
    return (docs/file).read_text(encoding='utf8')
def tsv(name):
    return list(csv.reader(read('underlag/'+name+'.tsv').splitlines(),delimiter='\t',quoting=csv.QUOTE_NONE))
def plain(s):
    s=re.sub(r'\[([^\]]+)\]\(([^ )]+)\)',lambda m:m[1]+' ('+unquote(m[2].replace('../../../',''))+')',s)
    s=s.replace('**','').replace('`','').replace('\\|','|')
    return re.sub(r'\n{3,}','\n\n',s).strip()
def code(n):
    return f'F{n:02}'
def nums(group):
    for item in group.split():
        a,*b=map(int,item.split('-'))
        yield from range(a,(b or [a])[0]+1)
areas={}
for name,group in {
 'Kunder och fakturor':'1-3 10 20 48-53 57 62-64 99 112-115 128-131 133-135 138-139 199-200 202-204 209 218-219',
 'Bokföring och underlag':'4 19 35-38 46-47 58-61 96-98 141 148-152 163-166 172-176 198 201 206-207',
 'Databas och drift':'5-6 8-9 17 70 214',
 'Gränssnitt':'7 23-25 89 162 187 192 210-213 215',
 'Registrering och team':'11 85-88 116-121 145-147 156 159 161 177-180',
 'Rapporter och arkiv':'12 18 68-69 124 188-191 205',
 'Lön och personal':'13 27-33 84 100-102 153-155 193-197',
 'Bokslut och perioder':'14-15 65-67 71 73-75 104-106 108 160 217',
 'Årsredovisning':'16 77-80 83 140',
 'Bank och valutor':'21-22 34 109-111 136-137 143 171',
 'Skatt och deklaration':'26 39-40 81-82 103 125-127 132 142 144 167-170 216',
 'API och tillägg':'41-45 90-92 122-123 181-186 208',
 'Import och SIE':'54-56 72 76 93-95 107 157-158',
}.items():
    for n in nums(group):
        assert code(n) not in areas
        areas[code(n)]=name
assert len(areas)==219
jobs={}
for line in read('atgarder.md').splitlines():
    if re.match(r'^\| \d+\.',line):
        name,ids,fix,check=[plain(x) for x in line.strip('|').split('|')]
        for c in re.findall(r'F\d+',ids):jobs[c]=(name,fix,check)
assert len(jobs)==47
related=defaultdict(set)
def connect(*groups):
    for group in groups:
        keys=group.split()
        for key in keys: related[key].update(k for k in keys if k!=key)
connect('F01 F42 F57 F05','F02 F42 F64 F199','F05 F98 F103 F132 F169 F199','F03 F12 F110',
 'F09 F17 F70 F214','F11 F85 F117','F14 F73 F74 F75 F108 F125','F15 F72 F76 F94 F107',
 'F16 F77 F78 F79 F80 Å4','F18 F188 F189 F190','F27 F28 F29 F30 F31','F35 F151',
 'F46 F47 F99 F128','F65 F217 C1','F67 B4','F68 F69 F153','F81 F82 F125 B1',
 'F83 F140 D1 D3 D4 Å6','F104 F105 F106 B9','F193 F194 F195','F85 Å1 KÖP-1 KÖP-8',
 'Å2 F73 F108','Å3 Å5 B3 C5','Å4 Å5 D4','B1 B2 B5','B6 B7 B8 KÖP-7','D1 D2 D3','C1 C2 C3 C4 C5')
rows=[]
phase1='Tidigare granskning'
phase2='Produktionskontroll'
phase3='Bokslut och köp'
phase4='Fördjupning'
phase5='Systemomprov'
hel=['hel-kop','hel-belopp','hel-lon','hel-webb']
def put(key,prio,title,area,phase,proof,body,file,line):
    assert prio in ('P0','P1','P2','Utred') and title and body.strip(),key
    group,fix,check=jobs.get(key,('','',''))
    rows.append(dict(id=key,prio=prio,title=plain(title).rstrip('.'),area=area,phase=phase,proof=proof,
        text=plain(body),file=file+':'+str(line),group=group,fix=fix,check=check))
old=['fynd','fortsatt','granssnitt','integration','bokningar','bokslut','kundarbete','leverans','knappar','tryck']
for file in old+['ars-kop','ars-bok','ars-digital','arskontroll','djup-kassa','djup-kop','djup-bok','djup-digital']+hel:
    lines=read(file+'.md').splitlines()
    for i,line in enumerate(lines):
        match=re.match(r'^(?:#{2,3} |\*\*)((?:KÖP-|BET-|[FBDÅCTXEMLV])\d+) · (.+)',line)
        if not match: continue
        key,s=match.groups()
        if line.startswith('**'):
            s,body=s.split('**',1)
        else:
            end=next((j for j in range(i+1,len(lines)) if re.match('^#{1,3} ',lines[j])),len(lines))
            body='\n'.join(lines[i+1:end])
        if key=='Å7':
            row=next(x for x in rows if x['id']=='F26')
            row.update(text='Uppföljning Å7 · '+plain(body.strip().split('\n')[0])+'\n\nTidigare prov\n'+row['text'],proof='BAS och filprov',prio='P2',file=row['file']+' + arskontroll.md:'+str(i+1))
            continue
        if key.startswith('Å'):
            n=int(key[1:])
            rank=['','P0','Utred','P1','P1','P1','P1'][n]
            title=['','Prisreferens saknas för alla sju versioner','Två misslyckade körningar före stängt år','Ramverksval och begränsat stöd för K3','Jämförelser, noter och omsättningskommentar','Brand, personal och obesvarade noter blir fel','Stämma den 1 juli passerar sexmånaderskontrollen'][n]
            proof=['','Drift och prov','Driftdata','Kod och regler','Blandat underlag','Dokumentprov','Dokumentprov'][n]
            area='Köp och abonnemang' if n==1 else 'Bokslut och perioder' if n==2 else 'Årsredovisning'
        elif key.startswith('F'):
            n=int(key[1:])
            if 10<=n<=17:
                rank='P0' if n<=11 else 'P1'
                title=s
            else:
                label,title,*_=s.split(' · ')
                rank='Utred' if label.startswith('Utred') else label[:2]
            area=areas[key]
            proof='Tidigare underlag'
            if key=='F05':body='Uppföljning i drift. Alla 36 kontrollerade fält saknas även i produktion. Se fältlistan och produktion.md.\n\n'+body
        else:
            label,title=s.split(' · ',1)
            rank={'Stoppa':'P0','Kritisk':'P0','Kritisk vid inlämning':'P0','Hög':'P1','Stoppa som deklarationsråd':'P0'}.get(label,'P1' if label.startswith('Rätta') else label)
            area={'ars-kop':'Köp och abonnemang','ars-bok':'Bokslut och perioder','ars-digital':'Årsredovisning','djup-bok':'Skatt och deklaration','djup-kop':'Köp och abonnemang','djup-digital':'Årsredovisning','djup-kassa':'Kassaflöde',
                  'hel-kop':'Köp och abonnemang','hel-belopp':'Kunder och fakturor',
                  'hel-lon':'Lön och personal','hel-webb':'Gränssnitt'}[file]
            if key in ['V1','V2']:area='Kunder och fakturor'
            if key in ['V3','V4','V5','V8']:area='Bokföring och underlag'
            if key in ['V6','V7']:area='Rapporter och arkiv'
            if key in ['M9','M10','M11']:area='Leverantörsfakturor'
            proof='Kodanalys' if key in ['KÖP-6','KÖP-8','B6','B8'] else 'Lokalt prov och kod'
        phase=phase5 if file in hel else phase1 if file in old else phase4 if file.startswith('djup') else phase3
        put(key,rank,title,area,phase,proof,body,file+'.md',i+1)
prod=read('produktion.md').splitlines()
for k,line,prio,title in [
 ('R1',10,'P1','Bankimport och verifikationsluckor kan sakna slutstatus'),
 ('R2',11,'P1','Genererad AGI kan lämna fristen oförändrad'),
 ('R3',29,'P1','Migration saknas i liggaren och 19 aktiva texter avviker'),
 ('R4',31,'P2','Två databasregler väntar på formell validering'),
 ('R5',33,'Utred','Temporära skrivningar och frågetider behöver följas upp'),
 ('R6',37,'P2','Sidbrytningar får PDF-testet att misslyckas')]:
    put(k,prio,title,'Databas och drift',phase2,'Lokalt prov' if k=='R6' else 'Driftdata och kod',re.sub(r'^\d+\. ','',prod[line-1]),'produktion.md',line)
connect('R1 F05 F98','R2 F05 F103 F132','R5 F09 F17','R6 F08')
fields=tsv('tryck-schema')
writes=tsv('skrivningar')
assert len(fields)==37 and len(writes)==30
assert {(r['relation'],c) for r in json.loads(read('underlag/drift.json'))['fields'] for c in r['missing'].split(', ')}=={tuple(r[1:3]) for r in fields[1:]}
fields[0][3]='Produktion'
fields[0].append('Direkta skrivställen')
for f in fields[1:]:
    assert f[3]=='Saknas'
    f.append(sum(x[:2]==f[1:3] for x in writes[1:]))
assert sum(f[-1] for f in fields[1:])==29
byid={r['id']:r for r in rows}
assert len(rows)==len(byid) and set(areas)<=byid.keys()
assert {r['id'] for r in rows if r['prio']=='P0' and r['phase']==phase1}==set(jobs)
for row in rows:
    for ref in re.findall(r'\b(?:F\d{2,3}|KÖP-\d+|[TXCBÅD]\d+)\b',row['text']):
        if ref in byid and ref[0]=='F' and ref!=row['id']:connect(row['id']+' '+ref)
connect('X1 X4 F78 Å4','X2 X3 Å4 F217','X3 Å5','T2 T3 F81 F82','T4 T5 T6 B5','T1 T9','T7 F05','T8 B2 F100','T10 F153',
 'BET-1 BET-6 BET-7 BET-8 KÖP-6','BET-2 BET-5','BET-3 BET-4 KÖP-8','BET-6 KÖP-4')
connect('V1 V2 F173','V2 M12','V3 V4 V5 V8 F04','V6 V7 E3')
connect('E1 E2 E6 KÖP-1 Å2','E3 E4 E5 E7','M1 M2 M8 M13 F51','M3 M5 M6 M14',
 'M4 M9 M10 M11 M7','M12 F110','L1 L8 F32 F84','L2 L3 F31 F100','L4 L5 L9','L6 L7 F153')
for r in rows:
    assert related[r['id']]<=byid.keys()
    r['related']=' '.join(sorted(related[r['id']]))
rows.sort(key=lambda r:r['prio'])
counts=Counter(r['prio'] for r in rows)
print(len(rows),counts,Counter(r['phase'] for r in rows))
for group, totals in zip((phase1,phase2,phase3,phase4),[(47,129,43,0),(0,3,2,1),(8,18,0,1),(10,16,1,0)]):
    c=Counter(r['prio'] for r in rows if r['phase']==group)
    assert tuple(c[k] for k in ('P0','P1','P2','Utred'))==totals
assert not set(related).difference(byid)

# Release criteria added to records outside the original ten work groups.
new_checks={
 'L1':('Lön och AGI','Bestäm redovisningsperiod från faktisk utbetalning och stäm av skatteår.','Lön för december som betalas i januari 2026 redovisas i 202601.'),
 'L2':('Lön och bank','Pröva skatteavdrag mot kontant ersättning och stoppa oförklarade negativa nettolöner.','Kontrollera varje person. Konto 1930 ska motsvara betalfilens summa.'),
 'L3':('Lön och bank','Enas om tecken per radtyp före beräkning och bokning.','Blandade tecken avvisas eller bokas korrekt. Inga 600 kr i differens.'),
 'L5':('Semesterlön','Låt obetald, ej semesterlönegrundande ledighet minska underlaget.','Avsättning 2 400 kr vid 20 000 kr semestergrundande lön i provet.'),
 'L8':('Lön och AGI','Stoppa generering om hämtning av rapporteringspliktig frånvaro misslyckas.','Inget nytt dokument vid läsfel. VAB-dagen finns med efter omprov.'),
 'M1':('Kundkredit','Behåll rabattradens tecken vid vändning av originalet.','Kredit och bokföring 1 237 kr. Noll per konto efter helkredit.'),
 'M2':('Faktura och PDF','Gruppera signerade rader per momssats i PDF och huvudbok på samma sätt.','225 kr för gruppen med 25 procent i både PDF och underlag.'),
 'M3':('Kundkredit','Vänd originalets båda fordringar vid obetald helkredit.','Noll på både 1510 och 1513 för ROT och RUT.'),
 'M4':('Kundkredit','Behåll typ av försäljning när export krediteras.','Inget saldo per försäljningskonto eller momsruta efter helkredit.'),
 'M9':('Leverantörskredit','Vänd ursprunglig fördelning av kostnad och ingående moms.','Noll per konto vid full kredit även när avdragsrätten senare ändrats.'),
 'M10':('Leverantörsfaktura','Behåll ett uttryckligen nollställt momsbelopp.','250 kr på 2641 och 2 250 kr på 2440 i båda radordningarna.'),
 'M11':('Leverantörsfaktura','Avbryt vid läsfel för avdragsrätt.','Enbart en bokning med 125 kr på 2641 efter nytt försök.'),
 'M13':('Kundkredit','Kräv bokföringskvitto innan kredit markeras färdig. Gör avbrott återupptagbara.','Ny läsning ger en kredit, en vändning och en slutlig statusändring.'),
 'Å1':('Köpvillkor och pris','Kontrollera produkt, prisreferens och moms före aktivering.','Alla sju varianter ger rätt pris, rätt period och exakt ett kvitto i testläget.'),
 'B1':('Skatt vid bokslut','Använd samma justeringar för förslag och godkännande.','17 510 kr i båda stegen och på verifikationen.'),
 'B2':('Skatt vid bokslut','Beräkna fondtaket efter avdragsgill löneskatt.','Högst 18 935 kr i fond i pensionsexemplet.'),
 'B3':('Skatt vid bokslut','Hantera juridisk person och koncern separat.','Ingen extra skatteskuld från obeskattad reserv i juridisk person.'),
 'B4':('Lagervärde','Pröva lägsta värdet före slutligt val.','60 000 kr i lager för provgruppen även när 97 procent väljs.'),
 'B7':('Enskild firma','Beräkna i rätt deklarationsordning och tillämpa varje beloppsgräns.','Räntefördelningen ryms inom det justerade resultatet och alla NE-rutor stämmer mot facit.'),
 'D1':('Stämmobeslut','Dela beslutsdata mellan PDF och iXBRL.','Bifall, ändring och avslag återges likadant som i protokollet i båda filerna.'),
 'D2':('Myndighetskvittens','Knyt status till myndighetens verkliga besked.','Avslut utan registrering ger ingen registreringstid eller positiv loggrad.'),
 'BET-1':('Tvist och återbetalning','Avvisa äldre händelser innan köpstatus ändras.','En vunnen tvist förblir avgjord oavsett leveransordning.'),
 'BET-2':('Abonnemangsfaktura','Versionskontrollera belopp och status tillsammans.','Betald faktura kvar på 125 kr efter ett sent utkast om 100 kr.'),
 'BET-3':('Abonnemangsbyte','Kontrollera betald och aktiverad ersättare först.','Obetald ersättare lämnar tidigare plan aktiv utan uppsägningsanrop.'),
 'X3':('Årsredovisning','Stäm av not mot bokföringen innan handlingen låses.','48 041 kr mot noll ger tydligt stopp och berörd post visas.'),
 'X4':('Årsredovisning','Räkna om båda sidor av föregående års balans.','9 900 kr differens blockerar båda filerna. Rätt jämförelse godkänns.'),
 'T1':('INK2','Kontrollera överföring av spärrat underskott mot gällande fälttabell.','Underlaget för 1.2 och 4.14c följer blankettens regler även vid överskott.'),
 'T2':('INK2','Låt endast godkänt beslut ersätta automatisk återläggning.','Väntande granskning tappar inte 10 000 kr och stoppar slutlig export.'),
 'T3':('INK2','Behandla frågefel separat från tomt resultat.','Läsfel blockerar export. Omprov visar 125 000 kr vid korrekt hämtning.'),
 'T6':('INK2','Pröva behovet av ränta mot ingående fond.','Saknad ränta blockerar även vid full återföring. Med provräntan redovisas 1 960 kr.'),
 'T8':('Skatt vid bokslut','Stäm av redan bokad särskild löneskatt och pensionsunderlaget.','Ingen dubbel kostnad. Kontrollera pensionsunderlag mot rätt blankettutgåva.'),
}
for r in rows:
    if r['id'] in new_checks:r['group'],r['fix'],r['check']=new_checks[r['id']]
    if r['prio']=='P0': assert r['check'] and r['fix'],r
fresh=Counter(r['prio'] for r in rows if r['phase']==phase5)
assert counts-fresh=={'P0':65,'P1':166,'P2':46,'Utred':2}
assert fresh=={'P0':13,'P1':22,'P2':3}
assert len({r['id'] for r in rows if r['phase']==phase4})==27
assert all(len(r['text'])>80 for r in rows)
assert all(read(r['file'].split(':')[0]).splitlines()[int(r['file'].split(':')[1].split()[0])-1] for r in rows)
def dump(name,d):
    with (out/('Nordklart-'+name+'.tsv')).open('w',encoding='utf-8-sig',newline='') as fp:
        csv.writer(fp,delimiter='\t',lineterminator='\n').writerows(d)
headers=['ID','Prioritet','Område','Fynd','Omgång','Underlag','Relaterat','Källfil och rad','Observation och omprov']
keys=['id','prio','area','title','phase','proof','related','file','text']
table=[headers]+[[r[k] for k in keys] for r in rows]
dump('fynd',table)
# Spreadsheet contains original observations separately from the editable action list.
wb=Workbook()
wb.remove(wb.active)
def sheet(name,data,widths,freeze='B2',height=54):
    ws=wb.create_sheet(name)
    ws.sheet_view.showGridLines=False
    ws.freeze_panes=freeze
    for i,w in enumerate(widths,1):ws.column_dimensions[get_column_letter(i)].width=w
    for i,line in enumerate(data,1):
        assert len(line)==len(widths),(line,len(line))
        ws.append(line)
        ws.row_dimensions[i].height=30 if i==1 else height
        for c in ws[i]:
            if isinstance(c.value,str): c.data_type='s'
            tag=str(c.value)
            bg={'P0':'FFDCD4','P1':'FFF0CB','P2':'DAEAF6','Utred':'EAE2F7'}.get(tag,'ECF4F2' if i%2==0 else 'FFFFFF')
            c.fill=PatternFill('solid',fgColor='124C49' if i==1 else bg)
            c.font=Font(name='Calibri',size=11,color='FFFFFF' if i==1 else '183840',bold=i==1 or c.column==1 or tag in counts)
            c.alignment=Alignment(wrap_text=True,vertical='center' if i==1 else 'top')
    ws.auto_filter.ref=ws.dimensions
    return ws
extra=[
 ('Vyer','hel-vyer',[49,12,10,19,10,13,12,11,11,12,14,10,15,16]),
 ('Tryck','hel-tryck',[49,12,10,12,16,14,23,20,13]),
 ('Länkar','hel-lankar',[13,11,51,26,23,10,11,33,23,25]),
 ('Delsvar','hel-felsvar',[46,12,10,62,10]),
 ('Adresser i kod','hel-kod',[65,9,22,55,26,50]),
 ('Postlänkar','hel-referenser',[14,53,13,16,15,22]),
 ('Databasprov','hel-postgres',[76,14,16,13,16,13]),
 ('Flikar','hel-flikar',[12,19,19,16,16,26]),
 ('Direktprov','hel-direktprov',[11,29,30,68]),
]
summary=[['Nordklart · 1b1bee5','29 december 2026','Tolkning och användning'],
['Beslut','Avvakta','Börja i Stoppkrav. En rad motsvarar en observation eller risk. Antalet rader är inte ett antal unika grundfel.'],
['Register',len(rows),'Alla poster med status för egen uppföljning. Filtrera på omgång för att se systemomprovet.'],
['Stoppkrav',counts['P0'],'Alla P0 har föreslagen rättning och villkor för godkänt omprov. F01–F219 behåller tidigare prioritet utom F26 som avgränsats till P2.'],
['Bevis','Källfil och rad','Hela texten finns i cellen och i den sökbara HTML-filen. Källfilerna ligger i docs/audits/system i ZIP-paketet.'],
['Fält','36 av 36 saknas','Fältlistan och 29 skrivställen är underlag till registret och räknas inte en gång till.'],
['Miljö','Test och läsning','Tidigare driftmätningar är ögonblicksbilder. Systemomprovet gjordes lokalt. Inga verkliga köp eller inlämningar ingick.'],
['ID','Källor','F tidigare omgångar, R drift och testmiljö, Å årsgranskning, KÖP ursprungliga köpprov, B bokslut, D digital leverans. Å7 hör till F26.'],
['ID','Fördjupning','BET betalningsbesked, T deklaration, X dokumentkontroller och C kassaflöde. Relaterade poster kan ha olika orsaker.'],
['ID','Systemomprov','E köp och bokslut, M faktura och moms, L lön och V webb. Välj Systemomprov i kolumnen Omgång.']]
summary.extend([
 ['Vyer och tryck','Två bredder','Öppnad avser vybesöket. Tryck räknas vid försök att öppna menyer, fälla ut val eller byta flik. Ett sådant prov verifierar inte hela arbetsflödet.'],
 ['Länkar','En rad per grupp','Matchning mot en vy, lokalt GET och ej prövat redovisas separat. Parametervärden och olika post-ID kan ingå i samma grupp.'],
 ['Delsvar','HTTP 400 eller högre','Felsvar under ett besök, även bakgrundsanrop. Bedöm orsak innan det klassas som produktfel.'],
 ['Adresser i kod','Kodanalys','Anrop med identifierbart internt mål. En träff mot mallen verifierar inte val, behörighet eller innehåll.'],
 ['Databasprov','903 × 2','Svensk tidszon efter nyinstallation och UTC efter uppgradering. Två datumkontroller föll vid omvandling till UTC i första körningen.'],
 ['Direktprov','V1–V8','Jämför förväntat med uppmätt i Chromium. Enskilda anrop har styrda testsvar.']])
for p,n in counts.items():
    summary.append([p,n,{'P0':'Stoppa godkännande av berört flöde.','P1':'Rätta eller dokumentera ett uttryckligt riskbeslut.','P2':'Planera förbättring eller rätta testet.','Utred':'Orsaken eller effekten behöver beläggas.'}[p]])
sheet('Läs först',summary,[22,26,92])
ws=sheet('Register',[headers[:5]+['Status','Ansvarig','Omprov och bevis']+headers[5:8]]+[line[:5]+['Ej bedömd','','']+line[5:8] for line in table[1:]],[12,13,23,49,21,19,18,35,22,25,30],'C2',58)
dv=DataValidation(type='list',formula1='"Ej bedömd,Utreds,Planerad,Under rättning,Redo för omprov,Godkänd,Avvisad"',allow_blank=False)
ws.add_data_validation(dv)
dv.add('F2:F'+str(len(rows)+1))
sheet('Stoppkrav',[['ID','Arbete','Fynd','Föreslagen rättning','Godkänn när']]+[[r[k] for k in ('id','group','title','fix','check')] for r in rows if r['prio']=='P0'],[12,29,44,55,61],height=110)
proofsheet=sheet('Bevis',table,[12,13,21,44,22,21,22,27,105],'C2',120)
for i,r in enumerate(rows,2):
    proofsheet.row_dimensions[i].height=min(402,max(68,16*sum(1+len(s)//93 for s in r['text'].splitlines())))
    cell=ws.cell(i,1)
    cell.hyperlink=Hyperlink(ref=cell.coordinate,location='Bevis!A'+str(i),display=r['id'])
sheet('Fält',fields,[26,28,30,17,14,66,42,18,55,18],height=96)
sheet('Skrivställen',writes,[28,31,15,84,9],height=41)
sizes=[]
for name,source,widths in extra:
    dataset=tsv(source)
    sizes.append(len(dataset)-1)
    for line in dataset[1:]:
        for j,k in enumerate(line):
            if k.isdecimal() and len(k)<8:line[j]=int(k)
    sheet(name,dataset,widths,'B2',54 if name in ['Direktprov','Adresser i kod'] else 41)
assert sizes[0]==352 and sizes[4]==720
xlsx=out/'Nordklart-fynd.xlsx'
wb.save(xlsx)
w=load_workbook(xlsx,read_only=True)
assert [s.max_row-1 for s in w.worksheets[1:]]==[len(rows),counts['P0'],len(rows),36,29]+sizes
assert [r[8] for r in list(w['Bevis'].values)[1:]]==[r['text'] for r in rows]
w.close()
payload=json.dumps(dict(rows=rows,fields=fields,writes=writes),ensure_ascii=False).replace('<','\\u003c')
template=(here/'samlat.html').read_text()
(out/'Nordklart-fynd.html').write_text(template.replace('/*DATA*/',payload))
