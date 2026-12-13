import io
import unittest
import zipfile
from excel import rows_from_xlsx, InputError

def workbook(source=None, extras=None):
    result = io.BytesIO()
    if source is None:
        cell = lambda col, val: '<c r="'+col+'" t="inlineStr"><is><t>'+val+'</t></is></c>'
        source = (
          '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1">'
          +cell('A1','Бренд')+cell('B1','Артикул')+cell('C1','Количество')+'</row><row r="2">'
          +cell('A2','DEMO-A')+cell('B2','001')+'<c r="C2"><v>3</v></c></row></sheetData></worksheet>')
    with zipfile.ZipFile(result,'w',compression=zipfile.ZIP_DEFLATED) as z:
        z.writestr('xl/workbook.xml',
          '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Остатки" sheetId="1" r:id="rId1"/></sheets></workbook>')
        z.writestr('xl/_rels/workbook.xml.rels',
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet"/></Relationships>')
        z.writestr('xl/worksheets/sheet1.xml',source)
        for name, data in (extras or {}).items(): z.writestr(name,data)
    return result.getvalue()

class ExcelTests(unittest.TestCase):
    def test_text_article_zeros_preserved(self):
        self.assertEqual(rows_from_xlsx(workbook()),[{'brand':'DEMO-A','sku':'001','quantity':3}])
    def test_invalid_formats(self):
        for bad in (b'old xls',workbook('<?xml version="1.0"?><!DOCTYPE a><a/>'), workbook(extras={'xl/vbaProject.bin':'x'})):
            with self.subTest(bad=bad[:4]),self.assertRaises(InputError): rows_from_xlsx(bad)
    def test_formula_does_not_become_stock(self):
        with zipfile.ZipFile(io.BytesIO(workbook())) as z:
            sheet=z.read('xl/worksheets/sheet1.xml').decode()
        with self.assertRaises(InputError):
            rows_from_xlsx(workbook(sheet.replace('<v>3</v>','<f>1+2</f><v>3</v>')))
        with self.assertRaises(InputError):
            rows_from_xlsx(workbook(sheet.replace('t="inlineStr"><is><t>001</t></is>','><v>1</v>')))
if __name__=='__main__':
    unittest.main()
