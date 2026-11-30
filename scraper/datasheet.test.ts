import assert from 'node:assert/strict';
import test from 'node:test';
import {
  brandWords,
  decodeBingLink,
  decodeEntities,
  isMarketplace,
  modelCodes,
  modelNumbers,
  officialResults,
  pageNamesModel,
  parseBingResults,
  parseSpecLines,
  parseSpecPairs,
  readDatasheetLines,
  readDatasheetPage,
  stripHtml,
} from './datasheet.ts';

const encodeRedirect = (url: string) =>
  `https://www.bing.com/ck/a?!&&p=abc&u=a1${Buffer.from(url).toString('base64url')}&ntb=1`;

test('a bing redirect decodes to its target and a direct link passes through', () => {
  const target = 'https://www.felicitysolar.com/products/felicity-lpf';
  assert.equal(decodeBingLink(encodeRedirect(target)), target);
  assert.equal(decodeBingLink('https://example.com/spec.pdf'), 'https://example.com/spec.pdf');
  assert.equal(decodeBingLink('/search?q=felicity'), '');
});

test('the result list keeps the title, decodes the link and drops a repeat', () => {
  const target = 'https://www.felicitysolar.com/products/felicity-lpf';
  const href = encodeRedirect(target).replace(/&/g, '&amp;');
  const html = `
    <ol id="b_results">
      <li class="b_algo"><h2><a href="${href}">Felicity <strong>LPF</strong> Battery</a></h2></li>
      <li class="b_algo"><h2><a href="${href}">Felicity LPF Battery</a></h2></li>
      <li class="b_algo"><h2><a href="https://example.com/spec.pdf">Spec sheet</a></h2></li>
    </ol>`;
  assert.deepEqual(parseBingResults(html), [
    { title: 'Felicity LPF Battery', url: target },
    { title: 'Spec sheet', url: 'https://example.com/spec.pdf' },
  ]);
});

test('the official filter keeps the brand host and drops a marketplace or seller', () => {
  const results = [
    { title: 'Official', url: 'https://www.felicitysolar.com/products/lpf' },
    { title: 'Listing', url: 'https://www.jiji.ng/offer/123' },
    { title: 'Seller', url: 'https://solarshopnigeria.com/felicity-lpf' },
    { title: 'Blog', url: 'https://example.com/felicity-review' },
  ];
  assert.deepEqual(
    officialResults('Felicity 17.5kWh 48V 350Ah LiFePO4 Battery', results).map((result) => result.url),
    ['https://www.felicitysolar.com/products/lpf'],
  );
  assert.equal(isMarketplace('www.jiji.ng'), true);
  assert.equal(isMarketplace('notjiji.ng'), false);
});

test('the brand words skip the product and chemistry words', () => {
  assert.deepEqual(brandWords('Felicity 17.5kWh 48V 350Ah LiFePO4 Battery'), ['felicity']);
  assert.deepEqual(brandWords('FEL 17.5kWh 48V 350Ah', { Felicity: ['FEL'] }), ['felicity', 'fel']);
});

test('the model numbers carry their unit and the model codes drop the marks', () => {
  assert.deepEqual(modelNumbers('Felicity 17.5kWh 48V 350Ah LPF-2110'), [
    { value: 17500, kind: 'energy' },
    { value: 48, kind: 'voltage' },
    { value: 350, kind: 'charge' },
  ]);
  assert.deepEqual(modelCodes('Felicity 17.5kWh 48V 350Ah LPF-2110'), ['lpf2110']);
});

test('a page that rounds the energy still names the product', () => {
  const page = 'Itel IPW-25100 Nominal Energy 2.56kWh Nominal Voltage 25.6V';
  assert.equal(pageNamesModel('2.5kwh Itel Battery 24volts', page), true);
  assert.equal(pageNamesModel('2.5kwh Itel Battery 24volts', 'Nominal Energy 5.12kWh'), false);
  assert.equal(pageNamesModel('48V Felicity Battery', 'Nominal Energy 48kWh'), false);
});

test('a specification table, a definition list and a label pair all read', () => {
  const html = `
    <dl><dt>Nominal Voltage</dt><dd>48 V</dd></dl>
    <table><tr><th>Capacity</th><td>350 Ah</td></tr></table>
    <span>Cell Technology:</span><span>LiFePO4</span>`;
  assert.deepEqual(parseSpecPairs(html), {
    'Nominal Voltage': '48 V',
    Capacity: '350 Ah',
    'Cell Technology': 'LiFePO4',
  });
});

const batteryPage = `
  <html><body>
    <h1>Felicity LPF 17.5kWh 48V 350Ah Lithium Battery</h1>
    <table>
      <tr><th>Nominal Voltage</th><td>48 V</td></tr>
      <tr><th>Capacity</th><td>350 Ah</td></tr>
      <tr><th>Cell Technology</th><td>LiFePO4</td></tr>
    </table>
  </body></html>`;

test('a page that names the brand, the model and a wanted field is read', () => {
  const specs = readDatasheetPage({
    name: 'Felicity 17.5kWh 48V 350Ah LiFePO4 Battery',
    html: batteryPage,
    wanted: ['voltage_v', 'capacity_ah'],
  });
  assert.equal(specs?.voltage_v, 48);
  assert.equal(specs?.capacity_ah, 350);
  assert.equal(specs?.battery_type, 'lithium');
});

test('a page without the brand word is not evidence', () => {
  const specs = readDatasheetPage({
    name: 'Felicity 17.5kWh 48V 350Ah LiFePO4 Battery',
    html: batteryPage.replace(/Felicity/g, 'Generic'),
    wanted: ['voltage_v'],
  });
  assert.equal(specs, null);
});

test('a page without a model token from the title is not evidence', () => {
  const specs = readDatasheetPage({
    name: 'Felicity LPF-2110 Battery',
    html: batteryPage,
    wanted: ['voltage_v'],
  });
  assert.equal(specs, null);
});

test('a page that states no field the candidate needs is not evidence', () => {
  const specs = readDatasheetPage({
    name: 'Felicity 17.5kWh 48V 350Ah LiFePO4 Battery',
    html: batteryPage,
    wanted: ['max_parallel_strings', 'min_c_rate'],
  });
  assert.equal(specs, null);
});

test('an alias spelling lets the official host pass the brand gate', () => {
  const specs = readDatasheetPage({
    name: 'FEL 17.5kWh 48V 350Ah',
    html: batteryPage,
    wanted: ['voltage_v'],
    aliases: { Felicity: ['FEL'] },
  });
  assert.equal(specs?.voltage_v, 48);
});

test('the text helpers strip markup and decode an entity', () => {
  assert.equal(stripHtml('<p>48&nbsp;V &amp; 350 Ah</p>'), '48 V & 350 Ah');
  assert.equal(decodeEntities('&#48;&#x56;'), '0V');
});

test('a text line keeps one value and a table of models is left out', () => {
  const text = [
    'Nominal Voltage 48 V',
    'Open-circuit Voltage (Voc) 50.67V 48.13V 51.47V',
    'Max parallel quantity 4',
    'Max parallel quantity 4',
  ].join('\n');
  assert.deepEqual(parseSpecLines(text), { 'Nominal Voltage': '48 V' });
});

test('a sentence of the manual is not a specification', () => {
  const text = [
    'This limited warranty covers the itel Rechargeable Li-ion Battery models: IPW-51100',
    'Nominal Capacity 100Ah',
  ].join('\n');
  assert.deepEqual(parseSpecLines(text), { 'Nominal Capacity': '100Ah' });
});

test('a document that names the brand, the model and a wanted field is read', () => {
  const text = [
    'Felicity LPF 17.5kWh 48V 350Ah',
    'Nominal Voltage 48 V',
    'Capacity 350 Ah',
    'Max parallel quantity 4',
  ].join('\n');
  const specs = readDatasheetLines({
    name: 'Felicity 17.5kWh 48V 350Ah LiFePO4 Battery',
    text,
    wanted: ['max_parallel_strings'],
  });
  assert.equal(specs?.max_parallel_strings, 4);
  assert.equal(specs?.voltage_v, 48);
});

test('a document without a wanted field is not evidence', () => {
  const text = ['Felicity LPF 17.5kWh 48V 350Ah', 'Nominal Voltage 48 V'].join('\n');
  const specs = readDatasheetLines({
    name: 'Felicity 17.5kWh 48V 350Ah LiFePO4 Battery',
    text,
    wanted: ['min_c_rate'],
  });
  assert.equal(specs, null);
});
