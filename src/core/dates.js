'use strict';
// Right-aligned age on a Yurisaki result card. Each glyph has two reference
// profiles for fractional x positions after normalizing the board to 1920px.
const ageRefs = Object.fromEntries(
  Object.entries({
    d: [
      9,
      '0000003510101004c51001012c51025432d5059cdb8c52db88bdb57e40029c5ab10105c5aa10104c58d4100ab51cc98adc506bbbcbc5102454263000000001000000144000000289200000289301344389428bddaa948ca9acc96b92015b96b60102895a60013994b82005b817cb99cd9039ccccc9001355355100001001',
    ],
    m: [
      12,
      '1011011000001000001000111012100021100014420455206bcdcb8ccca45da68ccb78b95c5119b500ab5b3007c2016c7c2007c2016c6c3106b2017b6b3016b2008c7b3016b3007c4621036200460000000001100000000000002100000000000002000011000125422354206bccca9adc846ca78cca68c96d4018c6008b4b1107b2007b5d2107c2017c5c3006c1016c5b2116c1116c7b2006c3006c372014710047000000000000',
    ],
    0: [
      9,
      '01476200029cdec6107db67cb41993005b61a61114a70b81004973a71103a85a71004976b71103b87c92006b649c968cb4139dddb6101257741001000101100256420205bdbca000bc849d601b41018c20c11106c30c00006b13c11007b18d10005c29c10116c1ab40019c08bb667c9026bbdca110046743010010000102',
    ],
    1: [
      5,
      '00274069c84cdc7371c8000c9000c7000d8000c8000c8000d8000b7000c9000740001000156148db5aeeb5568c5008b2007b0018c3107b5008c6017c4007b1008c0104600000',
    ],
    2: [
      8,
      '0014530012bcbd7119c65ad45c7002b8361000b9010003d40000399010029a30501ab30081ab110178bb77627dcbdbc6386686840001000010025520117dddb537ca79c979a3017b6641105a21100299100006b501027b710015a811006a720025ab97857adccdd94677777500111000',
    ],
    3: [
      8,
      '0014530012adcc800ad65ad34b7101c8261012c802067ad3100ccda102067ac4681102aa6b5000b91ab658c605bbdd71001464000000000110024410128cdda415b857b83894006a35410179100379c82007dcb4100368c98851005abb82005b68b847b8217ddca51003542000001100',
    ],
    4: [
      9,
      '00010371010101ac2000007ec300102bbc200018d5d20105c47c30019b14c3006b505d302cc569c855dcccbbc946686ac85000006b20000012721000000000000002641000017c8100003ac8200018dd840004baa83003995981117b4398202992398217c978bb63adddddda256678bb8011114985000001542000000110',
    ],
    5: [
      8,
      '2576763139ccdb505a9777304a6000005a8563006ccddb727ca87ac56830139876001179993103a85ba65ac525addb610136630000000000366876107cbcca217b7776019a1001209a554101bcbcc930ca878ca1952105c4a30102c6d60036b5aa728ca038ccb9401136610010022001',
    ],
    6: [
      8,
      '021145300005b9300039a400139a500015bb74104adccd837da78ac699310289a700007a9a4003996cb55ac727bcdc7102477410000010001020174201018c401107d721104bb00102bc853017dcaca43ba889bc5c60013c7c01100d4c61005c2ac757b904aacba40035862001001000',
    ],
    7: [
      8,
      '477777767ccccdc9477769c6021118b300013d7010108c100104c7010109c101112d7011018c210103d7000107c31011186000010000000068887873beefffd589789ba450005c7040029a302015c7020029a404205b7106629b500765b8200559c500116c8100003740000011000001',
    ],
    8: [
      8,
      '0035640006bccc711ba669c44c4102c73d4003b72ab88ac406ccac803ac87bc46b3002a97c2010ab3c9559d506bcbc90013663100001100000256511028cdda817ca68b92992016a1893007a26ba88c902acbdc517ca89b83a92006b3981016a17b757a9049cdca50025752000001000',
    ],
    9: [
      8,
      '0135531017ccdc828c9569b7a9300288c710006ba92002895cb87ac826bccda40037ab710004b820203aa300317b50001265101001100100036544004acbdb30ab846ca2d50103c6c20000b7b51015c6ac766ac33bbccd700258bb201018b400006c700004a920100473000001100201',
    ],
    h: [
      8,
      '472000006c2110106c2000006b5563006cabca615dc78bc16c4014c56c3003c66c2102c66c1102c66d2003c65c3003b53720026300010011451010005d1010016c2000005b5442105cbbcc515ca88aa35b5003d55c3003c66c2102b66b2103c66c2002c65c2012b63710116311000010',
    ],
  }).map(([label, [width, hex]]) => [label, [width, Uint8Array.from(hex, (x) => parseInt(x, 16))]]),
);
function matchAgeGlyph(pixels, end, labels) {
  const options = [];
  for (const label of labels) {
    const [width, profile] = ageRefs[label];
    let error = Infinity,
      left;
    for (let offset = 0; offset < profile.length; offset += width * 14) {
      for (let shift = -2; shift <= 2; shift++) {
        const x = end - width + shift;
        if (x < 0) continue;
        let sum = 0;
        for (let j = 0; j < 14; j++)
          for (let i = 0; i < width; i++) {
            const v = pixels[j * 56 + x + i] - profile[offset + j * width + i];
            sum += v * v;
          }
        const score = sum / (width * 14);
        if (score < error) {
          error = score;
          left = x;
        }
      }
    }
    options.push({ label, error, left });
  }
  const [best, other] = options.sort((a, b) => a.error - b.error);
  return best.error <= 8 && best.error < 0.56 * other.error ? best : null;
}
function readAge(data) {
  const sorted = Array.from(data).sort((a, b) => a - b);
  const bg = sorted[Math.floor(sorted.length * 0.85)];
  const gap = bg - sorted[Math.floor(sorted.length * 0.05)];
  if (gap < 30) return '';
  const pixels = Array.from(data, (v) =>
    Math.min(15, Math.max(0, Math.round(((bg - v) * 12) / Math.max(38, gap)))),
  );
  const unit = matchAgeGlyph(pixels, 53, 'dmh');
  if (!unit) return '';
  let end = unit.left,
    number = '';
  while (pixels.filter((v, i) => i % 56 < end - 1 && i % 56 >= end - 9 && v >= 6).length >= 5) {
    if (number.length >= 4) return '';
    const digit = matchAgeGlyph(pixels, end, '0123456789');
    if (!digit) return '';
    number = digit.label + number;
    end = digit.left;
  }
  return number && !/^0\d/.test(number) ? number + unit.label : '';
}
function achievementDate(stamp, age) {
  if (!validDay(stamp) || !/^\d{1,4}[dmh]$/.test(age)) return '';
  const unit = age.at(-1),
    n = Number(age.slice(0, -1));
  if ((unit === 'h' && n >= 24) || (unit === 'm' && n >= 60)) return '';
  // Use the displayed clock, independent of the viewer's time zone and DST.
  const date = new Date(Date.parse(stamp + 'Z') - n * { d: 86400000, h: 3600000, m: 60000 }[unit]);
  return date.toISOString().slice(0, 10);
}
