// Domain vocabulary, not inventory data. An unknown/background class competes
// with the equipment classes; only real asset serials can identify a unit.
export const LABELS = [
  ['Camera','a professional mirrorless or DSLR digital photography camera with interchangeable lens'],
  ['Camera','the rear of a DSLR or mirrorless camera body with viewfinder, LCD screen and buttons'],
  ['Camera','a professional video camera or camcorder'],
  ['Lens','a detached interchangeable camera lens with focus rings and glass elements'],
  ['Audio','a microphone for recording sound, shotgun microphone, wireless microphone or lavalier microphone'],
  ['Audio','a portable audio recorder, microphone transmitter or receiver'],
  ['Audio','professional monitoring headphones or audio mixer'],
  ['Lighting','a studio photography flash strobe, LED video light or speedlight'],
  ['Lighting','a photographic softbox light or lighting panel'],
  ['Support','a camera tripod, monopod or camera light stand'],
  ['Support','a camera gimbal or stabilizer'],
  ['Computer','a laptop, desktop computer, tablet computer or computer monitor'],
  ['Other','a camera battery, battery charger, memory card or camera equipment carrying case'],
  ['','an empty room, desk, floor, wall or background'],
  ['','a person, hand or fingers'],
  ['','an unrelated household object or tool, a video game controller or joystick'],
  ['','a close-up of printed writing, a label, a barcode, a sticker or a serial number'],
  ['','a mobile phone or smartphone'],
];
export const SEMANTIC_MODEL='Xenova/siglip-base-patch16-224';
export const SEMANTIC_REVISION='4649052661e53c7000355844105f8a1792088239';
export function semanticCategory(vector,labels){
  const scored=labels.map(({category,vector:text})=>{
    let dot=0,a=0,b=0;
    for(let i=0;i<vector.length;i++){dot+=vector[i]*text[i];a+=vector[i]**2;b+=text[i]**2}
    return {category,score:dot/Math.sqrt(a*b)};
  }).filter(x=>Number.isFinite(x.score)).sort((a,b)=>b.score-a.score);
  const top=scored[0];if(!top||!top.category||top.score<.09)return null;
  const other=scored.find(x=>x.category!==top.category);
  if(other&&top.score-other.score<.018)return null;
  return top;
}
// Printed product markings are much stronger evidence than appearance.
export function badgeModel(raw){
  const text=String(raw||'').toUpperCase().replace(/[–—]/g,'-');
  const brand=text.match(/\b(NIKON|CANON|SONY|FUJIFILM|PANASONIC|OLYMPUS|LUMIX|DJI|GOPRO|RODE|RØDE|SENNHEISER|SHURE|GODOX|APUTURE|ZOOM)\b/);
  const rules=[
    ['NIKON',/\bZ\s*[- ]?\s*(9|8|7\s*II|6\s*III|6\s*II|7|6|5|50\s*II|50|30|FC|F)\b/,'Camera','Z'],
    ['NIKON',/\b(D(?:850|810|780|750|500|7500|5600|3500|6|5))\b/,'Camera',''],
    ['CANON',/\b(?:EOS\s*)?(R(?:5\s*MARK\s*II|6\s*MARK\s*II|1|3|5|6|7|8|10|50|100))\b/,'Camera','EOS '],
    ['SONY',/\b(ILCE-[A-Z0-9]+)\b/,'Camera',''],
    ['SONY',/\b(ILME-FX(?:3|30|6|9))\b/,'Camera',''],
    ['SONY',/\b(FX(?:3|30|6|9))\b/,'Camera',''],
    ['FUJIFILM',/\b(X-(?:T[345]|H2S?|S10|S20|100VI|100V))\b/,'Camera',''],
    ['PANASONIC',/\b(?:LUMIX\s*)?(GH[567]|S5IIX?|S5|S1H?)\b/,'Camera',''],
  ];
  if(brand){
    const maker=brand[1]==='LUMIX'?'PANASONIC':brand[1];
    for(const [b,re,category,prefix] of rules){if(b!==maker)continue;const match=text.match(re);if(match)return {name:b+' '+prefix+match[1].replace(/\s+/g,' ').trim(),category};}
  }
  return null;
}
