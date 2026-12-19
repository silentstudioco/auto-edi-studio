/**
 * Built-in synthetic ANSI X12 and UN/EDIFACT samples for offline testing.
 * Fictional data only.
 */

export const SAMPLE_EDI = Object.freeze({
  x12_850: {
    id: 'x12_850',
    label: 'X12 850 Purchase Order (4010)',
    fileName: 'sample-x12-850.edi',
    content:
`ISA*00*          *00*          *ZZ*BUYERCO        *ZZ*SUPPLIERCO     *261215*0930*U*00401*000000905*0*T*>~
GS*PO*BUYERCO*SUPPLIERCO*20261215*0930*905*X*004010~
ST*850*0001~
BEG*00*SA*PO-2026-10045**20261215~
CUR*BY*USD~
REF*IA*VEND-7788~
DTM*002*20261220~
N1*BY*Northwind Retail LLC*92*10001~
N1*SU*Acme Components Inc*92*20002~
PO1*1*10*EA*19.95*PE*BP*SKU-1001*VP*ACM-1001~
PID*F****Industrial Widget A~
PO1*2*5*EA*125.00*PE*BP*SKU-2002*VP*ACM-2002~
PID*F****Precision Bracket Kit~
CTT*2*225~
SE*13*0001~
GE*1*905~
IEA*1*000000905~`
  },
  x12_810: {
    id: 'x12_810',
    label: 'X12 810 Invoice (4010)',
    fileName: 'sample-x12-810.edi',
    content:
`ISA*00*          *00*          *ZZ*SUPPLIERCO     *ZZ*BUYERCO        *261216*1015*U*00401*000000906*0*T*>~
GS*IN*SUPPLIERCO*BUYERCO*20261216*1015*906*X*004010~
ST*810*0001~
BIG*20261216*INV-2026-8842*20261215*PO-2026-10045~
CUR*SE*USD~
N1*SU*Acme Components Inc*92*20002~
N1*BY*Northwind Retail LLC*92*10001~
IT1*1*10*EA*19.95*PE*BP*SKU-1001*VP*ACM-1001~
PID*F****Industrial Widget A~
IT1*2*5*EA*125.00*PE*BP*SKU-2002*VP*ACM-2002~
PID*F****Precision Bracket Kit~
TDS*824.50~
CTT*2~
SE*12*0001~
GE*1*906~
IEA*1*000000906~`
  },
  x12_997: {
    id: 'x12_997',
    label: 'X12 997 Functional Acknowledgment',
    fileName: 'sample-x12-997.edi',
    content:
`ISA*00*          *00*          *ZZ*BUYERCO        *ZZ*SUPPLIERCO     *261215*0945*U*00401*000000907*0*T*>~
GS*FA*BUYERCO*SUPPLIERCO*20261215*0945*907*X*004010~
ST*997*0001~
AK1*PO*905~
AK2*850*0001~
AK5*A~
AK9*A*1*1*1~
SE*6*0001~
GE*1*907~
IEA*1*000000907~`
  },
  edifact_orders: {
    id: 'edifact_orders',
    label: 'UN/EDIFACT ORDERS (D.96A)',
    fileName: 'sample-edifact-orders.edi',
    content:
`UNA:+.? '
UNB+UNOC:3+BUYERDE:ZZZ+SUPPLIERLT:ZZZ+261215:0930+10045++++1'
UNH+1+ORDERS:D:96A:UN:EAN008'
BGM+220+PO-2026-10045+9'
DTM+137:20261215:102'
DTM+2:20261222:102'
RFF+CR:CONTRACT-7788'
NAD+BY+10001::91++Northwind Retail GmbH+Main Street 1+Berlin++10115+DE'
NAD+SU+20002::91++Acme Components UAB+Pramones g. 5+Vilnius++01115+LT'
CUX+2:EUR:9'
LIN+1++SKU-1001:BP'
PIA+5+ACM-1001:SA'
IMD+F++:::Industrial Widget A'
QTY+21:10:EA'
PRI+AAA:19.95:CT'
LIN+2++SKU-2002:BP'
PIA+5+ACM-2002:SA'
IMD+F++:::Precision Bracket Kit'
QTY+21:5:EA'
PRI+AAA:125,00:CT'
UNS+S'
CNT+2:2'
UNT+21+1'
UNZ+1+10045'`
  },
  edifact_invoic: {
    id: 'edifact_invoic',
    label: 'UN/EDIFACT INVOIC (D.96A)',
    fileName: 'sample-edifact-invoic.edi',
    content:
`UNA:+.? '
UNB+UNOC:3+SUPPLIERLT:ZZZ+BUYERDE:ZZZ+261216:1015+10046++++1'
UNH+1+INVOIC:D:96A:UN:EAN008'
BGM+380+INV-2026-8842+9'
DTM+137:20261216:102'
RFF+ON:PO-2026-10045'
NAD+SU+20002::91++Acme Components UAB+Pramones g. 5+Vilnius++01115+LT'
NAD+BY+10001::91++Northwind Retail GmbH+Main Street 1+Berlin++10115+DE'
CUX+2:EUR:9'
LIN+1++SKU-1001:BP'
IMD+F++:::Industrial Widget A'
QTY+47:10:EA'
MOA+203:199.50'
PRI+AAA:19.95:CT'
LIN+2++SKU-2002:BP'
IMD+F++:::Precision Bracket Kit'
QTY+47:5:EA'
MOA+203:625.00'
PRI+AAA:125.00:CT'
UNS+S'
MOA+77:824.50'
CNT+2:2'
UNT+21+1'
UNZ+1+10046'`
  }
});

export function getSampleById(id) {
  return SAMPLE_EDI[id] || null;
}
