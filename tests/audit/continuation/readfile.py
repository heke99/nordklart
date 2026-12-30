"""Read selected values from synthetic downloads via stdin. Never write files."""
import json
import re
import sys
import subprocess
from io import BytesIO

from openpyxl import load_workbook


def extract(key, payload):
    if key.endswith('/pdf'):
        text = subprocess.check_output(['pdftotext', '-layout', '-', '-'], input=payload, timeout=15).decode()
        lines = [' '.join(line.split()) for line in text.splitlines()]
        labels = {
            'balansrapport': ['1930 Bank', '2611 Utgående moms', 'Beräknat resultat'],
            'income-statement': ['3001 Försäljning', 'Årets resultat'],
            'kassaflodesanalys': ['Årets kassaflöde', 'Utgående saldo'],
            'resultatrapport': ['3001 Försäljning', 'Beräknat resultat'],
        }[key.split('/')[1]]
        return [next((float(amount.replace(',', '.')) for line in lines if line.startswith(label)
                      for amount in re.findall(r'(-?\d+,\d\d)$', line)), None) for label in labels]

    book = load_workbook(BytesIO(payload), data_only=True)
    rows = [[x for x in row if x is not None] for sheet in book for row in sheet.values if any(row)]

    def last(*names):
        return [next((r[-1] for r in rows if name in r), None) for name in names]

    name = key.split('/')[1]
    if name in ('ar-ledger', 'supplier-ledger', 'salary-journal'):
        return [len(book.worksheets), len(rows), rows[0][0]]
    if name == 'balance-sheet':
        return last('1930', '2611', 'Summa eget kapital och skulder')
    if name == 'balansrapport':
        return last('1930', '2611', 'Beräknat resultat')
    if name == 'general-ledger':
        return [row[-1] for row in rows if 'Utgående balans' in row]
    if name in ('income-statement', 'resultatrapport'):
        return [next(r[r.index('Försäljning')+1] for r in rows if '3001' in r),
                next(r[r.index('Årets resultat')+1] for r in rows if 'Årets resultat' in r)]
    if name == 'journal-register':
        return [len(rows)-1] + [sum(r[i] for r in rows[1:]) for i in (-2, -1)]
    if name == 'kpi':
        return last('Årets resultat', 'Likvida medel', 'Momsskuld (ruta 49)')
    if name == 'monthly-breakdown':
        return [len(rows)-1, sum(row[-1] for row in rows[1:]), *last('Mar')]
    if name == 'trial-balance':
        return [sum(r[i] for r in rows[1:]) for i in (-4, -3, -2, -1)]
    if name == 'vat-declaration':
        return last('Ruta 05', 'Ruta 10', 'Ruta 49')
    raise ValueError('Unknown format')


print(json.dumps(extract(sys.argv[1], sys.stdin.buffer.read())))
