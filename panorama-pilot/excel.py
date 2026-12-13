"""Strict local reader for the synthetic XLSX stock-sheet profile. No Office, macros or network."""
import io
import json
import posixpath
import re
import sys
import zipfile
from xml.etree import ElementTree as ET

MAX_FILE = 1024 * 1024
MAX_XML = 2 * 1024 * 1024
S = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
R = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
P = '{http://schemas.openxmlformats.org/package/2006/relationships}'

class InputError(ValueError):
    pass

def require(condition, explanation):
    if not condition:
        raise InputError(explanation)

def xml(z, path):
    info = z.getinfo(path)
    require(info.file_size <= MAX_XML, 'Слишком большой XML-лист.')
    data = z.read(info).decode('utf-8-sig')
    require('<!DOCTYPE' not in data.upper() and '<!ENTITY' not in data.upper(), 'Объявления XML не поддерживаются.')
    return ET.fromstring(data)

def text(node):
    return ''.join(part.text or '' for part in node.findall(S+'t')+node.findall(S+'r/'+S+'t'))

def read_cell(cell, shared):
    require(cell.find(S+'f') is None, 'Формулы не поддерживаются. Вставьте только значения.')
    kind = cell.get('t','n')
    if kind == 'inlineStr':
        inline = cell.find(S+'is')
        require(inline is not None, 'Повреждена ячейка.')
        return kind, text(inline)
    v = cell.findtext(S+'v', '')
    if kind == 's':
        require(re.fullmatch(r'[0-9]{1,7}',v) is not None and int(v) < len(shared), 'Неверная ссылка на текст.')
        return kind, shared[int(v)]
    require(kind == 'n', 'Нужны обычные значения: текст и количество.')
    return kind, v

def rows_from_xlsx(blob):
    require(len(blob) <= MAX_FILE, 'Размер XLSX превышает 1 МБ для стенда.')
    try:
        with zipfile.ZipFile(io.BytesIO(blob)) as z:
            files = z.infolist()
            require(len(files) <= 128 and len({f.filename for f in files})==len(files), 'Неверный состав XLSX.')
            require(sum(f.file_size for f in files) <= MAX_XML*3, 'Слишком большой XLSX после распаковки.')
            require(all('vbaproject' not in f.filename.lower() and 'externallinks' not in f.filename.lower()
                        and '/activex/' not in f.filename.lower() and not f.flag_bits & 1 for f in files),
                    'Макросы, внешние связи и защищённые листы не поддерживаются.')
            book = xml(z,'xl/workbook.xml')
            sheets = book.findall(S+'sheets/'+S+'sheet')
            require(len(sheets)==1 and sheets[0].get('state','visible')=='visible', 'Нужен один видимый лист с остатками.')
            relations = xml(z,'xl/_rels/workbook.xml.rels')
            rels = [r for r in relations.findall(P+'Relationship') if r.get('Id')==sheets[0].get(R+'id')]
            require(len(rels)==1 and rels[0].get('TargetMode','Internal')=='Internal' and
                    rels[0].get('Type','').endswith('/worksheet'), 'Не удалось однозначно определить лист остатков.')
            target = rels[0].get('Target','')
            target = target.lstrip('/') if target.startswith('/') else posixpath.normpath('xl/'+target)
            require(re.fullmatch(r'xl/worksheets/sheet[0-9]+\.xml',target) is not None,'Неверный путь листа.')
            shared = [text(n) for n in xml(z,'xl/sharedStrings.xml').findall(S+'si')] if 'xl/sharedStrings.xml' in z.namelist() else []
            sheet = xml(z,target)
            table = []
            lines = sheet.findall(S+'sheetData/'+S+'row')
            require(1 <= len(lines) <= 101, 'Один заголовок и до 100 строк для стенда.')
            last = 0
            for line in lines:
                number = line.get('r','')
                require(re.fullmatch(r'[1-9][0-9]{0,5}',number) is not None and int(number)>last, 'Строки должны идти по порядку.')
                last=int(number)
                values={}
                for c in line.findall(S+'c'):
                    col = c.get('r','')
                    require(re.fullmatch(r'[A-Z]{1,3}'+number,col) is not None,'Некорректный адрес ячейки.')
                    col = col[:-len(number)]
                    value = read_cell(c,shared)
                    if value == ('n',''):
                        continue
                    require(col in ('A','B','C') and col not in values, 'Только три столбца: Бренд, Артикул, Количество.')
                    values[col]=value
                if not values and number!='1':
                    continue
                require(set(values)=={'A','B','C'},'В каждой строке заполните три столбца; ноль укажите числом.')
                row=[values[c] for c in ('A','B','C')]
                if not table:
                    require(number=='1' and [v for _,v in row]==['Бренд','Артикул','Количество'], 'Заголовки: Бренд, Артикул, Количество.')
                    table.append(None)
                    continue
                require(row[0][0]!='n' and row[1][0]!='n' and 0 < len(row[0][1]) <= 60 and 0 < len(row[1][1]) <= 60,
                        'Бренд и артикул должны храниться как текст. Начальные нули важны.')
                require(row[2][0]=='n' and re.fullmatch(r'[0-9]{1,7}',row[2][1]) is not None and int(row[2][1]) <= 1000000,'Количество должно быть целым неотрицательным числом.')
                table.append({'brand':row[0][1],'sku':row[1][1],'quantity':int(row[2][1])})
            require(len(table)>1, 'В файле нет строк остатков.')
            return table[1:]
    except (zipfile.BadZipFile, ET.ParseError, KeyError, UnicodeError, RuntimeError, NotImplementedError, OSError):
        raise InputError('Не удалось разобрать файл. Нужен обычный XLSX без пароля.') from None

if __name__=='__main__':
    try:
        result={'rows':rows_from_xlsx(sys.stdin.buffer.read(MAX_FILE+1))}
    except InputError as e:
        result={'error':str(e)}
    print(json.dumps(result,ensure_ascii=True))
