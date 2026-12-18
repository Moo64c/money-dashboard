// Made-up statement in the same layout as a real Leumi export. Goes through the normal import.
const serial = t => t / 864e5 + 25569;

export function demoSheet(end = Date.UTC(2026, 11, 17), months = 36) {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = a => a[Math.floor(rnd() * a.length)];
  const between = (a, b) => Math.round((a + rnd() * (b - a)) * 100) / 100;
  const e = new Date(end), tx = [];
  const add = (mo, d, amount, desc, info = '', note = '') => {
    const last = new Date(Date.UTC(e.getUTCFullYear(), e.getUTCMonth() - mo + 1, 0)).getUTCDate();
    const t = Date.UTC(e.getUTCFullYear(), e.getUTCMonth() - mo, Math.min(d, last));
    if (t <= end) tx.push({ t, amount: Math.round(amount * 100) / 100, desc, info, note });
  };
  const shops = [
    [7, ['שופרסל דיל ת"א', 'SHUFERSAL ONLINE', 'שופרסל שלי 0412', 'רמי לוי שיווק השקמה', 'טיב טעם רשתות', 'AM:PM דיזנגוף', 'ירקניה בשכונה'], 35, 620],
    [8, ['WOLT', 'וולט', 'ארומה אספרסו בר', 'מסעדת הים', 'קפה גרג', 'CAFE NOIR TLV', 'CAFE NOIR', 'מקדונלדס'], 22, 260],
    [3, ['פז יילו', 'דלק מנטה', 'פנגו', 'PANGO', 'GETT', 'רכבת ישראל'], 12, 340],
    [2, ['AMZN MKTP DE', 'ALIEXPRESS', 'KSP מחשבים', 'זארה', 'איקאה נתניה', 'צומת ספרים', 'TERMINAL X'], 40, 780],
    [1, ['סופר פארם 221', 'SUPER-PHARM', 'מרפאת שיניים ד"ר לב'], 30, 420],
    [1, ['סינמה סיטי', 'STEAM GAMES', 'פרחי רונית', 'גלריה 14', 'KIOSK ZENTRAL BERLIN'], 25, 240],
  ];
  for (let i = months - 1; i >= 0; i--) {
    const age = months - 1 - i, cal = ((e.getUTCMonth() - i) % 12 + 12) % 12;
    add(i, 1, age < 14 ? -4900 : -5400, 'הוראת קבע', `העברה ל: ישראלה ישראלי 12-345-XXXX תאריך סיום: 31.12.2030${rnd() < 0.6 ? ' שכר דירה' : ''}`);
    add(i, 9, age < 18 ? 16800 : 18950, rnd() < 0.5 ? 'אקמה שיווק והפ-י' : 'אקמה שיווק והפצה', 'העברה מאת: אקמה שיווק והפצה 98-765-XXXX משכורת');
    add(i, 10, 340, 'ביטוח לאומי-י', 'קצבת ילדים');
    add(i, 2, -between(190, 210) - (cal > 5 && cal < 9 ? 240 : 0), 'חברת החשמל לישראל', '', 'הוראת קבע');
    if (cal % 2 === 0) { add(i, 12, -612.4, 'עיריית תל אביב', 'ארנונה דו חודשי'); add(i, 15, -between(120, 190), 'מי אביבים', 'חשבון מים'); }
    add(i, 5, -99.9, 'פרטנר תקשורת', 'הו"ק'); add(i, 6, -119, 'בזק בינלאומי');
    add(i, 11, age < 20 ? -54.9 : -69.9, 'NETFLIX.COM'); add(i, 14, -19.9, 'SPOTIFY P2C41A'); if (age > 22) add(i, 20, -between(72, 78), 'OPENAI *CHATGPT');
    if (age < 27) add(i, 3, -239, 'הולמס פלייס');
    if (age === 14) add(i, 4, -20000, 'הפקדה לפקדון'); if (age === 26) add(i, 4, 20410, 'פירעון פקדון', 'קרן וריבית');
    add(i, 4, -318, 'הראל ביטוח', 'ביטוח רכב'); add(i, 8, -1450, 'גן ילדים השמש'); add(i, 10, -1500, 'הפקדה לחסכון');
    add(i, 1, -14.9, 'עמלת פעולה בערוץ ישיר'); if (age > 6 && age < 31) add(i, 16, -874.2, 'החזר הלוואה');
    for (let n = Math.floor(rnd() * 3); n > 0; n--) add(i, 1 + Math.floor(rnd() * 28), -pick([200, 300, 400, 500]), 'משיכה מכספומט', 'סניף 800');
    for (let n = Math.floor(rnd() * 3); n > 0; n--) add(i, 1 + Math.floor(rnd() * 28), -between(40, 420), 'העברה בביט', `העברה ל: ${pick(['נועה ברק', 'אורי לוין', 'הראל כהן'])} 12-345-XXXX`);
    if (rnd() < 0.2) add(i, 18, between(60, 300), 'זיכוי AMZN MKTP DE');
    if (cal === 7) { add(i, 3, -between(2800, 4200), 'אל על נתיבי אויר'); add(i, 14, -between(1900, 3600), 'BOOKING.COM'); add(i, 17, -between(60, 140), 'RISTORANTE DA LUIGI ROMA'); add(i, 18, -between(40, 90), 'スターバックス 渋谷店'); }
    if (cal === 2) add(i, 22, -1890, 'אגרת רישוי רכב');
    for (const [n, names, lo, hi] of shops) for (let k = Math.round(n * (0.7 + rnd() * 0.6) * (names[0] === 'WOLT' ? 1 + age / 50 : 1)); k > 0; k--) add(i, 1 + Math.floor(rnd() * 31), -(lo + (hi - lo) * rnd() ** 2.2), pick(names));
  }
  add(9, 21, -6480, 'KSP מחשבים', 'מחשב נייד');
  tx.sort((a, b) => a.t - b.t);
  let bal = 12000;
  for (const x of tx) x.bal = bal = Math.round((bal + x.amount) * 100) / 100;
  tx.reverse();
  const blank = Array(9).fill('');
  return {
    name: 'demo',
    rows: [blank, ['בנק לאומי | תנועות בחשבון'], ['מס` חשבון: XXXXX'], blank, ['יתרה', 'מסגרת האשראי', 'תאריך נכונות'], [bal, '\u200e₪ 7,500.00', serial(end)], blank, ['* פירוט הפעולות להיום אינו סופי'], blank,
      ['תאריך', 'תאריך ערך', 'תיאור', 'אסמכתה', 'חובה', 'זכות', 'יתרה בש"ח', 'הערה', 'מידע נוסף'],
      ...tx.map((x, i) => [serial(x.t), serial(x.t), x.desc, String(70000 + i * 13), x.amount < 0 ? -x.amount : '', x.amount > 0 ? x.amount : '', x.bal, x.note, x.info])],
  };
}
