/* Zihan's Doc Scanner - OCR text parsing, cleaning and validation.
   Pure functions only, so it runs in the browser (window.DocParser) and in Node for tests. */
(function (root) {
  'use strict';

  /* ---------- digits & text normalisation ---------- */
  const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
  const toEnDigits = (s) => (s || '').replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));

  const CONFUSABLE = { O: '0', o: '0', D: '0', Q: '0', I: '1', l: '1', '|': '1', i: '1', S: '5', s: '5', B: '8', Z: '2', z: '2', G: '6', T: '7' };

  /* Fix letter/digit confusion, but only inside tokens that are mostly digits. */
  function fixDigitToken(tok) {
    const digits = (tok.match(/\d/g) || []).length;
    const clean = tok.replace(/[\s-]/g, '');
    if (!clean.length || digits / clean.length < 0.6) return tok;
    return tok.replace(/[OoDQIli|SsBZzGT]/g, (c) => CONFUSABLE[c] || c);
  }

  function normalizeText(raw) {
    let t = (raw || '').normalize('NFC').replace(/\r/g, '');
    t = t.replace(/[“”„‟]/g, '"').replace(/[‘’]/g, "'");
    t = t.replace(/[ \t\u00a0]+/g, ' ');
    return toEnDigits(t);
  }

  /* ---------- Bangla -> English fallback transliteration ---------- */
  const WORDS = {
    'মোঃ': 'Md.', 'মোহাম্মদ': 'Mohammad', 'মোহাম্মাদ': 'Mohammad', 'মুহাম্মদ': 'Muhammad', 'মুহাম্মাদ': 'Muhammad',
    'মোসাঃ': 'Mst.', 'মোছাঃ': 'Mst.', 'মোসাম্মৎ': 'Mst.', 'মোছাম্মৎ': 'Mst.', 'মোসাম্মাত': 'Mst.', 'সৈয়দ': 'Syed', 'সৈয়দা': 'Syeda',
    'আব্দুল': 'Abdul', 'আব্দুর': 'Abdur', 'আবদুল': 'Abdul', 'আবদুর': 'Abdur', 'আবু': 'Abu', 'আল': 'Al', 'শেখ': 'Sheikh',
    'বেগম': 'Begum', 'খাতুন': 'Khatun', 'আক্তার': 'Akter', 'আখতার': 'Akhter', 'আক্তারী': 'Akhtari', 'বিবি': 'Bibi', 'নেছা': 'Nessa', 'নেসা': 'Nessa',
    'হোসেন': 'Hossain', 'হোসাইন': 'Hossain', 'হোসেইন': 'Hossain', 'হুসাইন': 'Hussain', 'হুসেন': 'Hossen',
    'রহমান': 'Rahman', 'রহিম': 'Rahim', 'করিম': 'Karim', 'ইসলাম': 'Islam', 'আলী': 'Ali', 'আলি': 'Ali', 'উদ্দিন': 'Uddin', 'উদ্দীন': 'Uddin',
    'আহমেদ': 'Ahmed', 'আহমদ': 'Ahmad', 'আহমাদ': 'Ahmad', 'মিয়া': 'Mia', 'মিঞা': 'Miah', 'মিয়াঁ': 'Mia', 'চৌধুরী': 'Chowdhury', 'চৌধুরি': 'Chowdhury',
    'সরকার': 'Sarker', 'সিকদার': 'Sikder', 'হক': 'Haque', 'হাক': 'Haque', 'খান': 'Khan', 'মন্ডল': 'Mondal', 'মণ্ডল': 'Mondal', 'প্রামানিক': 'Pramanik',
    'তালুকদার': 'Talukder', 'ভূঁইয়া': 'Bhuiyan', 'ভূইয়া': 'Bhuiyan', 'আক্কাস': 'Akkas', 'জামান': 'Zaman', 'কামাল': 'Kamal', 'জামাল': 'Jamal',
    'ফাতেমা': 'Fatema', 'ফাতিমা': 'Fatima', 'আয়েশা': 'Ayesha', 'আয়শা': 'Ayesha', 'রোকেয়া': 'Rokeya', 'সালমা': 'Salma', 'রহিমা': 'Rahima',
    'জান্নাত': 'Jannat', 'সুলতানা': 'Sultana', 'পারভীন': 'Parvin', 'শাহ': 'Shah', 'শাহা': 'Shaha', 'ইব্রাহিম': 'Ibrahim', 'ইউসুফ': 'Yusuf',
    'ইসমাইল': 'Ismail', 'ওসমান': 'Osman', 'আনোয়ার': 'Anwar', 'হাসান': 'Hasan', 'হাসেম': 'Hashem', 'কবির': 'Kabir', 'সুমন': 'Sumon', 'রুবেল': 'Rubel',
    'রাকিব': 'Rakib', 'জিহান': 'Zihan', 'নূর': 'Nur', 'নুর': 'Nur', 'আজিজ': 'Aziz', 'আজাদ': 'Azad', 'সাইফুল': 'Saiful', 'শামীম': 'Shamim', 'দাস': 'Das',
    'রায়': 'Roy', 'কুমার': 'Kumar', 'চন্দ্র': 'Chandra', 'রানী': 'Rani', 'রাণী': 'Rani', 'ইয়াসমিন': 'Yasmin', 'নাসরিন': 'Nasrin', 'আফরোজা': 'Afroza'
  };

  const IND_V = { 'অ': 'o', 'আ': 'a', 'ই': 'i', 'ঈ': 'i', 'উ': 'u', 'ঊ': 'u', 'ঋ': 'ri', 'এ': 'e', 'ঐ': 'oi', 'ও': 'o', 'ঔ': 'ou' };
  const V_SIGN = { 'া': 'a', 'ি': 'i', 'ী': 'i', 'ু': 'u', 'ূ': 'u', 'ৃ': 'ri', 'ে': 'e', 'ৈ': 'oi', 'ো': 'o', 'ৌ': 'ou' };
  const CONS = {
    'ক': 'k', 'খ': 'kh', 'গ': 'g', 'ঘ': 'gh', 'ঙ': 'ng', 'চ': 'ch', 'ছ': 'chh', 'জ': 'j', 'ঝ': 'jh', 'ঞ': 'n',
    'ট': 't', 'ঠ': 'th', 'ড': 'd', 'ঢ': 'dh', 'ণ': 'n', 'ত': 't', 'থ': 'th', 'দ': 'd', 'ধ': 'dh', 'ন': 'n',
    'প': 'p', 'ফ': 'f', 'ব': 'b', 'ভ': 'bh', 'ম': 'm', 'য': 'z', 'র': 'r', 'ল': 'l', 'শ': 'sh', 'ষ': 'sh', 'স': 's',
    'হ': 'h', 'ড়': 'r', 'ঢ়': 'rh', 'য়': 'y', 'ৎ': 't'
  };

  function translitWord(word) {
    if (WORDS[word]) return WORDS[word];
    const chars = Array.from(word.normalize('NFC').replace(/ড়/g, 'ড়').replace(/ঢ়/g, 'ঢ়').replace(/য়/g, 'য়'));
    let out = '';
    for (let i = 0; i < chars.length; i++) {
      const c = chars[i];
      const next = chars[i + 1];
      if (IND_V[c]) { out += IND_V[c]; continue; }
      if (V_SIGN[c]) { out += V_SIGN[c]; continue; }
      if (c === 'ং') { out += 'ng'; continue; }
      if (c === 'ঃ') { out += 'h'; continue; }
      if (c === 'ঁ' || c === '্' || c === '়') continue;
      if (CONS[c]) {
        out += CONS[c];
        const hasSign = next && (V_SIGN[next] || next === '্');
        const atEnd = i === chars.length - 1;
        if (!hasSign && !atEnd) out += 'a';
        continue;
      }
      if (/[A-Za-z]/.test(c)) out += c;
    }
    return out.charAt(0).toUpperCase() + out.slice(1);
  }

  function transliterateBn(bn) {
    return (bn || '').split(/\s+/).filter(Boolean).map(translitWord).join(' ').trim();
  }

  /* ---------- field cleaners ---------- */
  function cleanBn(s) {
    let t = (s || '').normalize('NFC');
    t = t.replace(/[^\u0980-\u09FF\s.]/g, ' ');      // drop Latin / digits / symbols
    t = t.replace(/[০-৯।॥]/g, ' ');
    t = t.replace(/\s+\./g, '.').replace(/\s+/g, ' ').trim();
    t = t.replace(/^[.\s]+/, '').replace(/\s+$/, '');
    t = t.replace(/মো\s*[:ঃ;]?(?=\s|$)/g, 'মোঃ');
    return t.trim();
  }

  const SMALL = new Set(['md', 'mst', 'mrs', 'mr']);
  function cleanEn(s) {
    let t = (s || '').replace(/[\u0980-\u09FF]/g, ' ');
    t = t.replace(/(?<=[A-Za-z])0|0(?=[A-Za-z])/g, 'O').replace(/(?<=[A-Za-z])[1|](?=[A-Za-z])/g, 'I').replace(/(?<=[A-Za-z])5(?=[A-Za-z])/g, 'S');
    t = t.replace(/[^A-Za-z.'\-\s]/g, ' ').replace(/\s+/g, ' ').trim();
    t = t.replace(/^[.'\-\s]+|[\-'\s]+$/g, '').trim();
    if (!t) return '';
    return t.split(' ').filter((w) => w.replace(/[.'\-]/g, '').length > 0).map((w) => {
      const base = w.replace(/\./g, '').toLowerCase();
      if (SMALL.has(base)) return base.charAt(0).toUpperCase() + base.slice(1) + '.';
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    }).join(' ');
  }

  /* ---------- dates ---------- */
  const EN_MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const BN_MONTHS = [
    ['জানুয়ারি', 'জানুয়ারী', 'জানুয়ারি'], ['ফেব্রুয়ারি', 'ফেব্রুয়ারী'], ['মার্চ'], ['এপ্রিল'], ['মে'], ['জুন'],
    ['জুলাই'], ['আগস্ট', 'আগষ্ট'], ['সেপ্টেম্বর', 'সেপ্টেম্বার'], ['অক্টোবর'], ['নভেম্বর'], ['ডিসেম্বর']
  ];

  const pad = (n) => String(n).padStart(2, '0');
  function validDate(d, m, y) {
    if (!(y >= 1900 && y <= new Date().getFullYear() && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return false;
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d && dt <= new Date();
  }

  function parseDate(text) {
    const t = normalizeText(text);
    let m;
    if ((m = t.match(/(\d{1,2})\s*[\/.\-\s]\s*(\d{1,2})\s*[\/.\-\s]\s*(\d{4})/))) {
      const d = +m[1], mo = +m[2], y = +m[3];
      if (validDate(d, mo, y)) return `${pad(d)}/${pad(mo)}/${y}`;
    }
    if ((m = t.match(/(\d{1,2})\s*[,.\-]?\s*([A-Za-z]{3,9})\.?\s*[,.\-]?\s*(\d{4})/))) {
      const mo = EN_MONTHS[m[2].slice(0, 3).toLowerCase()];
      if (mo && validDate(+m[1], mo, +m[3])) return `${pad(+m[1])}/${pad(mo)}/${m[3]}`;
    }
    for (let i = 0; i < 12; i++) {
      for (const name of BN_MONTHS[i]) {
        const re = new RegExp('(\\d{1,2})\\s*[,.\\-]?\\s*' + name + '\\s*[,.\\-]?\\s*(\\d{4})');
        if ((m = t.match(re)) && validDate(+m[1], i + 1, +m[2])) return `${pad(+m[1])}/${pad(i + 1)}/${m[2]}`;
      }
    }
    if ((m = t.match(/(\d{4})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{1,2})/))) {
      if (validDate(+m[3], +m[2], +m[1])) return `${pad(+m[3])}/${pad(+m[2])}/${m[1]}`;
    }
    return '';
  }

  /* ---------- ID numbers ---------- */
  function cleanId(s) {
    const t = normalizeText(s);
    const m = t.match(/[\dOoIl|SBDZ][\dOoIl|SBDZ\s-]{7,24}[\dOoIl|SBDZ]/);
    if (!m) return '';
    const fixed = fixDigitToken(m[0]).replace(/[^\d]/g, '');
    return fixed;
  }

  function findIdAnywhere(text, docType) {
    const t = normalizeText(text);
    const cands = (t.match(/[\dOoIl|SBDZ](?:[\dOoIl|SBDZ]|[ -](?=[\dOoIl|SBDZ])){8,24}/g) || [])
      .map((c) => fixDigitToken(c).replace(/[^\d]/g, ''))
      .filter((d) => [10, 13, 17].includes(d.length));
    if (!cands.length) return '';
    const pref = docType === 'birth' ? [17, 13, 10] : [10, 17, 13];
    for (const len of pref) { const hit = cands.find((c) => c.length === len); if (hit) return hit; }
    return cands[0];
  }

  /* ---------- label classification ---------- */
  const LABELS = {
    dob: /Date\s*of\s*Birth|Birth\s*Date|\bDOB\b|জন্ম\s*তারিখ|জন্মতারিখ/i,
    id: /\bNID\b|ID\s*NO|National\s*ID\s*No|Registration\s*(?:No|Number)|জাতীয়\s*পরিচয়\s*পত্র\s*(?:নং|নম্বর)|নিবন্ধন\s*(?:নং|নম্বর)|পরিচয়\s*(?:নং|নম্বর)/i,
    father: /পিতা|Father/i,
    mother: /মাতা|Mother/i,
    spouse: /স্বামী|স্ত্রী|Husband|Spouse|Wife/i,
    name: /নাম|\bName\b/i
  };
  const LABEL_STRIP = /^(?:\s*(?:পিতার|মাতার|স্বামীর|স্ত্রীর|পিতা|মাতা|স্বামী|স্ত্রী|নাম|Father'?s?|Mother'?s?|Husband'?s?|Spouse'?s?|Wife'?s?|Name|Date\s*of\s*Birth|Birth\s*Date|DOB|জন্ম\s*তারিখ|জন্মতারিখ|National\s*ID\s*No\.?|ID\s*NO\.?|NID\s*(?:No\.?)?|Birth\s*Registration\s*(?:Number|No\.?)|Registration\s*(?:Number|No\.?)|জন্ম\s*নিবন্ধন\s*(?:নম্বর|নং)|জাতীয়\s*পরিচয়\s*পত্র\s*(?:নম্বর|নং)|নিবন্ধন\s*(?:নম্বর|নং)|নম্বর|নং)(?=[\s:：./|\-–;]|$)[\s:：./|\-–;]*)+/i;

  function classify(line) {
    const head = line.slice(0, 34);
    for (const key of ['dob', 'id', 'father', 'mother', 'spouse', 'name']) {
      if (LABELS[key].test(head)) return key;
    }
    return null;
  }

  function detectDocType(text, hint) {
    if (hint === 'nid' || hint === 'birth') return hint;
    if (/Birth\s*Registration|জন্ম\s*নিবন্ধন|জন্মনিবন্ধন|Registrar/i.test(text)) return 'birth';
    if (/National\s*ID|জাতীয়\s*পরিচয়|NID|ID\s*NO/i.test(text)) return 'nid';
    return 'nid';
  }

  /* ---------- main parse ---------- */
  function parse(rawText, opts) {
    opts = opts || {};
    const text = normalizeText(rawText);
    const lines = text.split('\n').map((l) => l.trim()).filter((l) => l.length > 1);
    const docType = detectDocType(text, opts.docType);

    const f = { nameBn: '', nameEn: '', fatherBn: '', fatherEn: '', motherBn: '', motherEn: '', spouseBn: '', spouseEn: '', idNo: '', dob: '' };
    const auto = {};

    for (let i = 0; i < lines.length; i++) {
      const key = classify(lines[i]);
      if (!key) continue;
      let value = lines[i].replace(LABEL_STRIP, '').trim();
      let consumedNext = false;
      if ((key === 'dob' || key === 'id') ? !/\d/.test(value) : value.length < 2) {
        const nxt = lines[i + 1];
        if (nxt && !classify(nxt)) { value = nxt.replace(LABEL_STRIP, '').trim(); consumedNext = true; }
      }
      if (key === 'dob') { const d = parseDate(value); if (d && !f.dob) f.dob = d; }
      else if (key === 'id') { const id = cleanId(value); if (id.length >= 10 && !f.idNo) f.idNo = id; }
      else {
        const bn = cleanBn(value);
        const en = cleanEn(value);
        if (bn.length >= 2 && !f[key + 'Bn']) f[key + 'Bn'] = bn;
        if (en.length >= 2 && !f[key + 'En']) f[key + 'En'] = en;
      }
      if (consumedNext) i++;
    }

    if (!f.dob) f.dob = parseDate(text);
    if (!f.idNo) f.idNo = findIdAnywhere(text, docType);

    // Fallback: build English names from Bangla when the card has no English line.
    for (const k of ['name', 'father', 'mother', 'spouse']) {
      if (f[k + 'Bn'] && !f[k + 'En']) { f[k + 'En'] = transliterateBn(f[k + 'Bn']); auto[k + 'En'] = true; }
    }

    return { docType, fields: f, auto, warnings: validate(f, docType, auto) };
  }

  /* ---------- validation ---------- */
  function validate(f, docType, auto) {
    const w = {};
    const id = f.idNo || '';
    if (!id) w.idNo = 'Not found. Retake the photo or type it in.';
    else if (![10, 13, 17].includes(id.length)) w.idNo = `Has ${id.length} digits. Expected 10, 13 or 17. Check each digit.`;
    else if (docType === 'birth' && id.length !== 17) w.idNo = `Birth registration numbers have 17 digits. This has ${id.length}.`;
    else if (id.length === 17 && f.dob) {
      const y = f.dob.slice(6);
      if (id.slice(0, 4) !== y) w.idNo = `First 4 digits (${id.slice(0, 4)}) do not match the birth year (${y}). One of them may be misread.`;
    }
    if (!f.dob) w.dob = 'Not found. Enter it as DD/MM/YYYY.';
    else if (!/^\d{2}\/\d{2}\/\d{4}$/.test(f.dob) || !parseDate(f.dob)) w.dob = 'Not a valid date. Use DD/MM/YYYY.';
    if (!f.nameBn && !f.nameEn) w.nameEn = 'Name not found. Retake the photo or type it in.';
    for (const k of Object.keys(auto)) if (auto[k] && f[k]) w[k] = 'Generated from the Bangla spelling. Check it.';
    return w;
  }

  const api = { parse, parseDate, cleanBn, cleanEn, cleanId, transliterateBn, validate, toEnDigits, normalizeText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DocParser = api;
})(typeof self !== 'undefined' ? self : this);
