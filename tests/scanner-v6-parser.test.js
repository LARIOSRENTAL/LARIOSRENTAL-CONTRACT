const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const source = readFileSync(join(__dirname, '..', 'app-v84', 'www', 'scanner-v5.js'), 'utf8');
const context = {
  window: {},
  document: { getElementById: () => null, querySelector: () => null },
  console,
  Event: function Event() {},
};
vm.runInNewContext(source, context);
const parse = context.window.LariosScanner.__testParseIdentityText;
const parseWeb = context.window.LariosScanner.__testParseWebIdentity;
const parseVehicle = context.window.LariosScanner.__testParseVehicleText;
const bestFleetVehicle = context.window.LariosScanner.__testBestFleetVehicle;

const spanish = parse(`PERMISO DE CONDUCCIÓN REINO DE ESPAÑA
1. GARCIA
MONTERO
2. JAVIER
3. 20-08-1983 ESPAÑA
4a. 01-12-2025 4c. 29-00
4b. 03-12-2035
5. 25728989-Q
9. AM A1 A2 A B`);
assert.equal(spanish.name, 'JAVIER GARCIA MONTERO');
assert.equal(spanish.birth, '1983-08-20');
assert.equal(spanish.issue, '2025-12-01');
assert.equal(spanish.expiry, '2035-12-03');
assert.equal(spanish.license, '25728989-Q');
assert.equal(spanish.country, 'ESPAÑA');

const quebecText = `Québec — Permis de conduire
P5678-170290-03
1. MARCHAND
2. ÉLODIE
Date de naissance (A-M-J) : 1990-02-17
12 RUE DES ÉRABLES

APP. 2
LAVAL
(QC) H7A 1A1
5. N° de référence : H8K123456
Valide le : 2022-08-22 Expire le : 2030-02-17`;
const quebec = parseWeb(quebecText);
assert.deepEqual({ ...quebec }, {
  country: 'CANADÁ',
  license: 'P5678-170290-03',
  name: 'ÉLODIE MARCHAND',
  birth: '1990-02-17',
  issue: '2022-08-22',
  expiry: '2030-02-17',
  address: '12 RUE DES ÉRABLES APP. 2 LAVAL (QC) H7A 1A1',
});
assert.equal(parseWeb(quebecText.replace('P5678-170290-03', '')).license, undefined);
assert.equal(parseWeb(quebecText.replace('1990-02-17', '1998-02-17')).birth, undefined);
assert.equal(parseWeb('FÜHRERSCHEIN\n4a. 12.08.1990\n4b. 14.11.2035').birth, undefined);

const uk = parse(`UK DRIVING LICENCE
1. GEAL
2. MR ROSS STUART
3. 10.06.1962 ENGLAND
4a. 16.06.2024 4c. DVLA
4b. 09.06.2032
5. GEAL9606102RS9XH67
8. 3A CHAPTER COTTAGE, WARREN PARK,
WARLINGHAM, CR6 9LD
9. AM/A/B1/B`);
assert.equal(uk.name, 'ROSS STUART GEAL');
assert.equal(uk.country, 'REINO UNIDO');
assert.equal(uk.address, '3A CHAPTER COTTAGE, WARREN PARK, WARLINGHAM, CR6 9LD');
assert.equal(uk.license, 'GEAL9606102RS9XH67');

const eu = parse(`FÜHRERSCHEIN MODELL DER EUROPÄISCHEN UNION
1. SALINGER
2. PAUL
3. 13.07.1994 MÖDLING
4a. 11.03.2021 4b. 10.03.2036
4c. BH Mödling
5. 21080013
9. AM A1 B C1 C F`);
assert.equal(eu.name, 'PAUL SALINGER');
assert.equal(eu.birth, '1994-07-13');
assert.equal(eu.issue, '2021-03-11');
assert.equal(eu.expiry, '2036-03-10');
assert.equal(eu.license, '21080013');
assert.equal(eu.country, 'AUSTRIA');
assert.equal(eu.document, undefined);

const fullScreen = parse(`El scanner web leerá los campos 1, 2, 3, 4a, 4b, 5 y 8.
Permiso de Conducción
FÜHRERSCHEIN
MODELL DER EUROPÄISCHEN UNION
1. SALINGER
2. PAUL
3. 13.07.1994 MÖDLING
4a. 11.03.2021
4c. BH Mödling
5. 21080013
4b. 10.03.2036`);
assert.equal(fullScreen.name, 'PAUL SALINGER');
assert.equal(fullScreen.license, '21080013');
assert.equal(fullScreen.country, 'AUSTRIA');
assert.equal(fullScreen.document, undefined);

const badgeCountry = parse(`A
FÜHRERSCHEIN
1. MUSTER
2. ANNA
3. 01.02.1990
4a. 02.03.2020
4b. 02.03.2035
5. 998877663`);
assert.equal(badgeCountry.country, 'AUSTRIA');
assert.equal(badgeCountry.license, '998877663');

const argentina = parse(`Licencia Nacional de Conducir
Ciudad Autónoma de Buenos Aires
5. N° Licencia/License N°
31912176
1. Apellido / Last name
QUEIROT
2. Nombre / First name
FERNANDO DANIEL
8. Domicilio / Address
NICARAGUA 5855
3. Fecha de Nac. / Date of birth
22 NOV 1985
4a. Otorgamiento / Date of issue
21 SEP 2023
46. Vencimiento / Expires
28 AGO 2025
República Argentina`);
assert.equal(argentina.name, 'FERNANDO DANIEL QUEIROT');
assert.equal(argentina.license, '31912176');
assert.equal(argentina.birth, '1985-11-22');
assert.equal(argentina.issue, '2023-09-21');
assert.equal(argentina.expiry, '2025-08-28');
assert.equal(argentina.address, 'NICARAGUA 5855');
assert.equal(argentina.country, 'ARGENTINA');

const keyLabel = parseVehicle(`MATRICULA: 8046 MPM.
P MARCA: SKODA : NI
|MODELO: SCALA ) \\
FUEL: GASOLINA-UNLEADED 95 RS`);
assert.deepEqual(JSON.parse(JSON.stringify(keyLabel)), {plate:'8046MPM',make:'SKODA',model:'SCALA',fuel:'GASOLINA'});

const keyTwoPasses = `MATRICULA: 4028« MRC. I
MARCA: FIAT |®.
/ MODELO: 500 71 \\
FUEL: GASOLINA-UNLEADED5 4
--- SEGUNDA LECTURA ---
MATRICULA: 4028 MIRC
MARCA: FIAT
MODELO: 500
FUEL: GASOLINA-UNLEADEDES`;
const keyFiat = parseVehicle(keyTwoPasses);
assert.equal(keyFiat.plate, '4028MRC');
assert.equal(keyFiat.make, 'FIAT');
assert.equal(keyFiat.model, '500');
assert.equal(keyFiat.fuel, 'GASOLINA');

const fleetMatch = bestFleetVehicle([
  {registration:'4028 MRC',make:'FIAT',model:'500',fuel_type:'GASOLINA'},
  {registration:'8046 MPM',make:'SKODA',model:'SCALA',fuel_type:'GASOLINA'},
], 'MATRICULA: 4028 MIRC', {});
assert.equal(fleetMatch.registration, '4028 MRC');

const fuzzyKeyMatch = bestFleetVehicle([
  {registration:'8487MVJ',make:'CITROEN',model:'C3',fuel_type:'GASOLINA'},
  {registration:'7855MXL',make:'KIA',model:'PICANTO',fuel_type:'GASOLINA'},
], `MATRICULA: 8487 MIVI
ITROEN F
MARCA:
MODELO: ¢3
FUEL: GASOLINA-UNLEADED`, {});
assert.equal(fuzzyKeyMatch.registration, '8487MVJ');

const spanishWithNoisyBadge = `A
MODELL DER EUROPÄISCHEN UNION
PERMISO DE CONDUCCIÓN
REINO DE
ESPAÑA
1. EJEMPLO
2. LUCIA
3. 20-08-1983 AUSTRIA
4a. 01-12-2025
4b. 03-12-2035
5. 12345678-Z`;
assert.equal(parseWeb(spanishWithNoisyBadge).country, 'ESPAÑA');
assert.equal(parseWeb(spanishWithNoisyBadge.replace('REINO DE\nESPAÑA\n', '')).country, 'ESPAÑA');
const unknownIssuer = `A
MODELL DER EUROPÄISCHEN UNION
1. EJEMPLO
2. LUCIA
3. 20-08-1983 AUSTRIA
4a. 01-12-2025
4b. 03-12-2035
5. 12345678`;
assert.equal(parseWeb(unknownIssuer).country, undefined);
assert.equal(parseWeb('FÜHRERSCHEIN\nMODELL DER EUROPÄISCHEN UNION\n1. MUSTER').country, undefined);
assert.equal(parseWeb('a\nFÜHRERSCHEIN BUNDESREPUBLK DEUTSCHLAND\n1. MUSTER').country, 'ALEMANIA');
assert.equal(parseWeb('PERMIS DE CONDUIRE\n1. EXEMPLE\n4a. 23.01.2019 ac. Genk').country, 'BÉLGICA');
assert.equal(parseWeb('1. EXEMPEL\n4a. 23.01.2019 4c. Transportstyrelsen').country, 'SUECIA');
assert.equal(parseWeb('U K DRIVING LICENCE\n1. SAMPLE').country, 'REINO UNIDO');
assert.equal(parseWeb('TLAXCALA\nCURP\nVENCIMIENTO').country, 'MÉXICO');


async function applyWebScan(text, group, nationality, target = 'main'){
  const elements = new Map();
  function element(id){
    if (!elements.has(id)) elements.set(id, {
      value: '',
      events: [],
      classList: { add(){}, remove(){} },
      dispatchEvent(event){ this.events.push(event.type); },
    });
    return elements.get(id);
  }
  element('vehicle_group').value = group;
  element('customer_nationality').value = nationality;
  const readings = Array.isArray(text) ? text : [text];
  let readingIndex = 0;
  const window = {
    location: { href: 'https://example.test/' },
    Tesseract: { createWorker: async () => ({
      setParameters: async () => {},
      recognize: async () => ({ data: { text: readings[Math.min(readingIndex++, readings.length - 1)] } }),
    }) },
  };
  vm.runInNewContext(source, {
    window,
    document: {
      getElementById: element,
      querySelector: () => null,
      createElement: () => ({
        getContext: () => ({
          fillRect(){},
          drawImage(){},
          getImageData: () => ({ data: new Uint8ClampedArray(4) }),
          putImageData(){},
        }),
      }),
    },
    URL,
    setTimeout,
    clearTimeout,
    createImageBitmap: async () => ({ width: 100, height: 65 }),
    Event,
    console: { log(){} },
  });
  const scanner = window.LariosScanner;
  scanner.open('identity', target);
  // Supply an image while the OCR worker provides text with controlled recognition errors.
  await scanner.selected({ files: [new Blob(['test image'])] });
  assert.equal(element('scanApply').disabled, false);
  element('scanApply').onclick();
  return element;
}

async function verifyApply(){
  for (const group of ['', 'B', '125CC']){
    const field = await applyWebScan(spanishWithNoisyBadge, group, '');
    assert.equal(field('license_issued_by').value, 'ESPAÑA');
    assert.equal(field('customer_nationality').value, 'ESPAÑA');
    assert.deepEqual(field('customer_nationality').events, ['input', 'change']);
  }
  const confirmed = await applyWebScan(spanishWithNoisyBadge, 'B', 'FRANCIA');
  assert.equal(confirmed('license_issued_by').value, 'ESPAÑA');
  assert.equal(confirmed('customer_nationality').value, 'FRANCIA');
  const bicycle = await applyWebScan(spanishWithNoisyBadge, 'E-BIKE', '');
  assert.equal(bicycle('customer_nationality').value, '');
  const additional = await applyWebScan(spanishWithNoisyBadge, 'B', 'FRANCIA', 'additional');
  assert.equal(additional('additional_license_issued_by').value, 'ESPAÑA');
  assert.equal(additional('customer_nationality').value, 'FRANCIA');
  const unknown = await applyWebScan(unknownIssuer, 'B', '');
  assert.equal(unknown('license_issued_by').value, '');
  assert.equal(unknown('customer_nationality').value, '');
  const weakAustria = 'A\nFÜHRERSCHEIN' + unknownIssuer.slice(unknownIssuer.indexOf('\n1.'));
  const fullerGermany = weakAustria.replace('FÜHRERSCHEIN', 'FÜHRERSCHEIN BUNDESREPUBLK DEUTSCHLAND');
  const corrected = await applyWebScan([weakAustria, fullerGermany], 'B', '');
  assert.equal(corrected('license_issued_by').value, 'ALEMANIA');
  assert.equal(corrected('customer_nationality').value, 'ALEMANIA');
  const mexico = await applyWebScan('TLAXCALA\nCURP\nVENCIMIENTO', 'B', '');
  assert.equal(mexico('license_issued_by').value, 'MÉXICO');
  assert.equal(mexico('customer_nationality').value, 'MÉXICO');
  assert.equal(mexico('driving_license').value, '');
  console.log('OK parser V6 y aplicación web del país emisor y la nacionalidad.');
}
verifyApply().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
