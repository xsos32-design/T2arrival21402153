/**
 * 桃機到站 2153/2140 — 靜態頁產生器
 * 檔案作者：小韋
 *
 * 由 GitHub Actions 定時執行：去桃機 API 抓資料，算好、排好、上好色，
 * 直接產生一堆「純 HTML、零 JavaScript」的檔案到 dist/。
 *
 * Apple Watch 打不開原本那版，是因為手錶不讓網頁去跟別的網域要資料。
 * 這裡把「要資料」這件事整個搬到 GitHub 的機器上做，手錶只負責顯示文字。
 */

import { mkdir, writeFile, copyFile, access, readFile, readdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/* 資料來源：桃園國際機場「開放資料平台」即時航班資料集（服務代碼 114002）
   政府資料開放平臺登錄的官方來源，跟桃機官網看板同一份資料、每 5 分鐘更新。
   關鍵是它在 odp 這台獨立主機，不像 www 那台會擋機房 IP。 */
const ODP = 'https://odp.taoyuan-airport.com/dataset/2025102001?format=json';
/* ── TDX 流量：只拿用得到的，不要整包搬回來 ────────────────────────────
   2026-10 的教訓：排程從「4～5 小時一次」改成「5 分鐘一次」之後，
   每天呼叫從 113 次衝到 870 次、傳輸量 46MB/天，直接把免費額度打爆。
   同樣一份資料，加上日期篩選＋濾掉貨機＋只取用得到的欄位：
     到站 732KB → 382KB（省 48%）　出境 751KB → 150KB（省 80%）
   （實測數字，不是估的） */
const ARR_SEL = 'FlightDate,AirlineID,FlightNumber,DepartureAirportID,Terminal,Gate,'
              + 'ScheduleArrivalTime,ActualArrivalTime,EstimatedArrivalTime,ArrivalRemark';
const DEP_SEL = 'FlightDate,AirlineID,ArrivalAirportID,'
              + 'ScheduleDepartureTime,ActualDepartureTime,EstimatedDepartureTime';
const TDX_BASE = 'https://tdx.transportdata.tw/api/basic/v2/Air/FIDS/Airport/';
function tdxURL(dir, filter, select) {
  return TDX_BASE + dir + '/TPE?%24format=JSON'
       + '&%24filter=' + encodeURIComponent(filter)
       + '&%24select=' + encodeURIComponent(select);
}
const TDX_AIRPORT = 'https://tdx.transportdata.tw/api/basic/v2/Air/Airport?%24format=JSON';
const TOKEN_URL   = 'https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token';
const TDX_ID      = process.env.TDX_ID || '';
const TDX_SECRET  = process.env.TDX_SECRET || '';

const OUT = 'dist';

/* ★ 要改分點別登機門，只改這兩行 ★
   注意：C5-C10 這種範圍會把 C5R 一起包進去，所以 2153 要寫成 'C5, C6-C10' */
const SPEC_2153 = 'B6, C5, C6-C10';
const SPEC_2140 = 'C1-C4, C5R, B7-B9';

/* ---------- 登機門排序基準 ---------- */
const GATE_ORDER = (() => {
  const o = [];
  for (let i = 1; i <= 10; i++) o.push('A' + i);
  ['B1','B1R','B2','B3','B4','B5','B6','B7','B8','B9'].forEach(g => o.push(g));
  ['C1','C2','C3','C4','C5','C5R','C6','C7','C8','C9','C10'].forEach(g => o.push(g));
  const d = ['D1','D2','D3','D4','D5','D5R'];
  for (let i = 6; i <= 18; i++) d.push('D' + i);
  d.forEach(g => o.push(g));
  return o;
})();

function expandSpec(spec) {
  const set = new Set();
  for (const raw of spec.split(/[,，、]/)) {
    const part = raw.trim().toUpperCase();
    if (!part) continue;
    const m = part.match(/^([A-D]\d+R?)\s*[-–—~]\s*([A-D]\d+R?)$/);
    if (m) {
      const a = GATE_ORDER.indexOf(m[1]), b = GATE_ORDER.indexOf(m[2]);
      if (a >= 0 && b >= 0)
        for (let i = Math.min(a, b); i <= Math.max(a, b); i++) set.add(GATE_ORDER[i]);
    } else set.add(part);
  }
  return set;
}
const G53 = expandSpec(SPEC_2153);
const G40 = expandSpec(SPEC_2140);

/* ---------- 小工具 ---------- */
const pad   = n => String(n).padStart(2, '0');
const hhmm  = t => String(t || '').slice(0, 5);
const toMin = t => { const p = hhmm(t).split(':'); return (+p[0]) * 60 + (+p[1]); };
const esc   = s => String(s ?? '').replace(/[&<>"]/g,
  c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[c]));

/* 台北時間（Actions runner 跑 UTC，台灣固定 +8，沒有日光節約問題） */
const buildEpoch = Date.now();          // 產生這份靜態頁的真實時刻（給頁面算「幾分鐘前」用）
const nowTPE = new Date(Date.now() + 8 * 3600 * 1000);
const H = nowTPE.getUTCHours(), M = nowTPE.getUTCMinutes();
const nowMin = H * 60 + M;
const stamp  = pad(H) + ':' + pad(M);
const todayISO = nowTPE.getUTCFullYear() + '-' + pad(nowTPE.getUTCMonth() + 1) + '-' + pad(nowTPE.getUTCDate());
const today  = todayISO.replace(/-/g, '/');
const _tm    = new Date(nowTPE.getTime() + 86400000);
const tomorrowISO = _tm.getUTCFullYear() + '-' + pad(_tm.getUTCMonth() + 1) + '-' + pad(_tm.getUTCDate());
const todayLabel = (nowTPE.getUTCMonth() + 1) + '/' + nowTPE.getUTCDate();

/* ── 省流量：不是每一輪都要做全套 ──────────────────────────────────
   HOURLY：每小時的第一輪（分鐘 < 5）才抓出境班表和機場中文名。
   QUIET ：02:00–13:00 看板本來就不顯示 06:00–13:30 的班機，
           這段時間沒人看，每五分鐘重建純粹是浪費額度 → 改成一小時一次。
   FORCE ：推程式碼上來的那一次一定要重建，不然改了看不到。 */
const FORCE  = process.env.FORCE_BUILD === '1';
/* 整點那一輪：抓完整的（今天＋明天、出境班表、機場中文名） */
const HOURLY = FORCE || M < 5;
/* 離峰：02:00–13:00。看板本來就不顯示 06:00–13:30，這段沒人看 */
const QUIET  = (H >= 2 && H < 13);
/* 忙碌時段每 10 分鐘更新一次到站（匿名查詢不吃帳號點數，可以抓得比以前密）。
   快照越新，手錶就越不需要自己去連 TDX——429 就是這樣避開的。 */
const TENMIN = !QUIET && (M % 10) < 5;
/* 10/29：外部定時器其實每 5 分鐘準時叫一次，之前是這裡故意跳過。
   改成忙碌時段（13:00–02:00）每 5 分鐘、離峰每 10 分鐘都更新 —— 抓 TDX 先用匿名（不吃點數），金鑰留給手錶中繼 */
const EVERY5 = !QUIET;
const QUIET10 = QUIET && (M % 10) < 5;
/* 其餘全部跳過：不抓資料、不部署，線上維持上一份 */
const SKIP   = !FORCE && !HOURLY && !TENMIN && !EVERY5 && !QUIET10;

/* TDX 會把共掛班號（同一架飛機、多個航空公司班號）拆成好幾筆。
   對現場作業來說那是同一班，所以依「時間＋登機門＋航廈＋出發地」合併成一列。 */
function mergeCodeshare(list) {
  const map = new Map();
  for (const f of list) {
    const key = f.ODate + '|' + f.OTime + '|' + f.Gate + '|' + f.BNO + '|' + f.CityName;
    if (!map.has(key)) { map.set(key, f); continue; }
    const m = map.get(key);
    if (!m.RTime && f.RTime) { m.RTime = f.RTime; m.RDate = f.RDate; }
    if (!m.Memo && f.Memo) m.Memo = f.Memo;
  }
  return [...map.values()];
}

/* ---------- TDX（主要來源，用你設定的免費金鑰）---------- */
/* TDX 的 FIDS 允許不帶金鑰的匿名查詢（額度較小）。金鑰掛掉時至少還有這條路，
   不然來源全倒，排程還是會準時產出一份 0 班的空快照。 */
/* 2026-10-08 實測：不帶 User-Agent 的匿名查詢一律回 401（Node 預設的 UA 被擋），
   帶上一般瀏覽器的 User-Agent 就 200，而且整包 671 班、197KB 都拿得回來。
   匿名不吃你帳號的點數，所以金鑰停權期間整個看板照樣能更新。 */
const TDX_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
             + '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
function tdxHeaders(auth) {
  const h = { Accept: 'application/json', 'User-Agent': TDX_UA };
  if (auth) h.Authorization = auth;
  return h;
}

async function tdxAuth() {
  if (!TDX_ID || !TDX_SECRET) throw new Error('沒有設定 TDX_ID / TDX_SECRET');
  const r = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': TDX_UA },
    body: new URLSearchParams({
      grant_type: 'client_credentials', client_id: TDX_ID, client_secret: TDX_SECRET })
  });
  if (!r.ok) throw new Error('TDX 認證失敗 ' + r.status + '（金鑰可能填錯）');
  return 'Bearer ' + (await r.json()).access_token;
}

let NAMES_CACHE = null;
async function tdxNames(auth) {
  /* 2026-10-10 修正：以前只有整點那一輪才抓機場中文名，其餘每 10 分鐘那幾輪
     產出的 meta.json 是 0 個城市名，手錶就只剩 HKG、AOJ 這種代碼。
     匿名查詢不吃點數，每一輪都抓（約 80KB）；抓不到就沿用線上那份 meta.json。 */
  if (NAMES_CACHE) return NAMES_CACHE;
  const fallback = async () => {
    try {
      const r = await fetch('https://xsos32-design.github.io/T2arrival21402153/meta.json?cb=' + Date.now());
      const j = r.ok ? await r.json() : null;
      if (j && j.n && Object.keys(j.n).length) { NAMES_CACHE = j.n; return j.n; }
    } catch {}
    return {};
  };
  try {
    const r = await fetch(TDX_AIRPORT, { headers: tdxHeaders(auth) });
    if (!r.ok) return await fallback();
    const m = {};
    for (const a of await r.json()) {
      /* 優先用城市名（曼谷），沒有才退回機場名去掉「國際機場」（蘇萬那普） */
      const c = a.AirportCityName && a.AirportCityName.Zh_tw;
      const n = a.AirportName && a.AirportName.Zh_tw;
      const v = c || (n ? (n.replace(/國際機場$|機場$/, '') || n) : '');
      if (a.AirportID && v) m[a.AirportID] = v;
    }
    if (!Object.keys(m).length) return await fallback();
    NAMES_CACHE = m;
    return m;
  } catch { return await fallback(); }
}

function fromTDX(f, nameOf) {
  const hm = s => (String(s || '').split('T')[1] || '').slice(0, 5);
  const dt = s => String(s || '').split('T')[0].replace(/-/g, '/');
  const sch = f.ScheduleArrivalTime || '';
  const act = f.ActualArrivalTime || f.EstimatedArrivalTime || '';
  const rm  = f.ArrivalRemark || '';
  let memo = '';
  if (/取消|CANCEL/i.test(rm))                        memo = '取消';
  else if (/已到|ARRIVED|LANDED/i.test(rm))           memo = '已到';
  else if (/延誤|延遲|DELAY/i.test(rm))               memo = '延遲';
  else if (/時間更改|變更|SCHEDULE CHANGE/i.test(rm)) memo = '時間更改';
  else if (/準時|ON TIME/i.test(rm))                  memo = '準時';
  const schHM = hm(sch), actHM = hm(act);
  return {
    BNO: String(f.Terminal || ''),
    Dep: String(f.DepartureAirportID || ''),
    Gate: String(f.Gate || '').trim(),
    ODate: dt(sch), OTime: schHM ? schHM + ':00' : '',
    RDate: dt(act),
    RTime: (actHM && (actHM !== schHM || memo)) ? actHM + ':00' : '',
    CityName: nameOf(f.DepartureAirportID),
    flightCode: String(f.AirlineID || '') + String(f.FlightNumber || ''),
    Memo: memo, CurrentStatus: '',
  };
}

/* 把開放資料平台的中文欄位轉成本程式內部用的格式 */
function fromODP(f) {
  const day  = s => String(s || '').slice(0, 10).replace(/-/g, '/');
  const hm   = s => String(s || '').slice(0, 5);
  const sch  = hm(f['表訂時間']);
  const est  = hm(f['預計時間']);
  const memo = String(f['備註'] || '').trim();
  const cur  = String(f['航班動態中文'] || '').trim();
  /* 沒有任何異動時，預計時間會等於表訂時間 —— 視為「尚無實際時間」，
     維持原本的白字「表定」顯示，才不會整排都變綠色 */
  const hasReal = est && (est !== sch || memo || cur);
  return {
    BNO: String(f['航廈'] || '').replace('T', ''),
    Gate: String(f['機門'] || '').trim(),
    ODate: day(f['表訂日期']), OTime: sch ? sch + ':00' : '',
    RDate: day(f['預計日期']), RTime: hasReal ? est + ':00' : '',
    CityName: String(f['往來地點中文'] || f['往來地點'] || '').trim(),
    flightCode: String(f['航空公司代碼'] || '').trim() + String(f['班次'] || '').trim(),
    Memo: memo, CurrentStatus: cur,
  };
}

/* 轉機客推估：長榮/華航/星宇的東南亞晚班、清晨歐美班 → 轉機多 */
const TXHUB = new Set(['BR','CI','JX']);
const TXSEA = new Set(['BKK','DMK','SIN','KUL','PEN','CGK','DPS','MNL','CEB','CRK','SGN','HAN','DAD','PNH','REP','KTI','RGN','VTE']);
const TXFAR = new Set(['LAX','SFO','SEA','JFK','EWR','ORD','DFW','IAH','IAD','BOS','ATL','MSP','ONT','YVR','YYZ',
  'CDG','AMS','LHR','FRA','MXP','VIE','MUC','PRG','BCN','IST']);
function txOf(f) {
  const al = String(f.flightCode || '').slice(0, 2).toUpperCase();
  if (!TXHUB.has(al)) return false;
  const dep = String(f.Dep || '').toUpperCase();
  const t = hhmm(f.RTime) || hhmm(f.OTime);
  if (TXSEA.has(dep) && t >= '16:00') return true;
  if (TXFAR.has(dep) && t <= '09:00') return true;
  return false;
}

/* ── 轉機客推估：拿當天「出境班表」回推轉機波段 ──────────────────
   一班到站落地後 50 分–4 小時之間，同航空／同集團／同聯盟有幾班飛出去，
   班次越密，這班就越可能是替後面那批出境班機載客的。抓不到出境班表
   就退回舊的時段判斷。推估值，不是航空公司的真實轉機人數。 */
let DEPS = [];
const ALGRP = { CI:'CI', AE:'CI', BR:'BR', B7:'BR' };
const SKY  = new Set(['CI','AE','KE','MU','CZ','DL','AF','KL','VN','GA','MF','SU','AM','KQ','RO','SV','UX','VS','ME','OK']);
const STAR = new Set(['BR','B7','NH','SQ','TG','UA','AC','LH','OS','LX','SK','TK','OZ','CA','SA','NZ','ET','MS','AI','ZH','TP','LO','AV','CM','BC','JU']);
const ONEW = new Set(['CX','JL','QF','AA','BA','MH','QR','AY','IB','RJ','S7','UL','AT','KA']);
const alliOf = a => SKY.has(a) ? 'S' : (STAR.has(a) ? '*' : (ONEW.has(a) ? '1' : ''));
function txRatio(f) {
  const al = String(f.flightCode || '').slice(0, 2).toUpperCase();
  const dep = String(f.Dep || '').toUpperCase();
  if (typeof f.tx === 'number') return f.tx;          /* 已經算好（快照帶過來的） */
  if (!DEPS.length) return txOf(f) ? 0.25 : 0;
  const t = toMin(hhmm(f.RTime) || hhmm(f.OTime));
  if (isNaN(t)) return 0;
  const g = ALGRP[al] || al, my = alliOf(al);
  let w = 0;
  for (const x of DEPS) {
    let dt = x.t - t; if (dt < 0) dt += 1440;
    if (dt < 50 || dt > 240) continue;   /* 不到 50 分鐘轉不了，超過 4 小時多半不是同一批 */
    if (x.c && x.c === dep) continue;    /* 不會有人原路飛回去 */
    if (x.a === al) w += 1;
    else if ((ALGRP[x.a] || x.a) === g) w += 0.8;
    else if (my && alliOf(x.a) === my) w += 0.45;
    else w += 0.08;                      /* 跨聯盟聯運很少，權重給很低 */
  }
  if (LCC.has(al)) w *= 0.3;             /* 廉航幾乎不做聯運，客人多半就是到台灣 */
  return Math.min(0.55, w * 0.02);
}

/* 圖示：Lucide（ISC 授權）內嵌成 sprite，一次定義到處引用，不連外站 */
const IC = n => `<svg class="ic" viewBox="0 0 24 24"><use href="#i-${n}"/></svg>`;
const SPRITE = `<svg class="sprite" aria-hidden="true"><defs>
<g id="i-land"><path d="M2 22h20"/><path d="M3.77 10.77 2 9l2-4.5 1.1.55c.55.28.9.84.9 1.45s.35 1.17.9 1.45L8 8.5l3-6 1.05.53a2 2 0 0 1 1.09 1.52l.72 5.4a2 2 0 0 0 1.09 1.52l4.4 2.2c.42.22.78.55 1.01.96l.6 1.03c.49.88-.06 1.98-1.06 2.1l-1.18.15c-.47.06-.95-.02-1.37-.24L4.29 11.15a2 2 0 0 1-.52-.38Z"/></g>
<g id="i-timer"><path d="M10 2h4"/><path d="m12 14 3-3"/><circle cx="12" cy="14" r="8"/></g>
<g id="i-refresh"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></g>
<g id="i-hide"><path d="M10.7 5.1a10.7 10.7 0 0 1 11.2 6.6 1 1 0 0 1 0 .7 10.7 10.7 0 0 1-1.4 2.5"/><path d="M14.1 14.2a3 3 0 0 1-4.3-4.3"/><path d="M17.5 17.5A10.8 10.8 0 0 1 2.1 12.3a1 1 0 0 1 0-.7 10.8 10.8 0 0 1 4.4-5.1"/><path d="m2 2 20 20"/></g>
<g id="i-show"><path d="M2.1 12.3a1 1 0 0 1 0-.7 10.8 10.8 0 0 1 19.8 0 1 1 0 0 1 0 .7 10.8 10.8 0 0 1-19.8 0"/><circle cx="12" cy="12" r="3"/></g>
<g id="i-clock"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></g>
<g id="i-up"><path d="m5 12 7-7 7 7"/><path d="M12 19V5"/></g>
<g id="i-alert"><path d="m21.7 18-8-14a2 2 0 0 0-3.5 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></g>
<g id="i-users"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><path d="M16 3.1a4 4 0 0 1 0 7.8"/><path d="M22 21v-2a4 4 0 0 0-3-3.9"/><circle cx="9" cy="7" r="4"/></g>
<g id="i-unlock"><rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></g>
<g id="i-lock"><rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></g>
</defs></svg>`;

/* 不用跑的班機：已經落地的，還有取消的（根本不會來） */
function noGo(f) { return !!statusOf(f).done || /取消/.test(String(f.Memo || '')); }
function statusOf(f) {
  const clean = s => String(s || '').replace(/[\s.．、,]+$/, '').replace(/\s+/g, ' ').trim();
  const memo = clean(f.Memo), cur = clean(f.CurrentStatus);
  /* cur 是桃機原始資料才有的即時動態（地面滑行／抵達機坪），TDX 沒有這欄，
     所以手錶版通常只會落在 memo 那幾種。 */
  if (/取消/.test(memo))            return { txt: '取消',     cls: 'bad',  done: false };
  if (/抵達機坪/.test(cur))         return { txt: '抵達機坪', cls: 'ok',   done: true  };
  if (/滑行/.test(cur))             return { txt: '滑行中',   cls: 'ok',   done: true  };
  if (/降落/.test(cur))             return { txt: '降落',     cls: 'ok',   done: true  };
  if (/已到/.test(memo) || cur)     return { txt: '已到',     cls: 'ok',   done: true  };
  if (/延遲|延誤/.test(memo))       return { txt: '延遲',     cls: 'warn', done: false };
  /* 「時間變更」看不出是好是壞，直接講比表定早還是晚 */
  if (/變更|更改/.test(memo)) {
    const dm = (hhmm(f.RTime) && hhmm(f.OTime)) ? (toMin(f.RTime) - toMin(f.OTime) + (isNextDay(f) ? 1440 : 0)) : 0;
    return { txt: dm < 0 ? '提早' : (dm > 0 ? '延遲' : '時間更新'), cls: dm < 0 ? 'early' : 'warn', done: false };
  }
  if (/準時/.test(memo))            return { txt: '準時',     cls: 'info', done: false };
  return { txt: '預計', cls: 'none', done: false };
}


/* 四種分類：
   40 = 第二航廈、登機門屬 2140
   53 = 第二航廈、登機門屬 2153
   t1 = YA：入境登機口 A、D
   t2 = YB：入境登機口 B、C（2140／2153 的門先算）  （10/19 從「其他一航／其他二航」改） */
/* ── 出發國家對照（IATA 機場代碼 → 國家）＋ 航班號碼補滿四碼 ── */
const CTRY = (() => { const o = {};
  for (const kv of 'ADL:澳洲,AKJ:日本,AKL:紐西蘭,AMD:印度,AMM:約旦,AMS:荷蘭,ANC:美國,AOJ:日本,ARN:瑞典,ASJ:日本,ATH:希臘,ATL:美國,AUH:阿聯,AUS:美國,AXT:日本,BAH:巴林,BCN:西班牙,BER:德國,BKI:馬來西亞,BKK:泰國,BLQ:義大利,BLR:印度,BNA:美國,BNE:澳洲,BOM:印度,BOS:美國,BRU:比利時,BTH:印尼,BUD:匈牙利,BWN:汶萊,BXU:菲律賓,CAI:埃及,CAN:中國,CBR:澳洲,CCU:印度,CDG:法國,CEB:菲律賓,CGK:印尼,CGO:中國,CGP:孟加拉,CGQ:中國,CHC:紐西蘭,CJJ:韓國,CJU:韓國,CKG:中國,CLT:美國,CMB:斯里蘭卡,CNS:澳洲,CNX:泰國,COK:印度,CPH:丹麥,CPT:南非,CRK:菲律賓,CSX:中國,CTS:日本,CTU:中國,CXR:越南,CYI:台灣,CZX:中國,DAC:孟加拉,DAD:越南,DEL:印度,DEN:美國,DFW:美國,DLC:中國,DMK:泰國,DOH:卡達,DPS:印尼,DRW:澳洲,DTW:美國,DUB:愛爾蘭,DUS:德國,DVO:菲律賓,DXB:阿聯,EDI:英國,EWR:美國,EZE:阿根廷,FCO:義大利,FKS:日本,FOC:中國,FRA:德國,FSZ:日本,FUK:日本,GAJ:日本,GES:菲律賓,GMP:韓國,GRU:巴西,GUM:關島,GUM2:美國,GVA:瑞士,HAC:日本,HAK:中國,HAM:德國,HAN:越南,HBA:澳洲,HEL:芬蘭,HFE:中國,HGH:中國,HIJ:日本,HKD:日本,HKG:香港,HKT:泰國,HNA:日本,HND:日本,HNL:美國,HPH:越南,HRB:中國,HSG:日本,HUN:台灣,HYD:印度,IAD:美國,IAH:美國,IBR:日本,ICN:韓國,IKT:俄羅斯,ILO:菲律賓,ISB:巴基斯坦,ISG:日本,IST:土耳其,ITM:日本,IWJ:日本,IZO:日本,JED:沙烏地,JFK:美國,JHB:馬來西亞,JJN:中國,JKT:印尼,JNB:南非,JNG:中國,JZH:中國,KBV:泰國,KCH:馬來西亞,KCZ:日本,KHH:台灣,KHI:巴基斯坦,KHN:中國,KHV:俄羅斯,KIJ:日本,KIX:日本,KKJ:日本,KLO:菲律賓,KMG:中國,KMI:日本,KMJ:日本,KMQ:日本,KNH:台灣,KOA:美國,KOJ:日本,KOS:柬埔寨,KTI:柬埔寨,KTM:尼泊爾,KUH:日本,KUL:馬來西亞,KWE:中國,KWI:科威特,KWJ:韓國,LAS:美國,LAX:美國,LED:俄羅斯,LGK:馬來西亞,LGW:英國,LHE:巴基斯坦,LHR:英國,LHW:中國,LIH:美國,LIM:秘魯,LIS:葡萄牙,LJG:中國,LOP:印尼,LOS:奈及利亞,LPQ:寮國,LYG:中國,LYS:法國,LZN:台灣,MAA:印度,MAD:西班牙,MAN:英國,MCO:美國,MCT:阿曼,MDL:緬甸,MEL:澳洲,MEX:墨西哥,MFK:台灣,MFM:澳門,MIA:美國,MLE:馬爾地夫,MMB:日本,MMJ:日本,MMY:日本,MNL:菲律賓,MSP:美國,MUC:德國,MWX:韓國,MXP:義大利,MYJ:日本,MZG:台灣,NAN:斐濟,NAP:義大利,NBO:肯亞,NCE:法國,NGB:中國,NGO:日本,NGS:日本,NKG:中國,NKM:日本,NNG:中國,NRT:日本,NTQ:日本,OAK:美國,OBO:日本,OGG:美國,OIT:日本,OKA:日本,OKE:日本,OKJ:日本,ONT:美國,OOL:澳洲,ORD:美國,ORY:法國,OSL:挪威,PBH:不丹,PDX:美國,PEK:中國,PEN:馬來西亞,PER:澳洲,PHL:美國,PHX:美國,PKX:中國,PNH:柬埔寨,PPS:菲律賓,PQC:越南,PRG:捷克,PUS:韓國,PVG:中國,REP:柬埔寨,RGN:緬甸,RMQ:台灣,ROR:帛琉,RSU:韓國,RUH:沙烏地,SAN:美國,SAW:土耳其,SCL:智利,SDJ:日本,SEA:美國,SFO:美國,SGN:越南,SHA:中國,SHE:中國,SHI:日本,SHM:日本,SIN:新加坡,SJC:美國,SJW:中國,SLC:美國,SMF:美國,SPK:日本,SPN:塞班,STR:德國,SUB:印尼,SVO:俄羅斯,SWA:中國,SYD:澳洲,SYO:日本,SYX:中國,SZX:中國,TAE:韓國,TAG:菲律賓,TAK:日本,TAO:中國,TFU:中國,THD:越南,TKS:日本,TLV:以色列,TNA:中國,TNN:台灣,TOY:日本,TSA:台灣,TSN:中國,TTJ:日本,TTT:台灣,TYN:中國,UBJ:日本,UKB:日本,ULN:蒙古,URC:中國,USM:泰國,USN:韓國,UTP:泰國,VCA:越南,VCE:義大利,VDH:越南,VIE:奧地利,VII:越南,VTE:寮國,VVO:俄羅斯,WAW:波蘭,WEH:中國,WKJ:日本,WLG:紐西蘭,WNZ:中國,WUH:中國,WUX:中國,XIY:中國,XMN:中國,XUZ:中國,YEG:加拿大,YGJ:日本,YHZ:加拿大,YIW:中國,YNT:中國,YNY:韓國,YNZ:中國,YOW:加拿大,YUL:加拿大,YVR:加拿大,YXU:加拿大,YYC:加拿大,YYZ:加拿大,ZHA:中國,ZQN:紐西蘭,ZRH:瑞士,ZUH:中國'.split(',')) { const p = kv.split(':'); o[p[0]] = p[1]; }
  return o; })();
const ctryOf = f => CTRY[String(f.CityCode || f.Dep || '').trim().toUpperCase()] || '';
/* 出發地一律帶國旗；查不到就給地球，格式才會統一 */
const ctryShort = n => { n = String(n || ''); if (n.length <= 2) return n; return ({ '新加坡': '星國', '愛爾蘭': '愛爾', '馬爾地夫': '馬爾' })[n] || n.charAt(0) + '國'; };
const flagCell = f => {   /* 11/14：不用 emoji 國旗，改文字小牌 */
  const ct = ctryOf(f);
  if (ct) return `<i class="cty" title="${esc(ct)}">${esc(ctryShort(ct))}</i>`;
  const code = String(f.CityCode || f.Dep || '').trim().toUpperCase();
  return `<i class="cty unk" title="${esc(code || '出發地不明')} 還沒對照到國家">${esc(code || '—')}</i>`;
};
/* 國旗：國名 → ISO 兩碼，再用 regional indicator 組出旗子（比直接存 53 面旗省字） */
const FLAG = (() => { const o = {};
  for (const kv of '中國:CN,丹麥:DK,以色列:IL,俄羅斯:RU,加拿大:CA,匈牙利:HU,南非:ZA,卡達:QA,印尼:ID,印度:IN,土耳其:TR,塞班:MP,奧地利:AT,孟加拉:BD,寮國:LA,尼泊爾:NP,希臘:GR,帛琉:PW,德國:DE,挪威:NO,捷克:CZ,斯里蘭卡:LK,新加坡:SG,日本:JP,柬埔寨:KH,比利時:BE,汶萊:BN,沙烏地:SA,法國:FR,波蘭:PL,泰國:TH,澳洲:AU,澳門:MO,瑞典:SE,瑞士:CH,紐西蘭:NZ,緬甸:MM,美國:US,義大利:IT,芬蘭:FI,英國:GB,荷蘭:NL,菲律賓:PH,葡萄牙:PT,蒙古:MN,西班牙:ES,越南:VN,關島:GU,阿聯:AE,韓國:KR,香港:HK,馬來西亞:MY,馬爾地夫:MV,台灣:TW,斐濟:FJ,墨西哥:MX,巴西:BR,智利:CL,秘魯:PE,阿根廷:AR,愛爾蘭:IE,巴林:BH,科威特:KW,阿曼:OM,約旦:JO,埃及:EG,肯亞:KE,奈及利亞:NG,巴基斯坦:PK,不丹:BT'.split(',')) { const p = kv.split(':'); o[p[0]] = p[1]; }
  return o; })();
const flagOf = name => { const c = FLAG[String(name || '').trim()];
  return c ? String.fromCharCode(0xD83C, 0xDDE6 + c.charCodeAt(0) - 65, 0xD83C, 0xDDE6 + c.charCodeAt(1) - 65) : ''; };
/* BR7 → BR0007 */
function fno4(code){
  const s = String(code || '').trim().toUpperCase();
  const m = s.match(/^(.*?)(\d{1,4})$/);
  if (!m) return s;
  return m[1] + m[2].padStart(4, '0');
}

function shopOf(f) {
  const g = String(f.Gate || '').trim().toUpperCase();
  /* B6～B9 一航二航都有同名登機門，先以航班資訊的航廈為準，再依登機門歸分點 */
  if (String(f.BNO) !== '1') {            /* 2140／2153 只算第二航廈 */
    if (g && G40.has(g)) return '40';
    if (g && G53.has(g)) return '53';
  }
  const L = g.charAt(0);
  if (L === 'A' || L === 'D') return 't1';  /* YA */
  return 't2';                              /* YB：B、C */
}
/* 10/19：YA／YB 的顏色（跟 tools/yayb.js 同一份） */
const YAYB_CSS = `
/* ══ 10/19：YA＝萊姆綠、YB＝靛藍（入境頁、手錶頁共用）══
   挑色原則：不跟看板上已經有意義的顏色撞。已用：青綠 2140、桃紅 2153、黃＝表定／快到、
   金＝移民署／延誤、橘＝晚到、紅＝取消、綠＝準時、藍＝提早／滑行、紫＝空檔線。
   剩下最空的兩段色相就是萊姆綠（約 93°）和靛藍（約 241°）。 */
:root{--ya:#8CF23A;--yb:#7B78FF}
/* 卡片底色＋左邊色條（快到／滑行的黃框藍框照舊優先） */
html body:not(#_) .r.rYA{background:linear-gradient(118deg,rgba(255,255,255,.12),rgba(255,255,255,0) 28%),linear-gradient(105deg,rgba(140,242,58,.22),rgba(18,10,31,.55) 55%)!important;border-color:transparent!important}
html body:not(#_) .r.rYB{background:linear-gradient(118deg,rgba(255,255,255,.12),rgba(255,255,255,0) 28%),linear-gradient(105deg,rgba(123,120,255,.30),rgba(18,10,31,.55) 55%)!important;border-color:transparent!important}
html body:not(#_) .r.rYA:not(.soon):not(.taxi){box-shadow:inset 4px 0 0 var(--ya),inset 0 0 0 1px rgba(140,242,58,.5)!important}
html body:not(#_) .r.rYB:not(.soon):not(.taxi){box-shadow:inset 4px 0 0 var(--yb),inset 0 0 0 1px rgba(123,120,255,.6)!important}
/* 登機門、分類小標實心上色 */
html body:not(#_) .r.rYA .gn,html body:not(#_) .r.rYA .tag,html body:not(#_) .tag.tYA,html body:not(#_) .tag.sYA{background:var(--ya)!important;border-color:var(--ya)!important;color:#112400!important;box-shadow:0 0 14px -2px rgba(140,242,58,.8)!important;font-weight:900}
html body:not(#_) .r.rYB .gn,html body:not(#_) .r.rYB .tag,html body:not(#_) .tag.tYB,html body:not(#_) .tag.sYB{background:var(--yb)!important;border-color:var(--yb)!important;color:#fff!important;box-shadow:0 0 14px -2px rgba(123,120,255,.85)!important;font-weight:900}
html body:not(#_) .r.rYA .c,html body:not(#_) .r.rYB .c{color:#DCE4EC}
/* 分類按鈕（勾起來時）跟卡片同色 */
html body:not(#_) .chip.cs2.act,html body:not(#_) .cat.cs2.on,html body:not(#_) .btn.ct1.on{background:rgba(140,242,58,.16)!important;border-color:var(--ya)!important;color:#C9FF9A!important;box-shadow:inset 0 0 0 1px var(--ya),0 0 14px -4px var(--ya)!important}
html body:not(#_) .chip.cs3.act,html body:not(#_) .cat.cs3.on,html body:not(#_) .btn.ct2.on{background:rgba(123,120,255,.20)!important;border-color:var(--yb)!important;color:#C9C8FF!important;box-shadow:inset 0 0 0 1px var(--yb),0 0 14px -4px var(--yb)!important}
html body:not(#_) .catno.cs2{color:var(--ya)!important} html body:not(#_) .catno.cs3{color:var(--yb)!important}
`;
const TAG = {
  '40': { txt: '2140',  cls: 's40' },
  '53': { txt: '2153',  cls: 's53' },
  't1': { txt: 'YA',  cls: 'sYA' },
  't2': { txt: 'YB',  cls: 'sYB' },
};

/* ── 預估下機人數（TDX 沒機型欄位，座位數查 fleet.txt，查不到才用航線粗估）──
   負載條：1 格<150　2 格 150–250　3 格>250 */
const LONGHAUL = new Set(['LAX','SFO','SEA','JFK','EWR','ORD','DFW','IAH','IAD','BOS','ATL','MSP','ONT',
  'YVR','YYZ','CDG','AMS','LHR','FRA','MXP','VIE','MUC','IST','PRG','BCN','SYD','BNE','MEL','AKL']);
const MIDHAUL = new Set(['BKK','DMK','SIN','KUL','PEN','CGK','DPS','MNL','SGN','HAN','PNH','KTI','REP',
  'RGN','VTE','DAD','CEB','CRK','DEL','BOM']);
const LCC = new Set(['BX','LJ','7C','TW','RS','ZE','VJ','VZ','AK','5J','DG','Z2','IT','MM','SL','OD','JQ','3K','TR','TT','IX']);
/* 機隊表：班號 → 真實座位數。TDX 沒有機型欄位，所以先查這張表，
   查不到才退回上面的航線粗估。表是用桃機回傳的真實機型資料產生的（fleet.txt），
   同一個班號的機型其實相當固定，查表的準度遠高於照航線猜。 */
const FLEET = (() => {
  const m = new Map();
  try {
    const t = readFileSync('fleet.txt', 'utf8');
    for (const g of t.split('|')) {
      const i = g.indexOf(':'); if (i < 0) continue;
      const s = +g.slice(0, i);
      for (const c of g.slice(i + 1).trim().split(/\s+/)) if (c) m.set(c.toUpperCase(), s);
    }
    console.log('機隊表已載入：' + m.size + ' 個班號');
  } catch { console.log('讀不到 fleet.txt，座位數改用航線粗估'); }
  return m;
})();
function fleetSeats(code) {
  let s = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const m = s.match(/^([A-Z]*)0*(\d+)$/); if (m) s = m[1] + m[2];
  return FLEET.get(s) || 0;
}
/* ── 桃機官方「機場人潮預測」：每小時、分航廈的抵達／出發人次（含轉機人數）────
   2026-10-12 加入。來源是桃機官網「搭機指南 → 機場人潮預測」背後的資料，
   以航班預計起降時間統計、會隨航班動態更新。GitHub 的機器連得到（移民署那支連不到）。
   用法：同一小時、第二航廈的所有班機，依各班「座位×載客率×不轉機比例」的比重，
   把官方的「抵達 − 轉機」總數分回每一班。每小時合計＝官方數字。 */
const PAXAPI = 'https://www.taoyuanairport.com.tw/backend/adip/getPredictionOfFlightCapacityOnTheHour';
async function officialPax(iso) {
  try {
    const ac = new AbortController(); const tm = setTimeout(() => ac.abort(), 20000);
    const r = await fetch(PAXAPI, { method: 'POST', signal: ac.signal,
      headers: { 'Content-Type': 'application/json', 'User-Agent': TDX_UA,
                 Origin: 'https://www.taoyuan-airport.com', Referer: 'https://www.taoyuan-airport.com/hfpv' },
      body: JSON.stringify({ date: iso }) });
    clearTimeout(tm);
    if (!r.ok) return null;
    const j = await r.json();
    const ds = j && j.data && j.data.dataset;
    if (!Array.isArray(ds) || !ds.length) return null;
    const o = {};
    for (const x of ds) {
      const h = +String(x.hourStart || '').slice(0, 2); if (isNaN(h)) continue;
      const A = +x.t2ArrivalNum || 0;
      const X = Math.max(0, (+x.arrivalTransferNum || 0) - (+x.t1ArrivalTransferNum || 0));
      o[h] = [A, Math.min(X, A), +x.t2DepartureNum || 0, +x.t2DepartureTransferNum || 0];
    }
    let any = false; for (const k in o) if (o[k][0] || o[k][2]) any = true;
    return any ? o : null;
  } catch { return null; }
}
/* 把官方每小時「抵達−轉機」分回每一班（寫在 f._cal） */
function calibrate(list, iso, H) {
  if (!H || !list) return 0;
  const want = iso.replace(/-/g, '/'), byH = {};
  let n = 0;
  for (const f of list) {
    delete f._cal;
    if (String(f.BNO) !== '2') continue;
    if (/取消/.test(String(f.Memo || ''))) continue;
    const t = (String(f.RTime || '').slice(0, 5)) || (String(f.OTime || '').slice(0, 5)); if (!t) continue;
    const d = f.RTime ? (f.RDate || f.ODate) : f.ODate; if (d !== want) continue;
    const p = paxRaw(f); if (!p.est) continue;
    const w = p.est, keep = p.est ? Math.max(0, 1 - p.tx / p.est) : 1;
    const h = +t.slice(0, 2); (byH[h] = byH[h] || []).push({ f, w, est: p.est, keep });
  }
  for (const h in byH) {
    const row = H[h]; if (!row || row[0] <= 0) continue;
    const target = row[0];   /* 抵達＝機上總人數；桃機的轉機欄清晨不可信，不採用 */
    let sw = 0; for (const x of byH[h]) sw += x.w; if (!sw) continue;
    for (const x of byH[h]) {
      const v = Math.min(target * x.w / sw, Math.round(x.est * 1.25)) * x.keep;   /* 不超過機位，再扣轉機 */
      x.f._cal = v >= 50 ? Math.round(v / 5) * 5 : Math.round(v); n++;
    }
  }
  return n;
}
function paxOf(f) {
  const p = paxRaw(f);
  if (typeof f._cal === 'number') {
    const inn = f._cal;
    return { est: p.est, tx: Math.max(0, p.est - inn), inn, lv: inn > 250 ? 3 : (inn >= 150 ? 2 : 1), cal: true };
  }
  return p;
}
function paxRaw(f) {
  const dep = String(f.Dep || '').toUpperCase();
  const al  = String(f.flightCode || '').slice(0, 2).toUpperCase();
  const seats = fleetSeats(f.flightCode)
             || (LONGHAUL.has(dep) ? 333 : (LCC.has(al) ? 189 : (MIDHAUL.has(dep) ? 295 : 250)));
  /* 載客率分開抓：廉航班次少、賣得滿，實際上機率比傳統航空高 */
  const lf = LCC.has(al) ? 0.88 : (LONGHAUL.has(dep) ? 0.85 : (MIDHAUL.has(dep) ? 0.82 : 0.80));
  const est = Math.round(seats * lf / 5) * 5;        /* 機上總人數 */
  const tx = Math.round(est * txRatio(f) / 5) * 5;   /* 推估直接去轉機、不走入境的 */
  const inn = Math.max(0, est - tx);
  return { est, tx, inn, lv: inn > 250 ? 3 : (inn >= 150 ? 2 : 1) };
}
function paxHtml(f) { const p = paxOf(f);
  /* 只顯示預估入境。轉機人數還是有算，只是不印出來。 */
  return ` <i class="px"><i class="bars lv${p.lv}"><i></i><i></i><i></i></i>${p.inn}<u>預估入境</u></i>`; }

/* ---------- 時段 ----------
   注意：這裡刻意用「陣列」而不是物件。JavaScript 的物件會把 '1330'、'1800'
   這種看起來像整數的 key 自動排到最前面並依數值排序，用物件的話按鈕順序會亂掉。 */
const PRESETS = [
  { id: 'h00', label: '00–06',    win: () => ['00:00', '05:59', '00:00–06:00'] },
  { id: 'h13', label: '13:30–18', win: () => ['13:30', '17:59', '13:30–18:00'] },
  { id: 'h18', label: '18–24',    win: () => ['18:00', '23:59', '18:00–24:00'] },
];
/* 解封印版多一格：把固定被藏起來的 06:00–13:30 補回來 */
const P06 = { id: 'h06', label: '06–13:30', win: () => ['06:00', '13:29', '06:00–13:30'] };
const PRESETS_FULL = [PRESETS[0], P06, PRESETS[1], PRESETS[2]];
/* 現在該看哪個時段 —— 給 watch.html／watchall.html 當預設入口 */
const CURRENT_PRESET      = H < 6 ? 'h00' : (H < 18 ? 'h13' : 'h18');
const CURRENT_PRESET_FULL = H < 6 ? 'h00' : (H * 60 + M < 810 ? 'h06' : (H < 18 ? 'h13' : 'h18'));

/* 分類：四種，可任意複選。每個組合都會產生一個獨立的靜態檔。 */
const CATS = [
  { id: '40', label: '2140' },
  { id: '53', label: '2153' },
  { id: 't1', label: 'YA' },
  { id: 't2', label: 'YB' },
];
/* 組合代號：固定順序、每個代號剛好兩個字，串起來不會有歧義（例：4053、40t1t2） */
const comboId = ids => CATS.filter(c => ids.includes(c.id)).map(c => c.id).join('');
const ALL_ID  = comboId(CATS.map(c => c.id));
const MINE_ID = comboId(['40', '53']);

/* 15 種非空組合 */
const COMBOS = (() => {
  const out = [];
  for (let m = 1; m < (1 << CATS.length); m++)
    out.push(CATS.filter((_, i) => m & (1 << i)).map(c => c.id));
  return out;
})();

const presetOf = id => PRESETS_FULL.find(p => p.id === id);

/* 檔名規則：<w|a>-<時段>-<店別>[-h].html
   w- ＝ 一般版（不顯示 06:00–13:30）　a- ＝ 解封印版（全時段）　-h ＝ 隱藏已抵達 */
const fileFor = (p, s, hide, full) => `${full ? 'a' : 'w'}-${p}-${s}${hide ? '-h' : ''}.html`;

/* ---------- 版型 ---------- */
const CSS = `
*{box-sizing:border-box;margin:0;padding:0}
.sprite{position:absolute;width:0;height:0;overflow:hidden}
.ic{width:1.05em;height:1.05em;stroke:currentColor;fill:none;stroke-width:2;
 stroke-linecap:round;stroke-linejoin:round;vertical-align:-.15em;flex:0 0 auto}
body{background:#0A0D12;color:#f2f4f7;font-family:-apple-system,"PingFang TC","Noto Sans TC",sans-serif;
 font-size:17px;font-weight:600;line-height:1.35;padding:6px;padding-bottom:81px}
/* 製作人＋轉用警告：全頁最大的字，固定放在最上面（不用 position:fixed，手錶會卡） */
.mk{background:linear-gradient(180deg,#14100A,#0C0A07);border:1px solid #4A3A14;border-top:2px solid #8A7440;border-radius:12px;
 padding:8px 8px 9px;margin:0 0 7px;text-align:center;line-height:1.15}
.mk b{display:block;font-size:30px;font-weight:800;color:#E7C785;letter-spacing:.1em}
.mk i{display:block;font-style:normal;font-size:13.5px;font-weight:700;color:#9A8A62;
 margin-top:4px;letter-spacing:.01em;line-height:1.4}
@media(min-width:341px){
 .mk{padding:11px 12px 12px;margin-bottom:9px}
 .mk b{font-size:38px}
 .mk i{font-size:16px;margin-top:5px}
}
/* 浮動快捷鍵：置頂／現在時段／更新 */
/* 三顆快捷鍵固定浮在畫面「下方」。手錶的瀏覽器對下方的固定定位沒問題，
   放上方才會擋住滑動，所以一律靠下。 */
#fab{position:fixed;bottom:5px;bottom:calc(5px + env(safe-area-inset-bottom));top:auto;
 left:5px;right:5px;z-index:70;display:flex;gap:5px;padding:0;margin:0;
 background:none;border:0;pointer-events:none}
.fabb{flex:1 1 0;min-width:0;min-height:38px;font:inherit;font-size:15px;font-weight:800;padding:0 2px;letter-spacing:-.03em;
 border-radius:11px;background:rgba(17,21,28,.96);border:1px solid #2A323E;color:#C3CAD4;cursor:pointer;
 white-space:nowrap;text-align:center;text-decoration:none;display:flex;align-items:center;justify-content:center;
 pointer-events:auto;box-shadow:0 4px 14px rgba(0,0,0,.55);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}
.fabb.on{background:#16324f;border-color:#3b82f6;color:#bfdbfe}
.fabb:active{opacity:.7}
.hd{display:flex;align-items:center;gap:5px;font-size:13px;font-weight:700;color:#8b94a1;padding:7px 8px;margin-bottom:7px;
 text-decoration:none;background:linear-gradient(180deg,#151A22,#0E1217);border:1px solid #1E242E;
 border-top:2px solid #8A7440;border-radius:10px;min-height:38px;overflow:hidden}
.hd{flex-wrap:wrap;row-gap:2px}
.hd>*{white-space:nowrap;flex:0 0 auto}
.hd b{color:#E7C785;font-size:14.5px;font-weight:800;letter-spacing:.06em}
.hd .u{margin-left:auto;color:#7dd3fc;font-weight:700;min-width:0;overflow:hidden;text-overflow:ellipsis}
.hd .old{color:#fbbf24}
/* 右欄固定寬＝每張卡片的登機門、狀態都對齊 */
.r{display:grid;grid-template-columns:minmax(0,auto) minmax(0,1fr) 58px;gap:2px 6px;
 grid-template-areas:"t t g" "f f f" "c c c" "tag tag st";
 background:#11151C;border:1px solid #1E242E;border-radius:11px;padding:7px 7px 7px 10px;margin-bottom:5px;overflow:hidden}
/* 手錶只有「已到」會變淡，不會跟別的意思搞混 */
.r.done{opacity:.45}
.r.soon{background:#3f3311;border-color:#eab308;position:relative;z-index:2;
 box-shadow:0 0 0 3px #eab308, 0 0 22px 1px rgba(234,179,8,.8)}
b.t{grid-area:t;font-size:28px;font-weight:700;font-variant-numeric:tabular-nums;line-height:1.05;
 display:inline-block;letter-spacing:-.01em;color:#E7C785}
.t-late{color:#E2A85C}
.t-early{color:#8FC4D6}
.t-same{color:#8FC0A8}
.t-plan{color:#E7C785}
.nd{font-style:normal;font-size:10.5px;font-weight:800;color:#93c5fd;background:#16233c;border:1px solid #2e4a7a;
 border-radius:5px;padding:0 3px;margin-left:3px;vertical-align:super;letter-spacing:0}
.g{grid-area:g;font-size:29px;font-weight:900;color:#fff;text-align:right;white-space:nowrap;line-height:1.05;
 font-variant-numeric:tabular-nums;letter-spacing:-.02em}
/* 登機門染色：2140 青綠、2153 橘，一眼就分得出是哪一邊的班機 */
.g .gn{display:inline-block;font-size:.92em;padding:0 4px;border-radius:7px;background:#2b313b;color:#e5e9ef}
.tm{font-size:10px;color:#7c8593;vertical-align:super;margin-left:2px}
.tag{grid-area:tag;font-size:13px;font-weight:800;padding:3px 8px;border-radius:7px;text-align:center;white-space:nowrap;
 align-self:center;justify-self:start;letter-spacing:.02em;min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis}
.s40{background:#0E2B27;color:#6FC4B2} .s53{background:#2E1C0B;color:#D9955A}
.st1{background:#1E1B2C;color:#A79BC4} .st2{background:#1A1F27;color:#8B93A1}
.f{grid-area:f;font-size:26px;font-weight:700;color:#E8EAED;white-space:nowrap;text-align:left;
 letter-spacing:-.02em;font-variant-numeric:tabular-nums;line-height:1.15}
.cty{font-style:normal;font-size:12px;font-weight:900;white-space:nowrap;margin-left:6px;padding:0 5px;vertical-align:middle;color:#c9d2de;border:1px solid rgba(201,210,222,.45);letter-spacing:.06em}
.c{grid-area:c;font-size:15px;font-weight:650;color:#98a2b0;white-space:normal;word-break:break-word;line-height:1.35;min-width:0}
/* 人數：三格負載條＋數字＋小標字 */
.px{font-style:normal;font-size:13px;font-weight:800;color:#dce2ea;white-space:nowrap;
 font-variant-numeric:tabular-nums;margin-left:4px}
.tx{font-style:normal;font-size:13px;font-weight:800;color:#b99a5e;white-space:nowrap;
 font-variant-numeric:tabular-nums}
.px u,.tx u{text-decoration:none;font-size:10.5px;font-weight:700;color:#818a98;letter-spacing:.06em;margin-left:2px}
.bars{display:inline-flex;gap:2px;vertical-align:-.02em;margin-right:4px}
.bars>i{width:3px;height:10px;border-radius:1px;background:#242b36;display:block}
.lv1>i:nth-child(1){background:#5fa98f}
.lv2>i:nth-child(-n+2){background:#d9a441}
.lv3>i{background:#c4675e}
/* 狀態：只有字，靠顏色和一條細左邊界分級 */
.st{grid-area:st;font-size:13.5px;font-weight:800;text-align:right;white-space:nowrap;
 align-self:center;justify-self:end;letter-spacing:.04em;padding-left:7px;border-left:2px solid transparent}
.b-ok{color:#7fbfa6;border-left-color:#2f5f4e}
.b-warn{color:#e0b35c;border-left-color:#5c4718}
.b-bad{color:#d0786e;border-left-color:#5e2a25}
.b-early{color:#8fc4d6;border-left-color:#27505e}
.b-none{color:#818a98;border-left-color:#242b36}
.b-info{background:#0b2b3c;color:#7dd3fc}
#age{font-style:normal;font-weight:800;margin-left:6px;color:#7dd3fc;font-size:13.5px}
#age.old{color:#fbbf24}
#age.dead{color:#f87171}
#stale{background:#2A1010;border:1px solid #7A3029;border-radius:11px;color:#EFA79E;
 font-size:13px;font-weight:700;line-height:1.5;padding:9px 10px;margin:0 0 7px;text-align:center}
#stale b{color:#FFD9D2;font-size:15px;white-space:nowrap}
#stale.bad{background:#3A1210;border-color:#A03B31;color:#FFC2B8}
#stale.ok{background:#10241E;border-color:#2C6B55;color:#9FE3C6}
#stale.ok b{color:#CFF5E4}
.tst{display:inline-block;padding:7px 14px;margin-top:4px;border-radius:9px;
 background:#1c2027;border:1px solid #2e343d;color:#7dd3fc;font-size:12px;
 font-weight:700;text-decoration:none}
.msg{background:#11151C;border:1px solid #1E242E;border-radius:9px;padding:12px;color:#818A98;font-size:13px;text-align:center}
.msg.err{background:#3b1414;border-color:#7f1d1d;color:#fca5a5}
.grp{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:5px}
.btn{flex:1 1 100%;min-height:44px;display:flex;align-items:center;justify-content:center;
 background:#141922;border:1px solid #242B36;border-radius:10px;color:#AEB6C2;
 font-size:15px;font-weight:800;text-decoration:none;text-align:center;padding:8px 4px;
 white-space:nowrap;overflow:hidden;letter-spacing:-.01em}
.btn.on{background:#16324f;border-color:#3b82f6;color:#bfdbfe;box-shadow:0 0 13px -2px rgba(59,130,246,.7)}
/* 來源全倒時那顆「改看即時版」：要大、要醒目、要一眼看到 */
.btn.live{min-height:52px;font-size:16.5px;font-weight:900;white-space:normal;
 background:#0E3A34;border-color:#2A9A90;color:#7FEDE0;box-shadow:0 0 16px -3px rgba(42,154,144,.8)}
.btn:active{transform:scale(.97);filter:brightness(1.3)}
.btn.half{flex:1 1 46%;font-size:13.5px}
.btn.pre{flex:1 1 22%;font-size:12.5px;padding:8px 1px;letter-spacing:-.03em}
.btn.c40.on{background:#0d3b36;border-color:#14b8a6;color:#5eead4}
.btn.c53.on{background:#43200f;border-color:#f97316;color:#fdba74}
.btn.ct1.on{background:#2a1f4a;border-color:#8b5cf6;color:#c4b5fd}
.btn.ct2.on{background:#232a34;border-color:#64748b;color:#cbd5e1}
.r.r40{background:#0c2a25;border-color:#11655b;box-shadow:inset 4px 0 0 #14b8a6}
.r.r53{background:#311d0c;border-color:#8a4513;box-shadow:inset 4px 0 0 #f97316}
.r.r40 .g .gn{background:#14b8a6;color:#04221e}
.r.r53 .g .gn{background:#f97316;color:#2c1204}
.btn.zone{flex:1 1 22%;font-size:12.5px;padding:8px 1px;cursor:pointer;user-select:none;letter-spacing:-.03em}
body.full .btn.pre{flex:1 1 46%;font-size:13.5px;padding:8px 3px;letter-spacing:-.02em}
/* 一組按鍵跟下一組之間留一點距離，不用文字標題也看得出來是分開的 */
.grp.s{margin-top:12px}
.sep{border-top:1px solid #262b33;margin:10px 0}
.foot{color:#5b636e;font-size:11.5px;text-align:center;padding:9px 4px 2px;line-height:1.85;letter-spacing:.02em}
.notice{background:#0E1217;border:1px solid #1E242E;border-left:2px solid #8A7440;color:#818A98;font-size:12.5px;
 padding:10px 11px;border-radius:0 10px 10px 0;margin:9px 0;line-height:1.85;text-align:left;letter-spacing:.01em}
.notice b{color:#C3CAD4}
.notice .lk{color:#E7C785;font-weight:800;white-space:nowrap;text-decoration:none;border-bottom:1px solid #5C4718}
/* 手機／小平板（341–619px）：跟網頁版手機卡片同一個排法，兩列就放得完 */
@media(min-width:341px) and (max-width:619px){
 .r{grid-template-areas:"t f g" "tag c st";gap:3px 9px;padding:9px 11px;
    grid-template-columns:92px minmax(0,1fr) 68px}
 .f{text-align:center}
 .g{text-align:right}
 .st{justify-self:end}
}
/* 620px 以上才排成一整列；欄寬固定，每一列的同一欄都對齊 */
@media(min-width:620px){
 body{max-width:680px;margin:0 auto;padding:14px;padding-bottom:74px}
 #fab{position:fixed;z-index:70;bottom:16px;right:16px;left:auto;top:auto;margin:0;padding:0;gap:8px;
   justify-content:flex-end;pointer-events:none}
 .fabb{flex:0 0 auto;min-height:44px;padding:0 18px;font-size:15.5px;border-radius:999px;pointer-events:auto}
 .r{grid-template-columns:92px 134px 66px 78px minmax(0,1fr) 64px;grid-template-areas:none;
   align-items:center;gap:4px 12px;padding:8px 12px}
 b.t,.f,.g,.tag,.c,.st{grid-area:auto}
 .f{text-align:center} .g{text-align:center} .st{justify-self:auto}
 .g{min-width:0} .tag{text-align:center;justify-self:stretch}
 .btn{flex:0 0 auto;padding:8px 18px;min-height:40px}
}

/* ══════════ 賽博皮膚 B3：分點色實心填滿 ＋ 字推到滿版 ══════════
   跟手機網頁版同一套視覺。手錶（≤340px）只換配色和切角，字維持原尺寸——
   那邊的字早就按小螢幕調過，再放大只會換行。 */
body{background:#05070a}
.r{border-radius:0;position:relative}
/* 右上切角：底色方塊轉 45 度，被卡片的 overflow:hidden 裁成三角形 */
.r::after{content:"";position:absolute;width:20px;height:20px;right:-10px;top:-10px;
 background:#05070a;transform:rotate(45deg);border-bottom:1px solid #2a3545;pointer-events:none}
.r.r40{background:#064F47;border-color:#00EFD4;box-shadow:inset 6px 0 0 #00EFD4,0 0 22px -12px #00EFD4}
.r.r53{background:#6B0F33;border-color:#FF2E6E;box-shadow:inset 6px 0 0 #FF2E6E,0 0 22px -12px #FF2E6E}
.r.r40::after{border-bottom-color:#00EFD4} .r.r53::after{border-bottom-color:#FF2E6E}
.r:not(.r40):not(.r53):not(.done){background:#0B1019;border-color:#1b2431;box-shadow:inset 6px 0 0 #2a3545}
.r.r40 .c,.r.r53 .c{color:#DCE4EC}
.r.r40 .px,.r.r53 .px{color:#fff}
.r.r40 .tx,.r.r53 .tx{color:#FFE09A}
.r.r40 .px u,.r.r40 .tx u,.r.r53 .px u,.r.r53 .tx u{color:rgba(255,255,255,.72)}
.r.r40 .st,.r.r53 .st{color:#fff;border-left-color:rgba(255,255,255,.5)}
.r.soon{background:#11151C;border-color:#FFC53D;
 box-shadow:inset 6px 0 0 #D9A441,inset 0 0 0 2px #FFC53D,0 0 26px -4px rgba(255,197,61,.9)}
.r.soon.r40{background:#064F47;box-shadow:inset 6px 0 0 #00EFD4,inset 0 0 0 2px #FFC53D,0 0 26px -4px rgba(255,197,61,.9)}
.r.soon.r53{background:#6B0F33;box-shadow:inset 6px 0 0 #FF2E6E,inset 0 0 0 2px #FFC53D,0 0 26px -4px rgba(255,197,61,.9)}
.r.soon::after{border-bottom-color:#FFC53D}
/* 數字換等寬字：時間／班號／登機門天然對齊 */
b.t{font-family:ui-monospace,"SF Mono",Menlo,Consolas,monospace;color:#FFC53D;letter-spacing:-.04em}
.t-late{color:#FF8A3D} .t-early{color:#5BD6FF} .t-same{color:#5BE8A8} .t-plan{color:#FFC53D}
.f{font-family:ui-monospace,"SF Mono",Menlo,monospace;color:#fff;letter-spacing:-.045em}
.g{font-family:ui-monospace,Menlo,monospace;letter-spacing:-.045em}
.g .gn{border-radius:0;background:#161e29;border:1px solid #2a3545;color:#c6d1de}
.r.r40 .g .gn{background:#00EFD4;border-color:#00EFD4;color:#02241F;box-shadow:0 0 18px -3px rgba(0,239,212,.95)}
.r.r53 .g .gn{background:#FF2E6E;border-color:#FF2E6E;color:#2B0411;box-shadow:0 0 18px -3px rgba(255,46,110,.95)}
.tag{border-radius:0;border:1px solid #2a3545;background:rgba(255,255,255,.03);color:#93a0b1;letter-spacing:-.02em}
.r.r40 .tag{background:#00EFD4;border-color:#00EFD4;color:#02241F}
.r.r53 .tag{background:#FF2E6E;border-color:#FF2E6E;color:#2B0411}
.lv1>i{background:#49E3A3} .lv2>i:nth-child(-n+2){background:#FFC53D} .lv3>i{background:#FF7A95}
.tx{color:#D9B96C}
.b-ok{color:#49E3A3;border-left-color:#1e6b4d}
.b-warn{color:#FFC53D;border-left-color:#7a5c12}
.b-bad{color:#FF7A95;border-left-color:#8a2a3f}
.b-early{color:#8FD2E6;border-left-color:#1d5b78}
.b-none{color:#8b94a1;border-left-color:#2a3545}

/* 341px 以上（手機／平板／電腦）才把字推到滿版；手錶維持原尺寸 */
@media(min-width:341px){
 .r{padding:5px 8px 5px 12px;gap:2px 8px;margin-bottom:6px}
 b.t{font-size:38px;font-weight:800;line-height:1}
 .f{font-size:32px;font-weight:800}
 .cty{font-size:13px}
 .g{font-size:38px;font-weight:800}
 .g .gn{padding:0 5px}
 .c{font-size:19px;font-weight:800;line-height:1.2;letter-spacing:-.03em}
 .tag{font-size:16.5px;font-weight:900;padding:2px 7px}
 .st{font-size:16.5px;font-weight:900;letter-spacing:-.02em;padding-left:6px}
 .px,.tx{font-size:15px;font-weight:900;letter-spacing:-.03em;margin-left:3px}
 .px u,.tx u{font-size:11.5px;letter-spacing:0;margin-left:1px}
 .bars>i{height:13px;width:3.5px}
}
@media(min-width:341px) and (max-width:619px){
 .r{grid-template-columns:96px minmax(0,1fr) 74px;gap:2px 8px;padding:5px 8px 5px 12px}
}
@media(max-width:400px) and (min-width:341px){
 b.t{font-size:33px} .f{font-size:28px} .g{font-size:33px} .c{font-size:17.5px} .cty{font-size:13px}
 .r{grid-template-columns:86px minmax(0,1fr) 68px}
}

/* ── 其餘介面跟著卡片走：直角、1px 細框、青色當作用中、標籤用等寬字 ── */
.mk{border-radius:0;background:linear-gradient(180deg,#140F05,#0A0804);border:1px solid #8A7440;border-top:2px solid #FFC53D}
.mk b{font-family:ui-monospace,Menlo,monospace;letter-spacing:.18em;color:#FFC53D}
.mk i{color:#A08E55}
.hd{border-radius:0;background:#080B11;border:1px solid #1b2431;border-top:2px solid #00EFD4;color:#6b7686;
 font-family:ui-monospace,Menlo,monospace;letter-spacing:.06em}
.hd b{color:#00EFD4;font-family:ui-monospace,Menlo,monospace;letter-spacing:.12em}
.hd .u{color:#8d99a9}
.hd .u.busy{color:#FFC53D} .hd .u.err{color:#FF2E6E} .hd .u.old{color:#FF8A3D}
.btn{border-radius:0;background:#0B1019;border:1px solid #2a3545;color:#93a0b1}
.btn.on{background:rgba(0,239,212,.13);border-color:#00EFD4;color:#00EFD4;
 box-shadow:inset 0 0 0 1px #00EFD4,0 0 14px -4px rgba(0,239,212,.85)}
.btn.c40.on{background:#00EFD4;border-color:#00EFD4;color:#02241F;box-shadow:0 0 16px -4px rgba(0,239,212,.95)}
.btn.c53.on{background:#FF2E6E;border-color:#FF2E6E;color:#2B0411;box-shadow:0 0 16px -4px rgba(255,46,110,.95)}
.btn.ct1.on{background:rgba(167,155,196,.15);border-color:#A79BC4;color:#D3C8EC;box-shadow:none}
.btn.ct2.on{background:rgba(255,255,255,.07);border-color:#64748b;color:#C3CAD4;box-shadow:none}
.msg{border-radius:0;background:#0B1019;border:1px solid #1b2431;border-left:3px solid #2a3545;color:#8b94a1}
.msg.err{background:#16060A;border-color:#8a2a3f;border-left-color:#FF2E6E;color:#FF7A95}
.notice{border-radius:0;background:#0B1019;border:1px solid #1b2431;border-left:3px solid #7a5c12;color:#818A98}
.notice b{color:#C3CAD4}
.notice .lk{color:#FFC53D;border-bottom:1px solid #7a5c12}
#stale{border-radius:0;background:#16060A;border:1px solid #8a2a3f;border-left:3px solid #FF2E6E;color:#FF7A95}
#stale b{color:#FFC2B8}
#stale.bad{background:#1C0709;border-color:#A03B31;color:#FFC2B8}
#stale.ok{background:#06150F;border-color:#1e6b4d;border-left-color:#49E3A3;color:#9FE3C6}
#stale.ok b{color:#CFF5E4}
.tst{border-radius:0;background:#0B1019;border:1px solid #2a3545;color:#00EFD4;
 font-family:ui-monospace,Menlo,monospace;letter-spacing:.06em}
#age{color:#00EFD4} #age.old{color:#FFC53D} #age.dead{color:#FF2E6E}
.sep{border-top-color:#1b2431}
.foot{font-family:ui-monospace,Menlo,monospace;letter-spacing:.08em;color:#4e5968}

/* ── 按鍵再加大一階（手機和手錶都套用，上次只改了手錶）── */
.btn{min-height:52px;font-size:17px;font-weight:900;letter-spacing:-.03em}
.btn.half,.btn.cat{font-size:16px}
.btn.zone,.btn.pre{font-size:14.5px}
.btn.nav{font-size:19px} .btn.mid{font-size:16px}

/* ── 浮動快捷鍵：三顆鍵一排，現在時間自己一條放在正下方 ── */
#fab{flex-direction:column;gap:4px}
.fabrow{display:flex;gap:5px;width:100%}
.fabrow .fabb{flex:1 1 0}
/* 黑底白字，最單純最好認。純顯示，不是按鈕，所以不吃點擊 */
.fclock{display:flex;align-items:center;justify-content:center;min-height:30px;
 font-family:ui-monospace,"SF Mono",Menlo,Consolas,monospace;
 font-size:22px;font-weight:900;letter-spacing:.04em;
 background:#000;border:1px solid #2A323E;color:#fff;
 box-shadow:0 4px 14px rgba(0,0,0,.55);pointer-events:none;user-select:none}
@media(max-width:340px){ .fclock{font-size:20px;min-height:28px} }
@media(min-width:620px){ #fab{flex-direction:row;align-items:center}
 .fabrow{width:auto} .fabrow .fabb{flex:0 0 auto}
 .fclock{min-height:44px;padding:0 14px;font-size:20px;border-radius:999px} }

/* ══════════════ 手錶版（≤340px）：E 版型 ══════════════
   兩列。第一列：時間 ＋ 班號（班號比舊版還大）。第二列：登機門／城市／人數／狀態。
   國旗拿掉、分點標籤拿掉（卡片顏色本來就在講是哪一邊），省下來的寬度全給班號。
   結果：每張卡 125px → 66px，一屏從 1.9 班變 3.7 班。 */
@media(max-width:340px){
 /* 用 flex 換行而不是 grid：grid 的欄寬會把兩列綁在一起，第一列的班號一寬，
    第二列的城市就被擠掉。改成兩個 flex 行，各自算各自的寬度。
    換行是拿已經隱藏的「分點標籤」當斷點（flex:1 0 100%），不用多包一層 div。 */
 .r{display:flex;flex-wrap:wrap;align-items:center;
    gap:1px 5px;padding:4px 6px 4px 10px;margin-bottom:4px}
 b.t{order:1;font-size:24px;line-height:1;flex:0 0 auto}
 .f{order:2;font-size:29px;line-height:1;letter-spacing:-.055em;flex:0 0 auto;margin-left:auto}
 .cty{display:none}                 /* 國旗：手錶不顯示 */
 .tag{order:3;flex:1 0 100%;height:0;min-height:0;padding:0;margin:0;border:0;
      background:none;overflow:hidden;visibility:hidden}   /* 分點標籤：當換行點用，不顯示 */
 .g{order:4;font-size:20px;line-height:1;flex:0 0 auto}
 .g .gn{padding:0 5px}
 /* flex-basis 要給 0，不然瀏覽器會先用「內容寬」決定要不要換行，
    狀態就被擠到第三列去了（卡片也就跟著變高）。 */
 .c{order:5;display:flex;align-items:center;gap:4px;min-width:0;flex:1 1 0;
    font-size:12px;line-height:1.2}
 .cn{flex:1 1 auto;min-width:2.8em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 .c .px{flex:0 0 auto;font-size:11px;padding:0 2px;margin-left:0;letter-spacing:-.05em}
 /* 手錶只有 198px 寬，「預估入境」四個字就吃掉城市的位置，縮成「入境」
    （手機／電腦維持「預估入境」）*/
 .c .px u{font-size:0}
 .c .px u::after{content:"入境";font-size:9px;letter-spacing:-.04em}
 .st{order:6;flex:0 0 auto;margin-left:auto;font-size:11.5px;padding:1px 3px;letter-spacing:-.04em}
 .bars{display:none}
 /* 41mm 只有 176px 寬，大字要再降一階，不然城市會被吃掉 */
 @media(max-width:190px){
  .r{padding:4px 5px 4px 9px;gap:1px 4px}
  b.t{font-size:20px} .f{font-size:24px} .g{font-size:16px} .g .gn{padding:0 4px}
  .c{font-size:11px} .cn{min-width:2.6em}
  .c .px{font-size:9.5px;padding:0 2px} .c .px u::after{font-size:7.5px}
  .st{font-size:10px;padding:1px 2px}
 }
 /* 手錶的按鍵：加大、加粗、字不要黑的 */
 .btn{min-height:52px;font-size:17px;font-weight:900;letter-spacing:-.03em;padding:8px 4px}
 .btn.half,.btn.cat{font-size:15.5px}
 .btn.zone,.btn.pre{font-size:14px;padding:8px 1px}
 .btn.nav{font-size:19px} .btn.mid{font-size:15.5px}
 #gextra{display:none}              /* 更新／開會時間：手錶不顯示 */
 .btn.rl{display:none}              /* 產生版的更新鍵同理 */
}
/* 選取中的分點鍵：改成「亮字＋亮框＋外發光」，不要黑字壓在亮底上 */
.btn.c40.on,.cat.cs0.on{background:rgba(0,239,212,.16);border-color:#00EFD4;color:#4DF6E2;
 box-shadow:inset 0 0 0 1px #00EFD4,0 0 16px -3px rgba(0,239,212,.9)}
.btn.c53.on,.cat.cs1.on{background:rgba(255,46,110,.16);border-color:#FF2E6E;color:#FF7FA3;
 box-shadow:inset 0 0 0 1px #FF2E6E,0 0 16px -3px rgba(255,46,110,.9)}
.btn.ct1.on,.cat.cs2.on{background:rgba(167,155,196,.16);border-color:#A79BC4;color:#D3C8EC;
 box-shadow:inset 0 0 0 1px #A79BC4}
.btn.ct2.on,.cat.cs3.on{background:rgba(255,255,255,.09);border-color:#8d99a9;color:#DDE3EA;
 box-shadow:inset 0 0 0 1px #8d99a9}
/* 按鍵整體：大一點、粗一點 */
.btn{font-weight:900}
.cn{font-style:normal}

/* 狀態欄不給死寬度：字多長就撐多寬，中間那欄讓位，不會壓到城市／人數 */
.st{min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis}
.c{min-width:0}
@media(min-width:341px) and (max-width:619px){
 .r{grid-template-columns:96px minmax(0,1fr) minmax(70px,max-content)}
}
@media(max-width:400px) and (min-width:341px){
 .r{grid-template-columns:86px minmax(0,1fr) minmax(62px,max-content)}
}
@media(min-width:620px){
 .r{grid-template-columns:92px 134px 66px 78px minmax(0,1fr) minmax(64px,max-content)}
}
`;


/* 表定今天、但延誤到隔天才會落地 */

/* 「隱藏抵達」留 30 分鐘才藏：班機落地到客人走出來還有一段時間，
   馬上藏掉等於自己把還要接的班機弄不見。
   這份是預先產生的，所以用產生當下的時刻算（每 5 分鐘重算一次）。 */
const DONE_KEEP = 30;
function doneOld(f) {
  if (!statusOf(f).done) return false;
  const d = new Date(), nowM = d.getHours() * 60 + d.getMinutes();
  const p = (hhmm(f.RTime) || hhmm(f.OTime)).split(':');
  let t = (+p[0]) * 60 + (+p[1]);
  if (isNextDay(f)) t += 1440;
  let ago = nowM - t;
  if (ago < -720) ago += 1440;      /* 跨午夜 */
  else if (ago < 0) ago = 0;        /* 時刻在未來卻標成已到：當作剛到，留著 */
  return ago > DONE_KEEP;
}
function isNextDay(f) {
  const rd = hhmm(f.RTime) ? (f.RDate || f.ODate) : f.ODate;
  return !!(f.ODate && rd && rd > f.ODate);
}

function renderPage(flights, preset, shopKey, hide, err, full) {
  const [t1, t2, winLabel] = presetOf(preset).win();
  const codes = new Set(shopKey);

  const rows = flights
    .filter(f => {
      if (!String(f.Gate || '').trim()) return false;
      const t = hhmm(f.RTime) || hhmm(f.OTime);
      if (!full && t >= '06:00' && t <= '13:30') return false;   /* 一般版固定排除，解封印版不擋 */
      /* 延誤跨過午夜的班機（表定今天、實際落到隔天）掛在當天最後一段，不然會整班消失 */
      if (isNextDay(f)) { if (preset !== 'h18') return false; }
      else if (t < t1 || t > t2) return false;
      if (!codes.has(shopOf(f))) return false;
      if (hide && doneOld(f)) return false;
      return true;
    })
    .sort((a, b) => {
      const ta = hhmm(a.RTime) || hhmm(a.OTime), tb = hhmm(b.RTime) || hhmm(b.OTime);
      return (isNextDay(a) ? 1 : 0) - (isNextDay(b) ? 1 : 0)
          || ta.localeCompare(tb)
          || (noGo(a) ? 1 : 0) - (noGo(b) ? 1 : 0)                    /* 已到／取消的排後面 */
          || (paxOf(b).inn || 0) - (paxOf(a).inn || 0)                /* 再比入境人數 */
          || hhmm(a.OTime).localeCompare(hhmm(b.OTime));
    });
  const cards = rows.map(f => {
    const st = statusOf(f);
    const sch = hhmm(f.OTime), act = hhmm(f.RTime);
    let big, tc, sub;
    if (act) {
      const d = toMin(f.RTime) - toMin(f.OTime) + (isNextDay(f) ? 1440 : 0);
      big = act;
      tc  = d > 0 ? 'late' : (d < 0 ? 'early' : 'same');
      sub = '表定' + (d ? (d > 0 ? ' +' : ' −') + Math.abs(d) : '');
    } else { big = sch; tc = 'plan'; sub = '表定'; }
    if (isNextDay(f)) sub = '隔日 · ' + sub;

    const shop = shopOf(f);
    const eta  = toMin(big) - nowMin;
    const cls  = st.done ? 'done' : ((eta >= 0 && eta <= 45) ? 'soon' : '');
    const tg   = TAG[shop];

    const rowCls = shop === '40' ? ' r40' : (shop === '53' ? ' r53' : (shop === 't1' ? ' rYA' : (shop === 't2' ? ' rYB' : '')));   /* 10/19：YA 萊姆綠、YB 靛藍 */
    const zg = String(f.Gate || '').trim().charAt(0).toUpperCase();
    return `<div class="r ${cls}${rowCls}" data-z="${zg}" data-fn="${esc(f.flightCode || '')}" data-o="${sch}">
<b class="t t-${tc}">${big}${isNextDay(f) ? '<i class="nd">隔日</i>' : ''}</b><span class="f">${esc(fno4(f.flightCode || ''))}${flagCell(f)}</span><span class="g">${String(f.Gate || '').trim() ? `<b class="gn">${esc(f.Gate)}</b>` : ''}</span>
<span class="tag ${tg.cls}">${tg.txt}</span><span class="c"><i class="cn">${esc(f.CityName)}</i>${paxHtml(f)}</span><span class="st b-${st.cls}">${st.txt}</span>
</div>`;
  }).join('');

  const btn = (href, label, on, cls) => `<a class="btn${cls ? ' ' + cls : ''}${on ? ' on' : ''}" href="${href}">${label}</a>`;

  const cur = new Set(shopKey);
  const idOf = set => comboId(CATS.map(c => c.id).filter(id => set.has(id)));

  /* 捷徑：全部 / 只看我的兩點 */
  const shortcut =
      btn(fileFor(preset, ALL_ID,  hide, full), '全部',     idOf(cur) === ALL_ID,  'half')
    + btn(fileFor(preset, MINE_ID, hide, full), '2140+2153', idOf(cur) === MINE_ID, 'half');

  /* 複選：點一下加入／移除該分類。只剩一個時不讓取消（連回自己）。 */
  const catBtns = CATS.map(c => {
    const on = cur.has(c.id);
    const next = new Set(cur);
    if (on) next.delete(c.id); else next.add(c.id);
    const target = next.size ? idOf(next) : idOf(cur);
    return btn(fileFor(preset, target, hide, full), (on ? '✓ ' : '　') + c.label, on, 'half c' + c.id);
  }).join('\n');

  const presetBtns = (full ? PRESETS_FULL : PRESETS)
    .map(p => btn(fileFor(p.id, idOf(cur), hide, full), p.label, p.id === preset, 'pre')).join('\n');
  const hideBtn = btn(fileFor(preset, idOf(cur), !hide, full), hide ? IC('show') + ' 全部顯示' : IC('hide') + ' 隱藏抵達', hide, 'half');
  const zoneBtns = ['A','B','C','D'].map(z => `<span class="btn zone on" data-z="${z}">✓ ${z}區</span>`).join('\n');
  /* 跟其他按鈕同尺寸的更新鍵（點自己＝重新載入最新一份） */
  const reloadBtn = btn(fileFor(preset, idOf(cur), hide, full),
                        IC('refresh') + ' 更新 ' + stamp + '<i id="age"></i>', false, 'half rl');

  /* 來源全倒時，這一頁只能是空的（它是事先算好的）。
     不要只丟一句「失敗」讓人乾瞪眼——直接給一顆大按鍵跳到即時版，手錶自己讀得到 TDX。 */
  const body = err
    ? `<div class="msg err">這份是事先算好的，<b>這次抓資料失敗所以是空的</b><br>
        <small>${esc(err)}</small><br><br>
        ${btn(full ? 'wtdxall.html' : 'wtdx.html', IC('signal') + ' 改看即時版（手錶讀得到）', false, 'live')}
        <br><small style="opacity:.7">即時版是手錶自己連 TDX，不吃這份快照</small></div>`
    : (rows.length
        ? cards
        : `<div class="msg">這個區間沒有符合的班機${hide ? '<br><small>（已隱藏抵達超過 30 分的班機）</small>' : ''}</div>`);

  return `<!DOCTYPE html>
<html lang="zh-Hant"><head><script>/* 12/2：12/10 00:00（台灣時間）起舊網址自動轉走：iPhone／iPad → App Store 下載 App；Apple Watch（小螢幕）→ moved.html 說明頁；其他（Android、電腦）→ tpeboard.com/test.html。網址加 ?stay=1 可以留在舊網址（測試用） */(function(){try{if(Date.now()<Date.parse('2026-12-10T00:00:00+08:00')||/[?&]stay=1/.test(location.search))return;if(/moved\.html$/.test(location.pathname))return;var u=navigator.userAgent,s=Math.min(screen.width||999,screen.height||999);if(/Watch/.test(u)||s<=340){location.replace('moved.html');return;}if(/iP(hone|ad|od)/.test(u)||(/Macintosh/.test(u)&&navigator.maxTouchPoints>0)){location.replace('https://apps.apple.com/tw/app/id6835178181');return;}location.replace('https://tpeboard.com/test.html');}catch(e){}})();</script>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" href="icon-192.png">
<link rel="apple-touch-icon" href="icon-180.png">
<link rel="manifest" href="${full ? 'app-watchall.webmanifest' : 'app-watch.webmanifest'}">
<meta name="apple-mobile-web-app-title" content="${full ? '韋 手錶全' : '韋 手錶'}">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="theme-color" content="#0b0d10">
<meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate">
<meta http-equiv="Pragma" content="no-cache">
<meta http-equiv="Expires" content="0">
<title>班機手錶版 ${winLabel}</title>
<style>${CSS}${YAYB_CSS}</style></head><body class="${full ? 'full' : ''}" data-b="${buildEpoch}" data-day="${todayISO}" data-c="${idOf(cur)}" data-p="${preset}" data-h="${hide ? 1 : ''}" data-x="${full ? 'a' : 'w'}">
${SPRITE}
<div id="fab">
  <div class="fabrow">
    <button class="fabb" id="fTop">${IC('up')}</button>
    <a class="fabb" id="fNow" href="${fileFor(preset, idOf(cur), hide, full)}">${IC('timer')} 現在</a>
    <a class="fabb" id="fGo" href="${fileFor(preset, idOf(cur), hide, full)}">${IC('refresh')}</a>
  </div>
  <div class="fclock" id="fClock">--:--</div>
</div>

<div class="mk">
  <b>小韋製作</b>
  <i>${IC('alert')} 未經同意請勿私自轉傳</i>
</div>
<a class="hd" href="${fileFor(preset, idOf(cur), hide, full)}"><b>${IC('land')} 班機手錶版${full ? ' ' + IC('unlock') : ''}</b><span>${todayLabel} ${presetOf(preset).label}</span><span class="u">${stamp} ↻</span></a>
<div id="stale" hidden></div>
<div class="grp">${presetBtns}</div>
<div class="grp s">${catBtns}</div>
<div class="grp">${shortcut}</div>
<div class="grp s">${zoneBtns}</div>
<div class="grp s">${hideBtn}${reloadBtn}</div>
<div class="sep"></div>
${body}
<div class="notice">${IC('alert')} 僅供參考，<b>以現場為準</b><br>
${IC('users')} <b>預估入境</b>＝推估的查驗人數（已扣轉機），約 ±15%<br>
負載條 <i class="bars lv1"><i></i><i></i><i></i></i> 未滿150　<i class="bars lv2"><i></i><i></i><i></i></i> 150–250　<i class="bars lv3"><i></i><i></i><i></i></i> 超過250<br>
${full
  ? IC('unlock') + ' 這是解封印版，<b>06:00–13:30 也會顯示</b>　<a class="lk" href="watch-static.html">' + IC('lock') + ' 回一般版</a>'
  : '本頁固定不顯示 06:00–13:30 的班機'}</div>
<div class="foot">本頁預先產生、<b>不連網</b>，${stamp} 為抓取時刻<br>
<b>先看「幾分前」再決定要不要信登機門</b>　點標題可重新載入<br><br><a class="tst" href="wtest.html">連線測試</a></div>
<script>
/* 現在時間：整分鐘才更新一次（一分鐘只寫一次字，不會像以前的輪詢那樣卡捲動）。
   螢幕暗掉就停，亮起來立刻補上正確的時間。 */
(function(){
  var el=document.getElementById('fClock'); if(!el) return;
  var tid=0;
  function pad(n){ return (n<10?'0':'')+n; }
  function tick(){
    var d=new Date();
    el.textContent=pad(d.getHours())+':'+pad(d.getMinutes());
    clearTimeout(tid);
    tid=setTimeout(tick,(60-d.getSeconds())*1000-d.getMilliseconds()+60);
  }
  document.addEventListener('visibilitychange',function(){
    if(document.hidden) clearTimeout(tid); else tick();
  });
  tick();
})();
/* 只做兩件事，都不連外網（手錶只擋跨網域連線，一般 JavaScript 可以跑）：
   1. 讓每個連結每次都帶不一樣的網址參數 → 手錶就不會拿舊的快取充數
   2. 算這份資料放了幾分鐘，超過就變色警告                              */
(function(){
  try{
    var now = Date.now();
    var v = '?v=' + now;
    var a = document.getElementsByTagName('a');
    for (var i = 0; i < a.length; i++){
      var h = a[i].getAttribute('href') || '';
      if (h.indexOf('.html') > -1) a[i].setAttribute('href', h.split('?')[0] + v);
    }
    /* 浮動快捷鍵：置頂／跳到現在的時段／重新載入 */
    var fab=document.getElementById('fab');
    var bd=document.body, cid=bd.getAttribute('data-c')||'', hid=bd.getAttribute('data-h')?'-h':'',
        cp=bd.getAttribute('data-p')||'';
    var nd=new Date(), hh=nd.getHours(), px=bd.getAttribute('data-x')||'w';
    var np=hh<6?'h00':((px==='a'&&hh*60+nd.getMinutes()<810)?'h06':(hh<18?'h13':'h18'));
    var fN=document.getElementById('fNow');
    if(fN){
      fN.setAttribute('href',px+'-'+np+'-'+cid+hid+'.html'+v);
      if(np===cp) fN.className='fabb on';
    }
    var fT=document.getElementById('fTop');
    if(fT) fT.addEventListener('click',function(){
      try{ window.scrollTo({top:0,behavior:'smooth'}); }catch(e){ window.scrollTo(0,0); }
    });

    /* A–D 區篩選（純本頁 JavaScript，不用連線） */
    var zs={A:1,B:1,C:1,D:1};
    function zApply(){
      var rs=document.querySelectorAll('.r[data-z]');
      for(var i=0;i<rs.length;i++){
        var z=rs[i].getAttribute('data-z');
        rs[i].style.display=(/[A-D]/.test(z)&&!zs[z])?'none':'';
      }
      var bs=document.querySelectorAll('.btn.zone');
      for(var j=0;j<bs.length;j++){
        var zz=bs[j].getAttribute('data-z');
        bs[j].className='btn zone'+(zs[zz]?' on':'');
        bs[j].textContent=(zs[zz]?'✓ ':'　')+zz+'區';
      }
    }
    var zbs=document.querySelectorAll('.btn.zone');
    for(var k=0;k<zbs.length;k++){
      (function(el){
        el.addEventListener('click',function(){
          var z=el.getAttribute('data-z'), cnt=0;
          for(var key in zs) if(zs[key]) cnt++;
          if(zs[z]&&cnt<=1) return;
          zs[z]=!zs[z]; zApply();
        });
      })(zbs[k]);
    }
    var b = +(document.body.getAttribute('data-b') || 0);
    var el = document.getElementById('age');
    var m = b ? Math.floor((now - b) / 60000) : 0;
    if (m < 0) m = 0;
    function ageTxt(x){
      if (x < 1) return '剛更新';
      if (x < 60) return x + '分前';
      var h = Math.floor(x / 60), r = x % 60;
      return h + '小時' + (r ? r + '分' : '') + '前';
    }
    if (b && el){
      el.textContent = '· ' + ageTxt(m);
      if (m >= 45) el.className = 'dead';
      else if (m >= 20) el.className = 'old';
    }
    /* 這頁不連網，資料可能是好幾小時前的。超過 30 分鐘就用一整條紅帶講清楚，
       不要只靠角落那個小字。 */
    var sb = document.getElementById('stale');
    if (b && sb && m >= 30){
      sb.innerHTML = '資料是 <b>' + ageTxt(m) + '</b> 抓的'
        + '<br>正在跟 TDX 對時間和登機門…';
      if (m >= 120) sb.className = 'bad';
      sb.hidden = false;
    }

    /* ── 每次開頁都跟 TDX 對一次時間／登機門／狀態 ────────────────────
       原本只在「資料超過 30 分鐘」才對，但 GitHub 的排程實際上常常
       隔好幾個小時才跑一次，等於每次開都是舊的，那就乾脆每次都對。
       畫面已經先出來了，這只是事後補正：抓不到、逾時、格式怪都維持原樣，
       絕不會讓這一頁開不出來或卡住。只抓一次，沒有定時輪詢。
       為了不把 TDX 的免登入額度打爆，兩分鐘內重開會直接用上次的結果，不再連線。 */
    if (b && m >= 2) tdxPatch();

    function tdxPatch(){
      var day = document.body.getAttribute('data-day') || '';
      var box = document.getElementById('stale');
      if (!day) return;
      /* 先看看兩分鐘內有沒有抓過，有就直接拿來用（省一次連線、也更快出來） */
      try{
        var c = JSON.parse(localStorage.getItem('tdxCache') || 'null');
        if (c && c.day === day && (Date.now() - c.t) < 120000 && c.d && c.d.length){
          apply(c.d, true); return;
        }
      }catch(e){}
      var url = 'https://tdx.transportdata.tw/api/basic/v2/Air/FIDS/Airport/Arrival/TPE'
              + '?%24format=JSON'
              + '&%24select=FlightNumber,AirlineID,ScheduleArrivalTime,EstimatedArrivalTime,'
              + 'ActualArrivalTime,Gate,ArrivalRemark'
              + '&%24filter=' + encodeURIComponent("date(FlightDate) eq " + day + " and Terminal eq '2'")
              + '&nc=' + now;
      var over = false;
      var timer = setTimeout(function(){ if(!over){ over = true; tail('TDX 沒回應，畫面維持原樣'); } }, 8000);
      function finish(fn){ if(over) return; over = true; clearTimeout(timer); try{ fn(); }catch(e){} }
      function tail(t){ if(box){ box.innerHTML += '<br>' + t; } }

      try{
        fetch(url).then(function(r){ return r.ok ? r.json() : null; })
        .then(function(list){ finish(function(){
          if(!list || !list.length){ tail('TDX 沒回傳資料，畫面維持原樣'); return; }
          try{ localStorage.setItem('tdxCache', JSON.stringify({ day: day, t: Date.now(), d: list })); }catch(e){}
          apply(list);
        }); })['catch'](function(){ finish(function(){ tail('TDX 連不到，畫面維持原樣'); }); });
      }catch(e){ finish(function(){}); }

      function hm(s){ var x=String(s||'').match(/T(\\d\\d:\\d\\d)/); return x?x[1]:''; }
      function toMin(t){ var q=String(t||'').split(':'); return (+q[0])*60+(+q[1]); }
      function fkey(c){
        var s=String(c||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
        var x=s.match(/^([A-Z]*)0*(\\d+)$/); return x?(x[1]+x[2]):s;
      }
      function esc2(s){ return String(s==null?'':s).replace(/[&<>]/g,function(c){
        return {'&':'&amp;','<':'&lt;','>':'&gt;'}[c]; }); }
      function stOf(p){
        var r = p.rm || '';
        if(/取消/.test(r))           return {txt:'取消', cls:'bad',  done:false};
        if(/抵達|已到|降落/.test(r)) return {txt:'已到', cls:'ok',   done:true };
        if(/延誤|延遲/.test(r))      return {txt:'延遲', cls:'warn', done:false};
        if(/更改|變更/.test(r)){
          var d = (p.act && p.sch) ? (toMin(p.act)-toMin(p.sch)) : 0;
          return {txt: d<0?'提早':(d>0?'延遲':'時間更新'), cls: d<0?'early':'warn', done:false};
        }
        if(/準時/.test(r))           return {txt:'準時', cls:'info', done:false};
        return {txt:'預計', cls:'none', done:false};
      }

      function apply(list, fromCache){
        var map={}, i;
        for(i=0;i<list.length;i++){
          var r=list[i];
          var k=fkey(String(r.AirlineID||'')+String(r.FlightNumber||''));
          var sc=hm(r.ScheduleArrivalTime);
          if(!k||!sc) continue;
          if(!map[k]) map[k]=[];
          map[k].push({ sch:sc, act:hm(r.ActualArrivalTime)||hm(r.EstimatedArrivalTime),
                        gate:String(r.Gate||'').trim(), rm:String(r.ArrivalRemark||'') });
        }
        var rows=document.querySelectorAll('.r[data-fn]'), hit=0, chg=0;
        var nowM=(function(){ var x=new Date(); return x.getHours()*60+x.getMinutes(); })();
        for(i=0;i<rows.length;i++){
          var row=rows[i], cs=map[fkey(row.getAttribute('data-fn'))];
          if(!cs) continue;
          var o=row.getAttribute('data-o')||'', pick=cs[0], bd=99999, j;
          for(j=0;j<cs.length;j++){
            var d=Math.abs(toMin(cs[j].sch)-toMin(o));
            if(d<bd){ bd=d; pick=cs[j]; }
          }
          if(bd>180) continue;              /* 差太多＝對錯班了，寧可不改 */
          hit++;
          if(patchRow(row,pick,nowM)) chg++;
        }
        try{ zApply(); }catch(e){}
        if(box){
          var t=new Date();
          box.className='ok';
          box.innerHTML='已用 <b>TDX 即時資料</b>校對過（'
            + (t.getHours()<10?'0':'') + t.getHours() + ':' + (t.getMinutes()<10?'0':'') + t.getMinutes()
            + (fromCache ? '，兩分鐘內的快取' : '') + '）<br>對到 ' + hit + ' 班，其中 ' + chg + ' 班有變動'
            + '<br><small>人數推估仍是 ' + ageTxt(m) + '抓的</small>';
          box.hidden=false;
        }
      }

      function patchRow(row,p,nowM){
        var changed=false;
        var big = p.act || p.sch;
        var tEl = row.getElementsByTagName('b')[0];
        if(tEl && tEl.className.indexOf('t')===0 && big){
          var keepNd = row.getElementsByClassName('nd').length>0;
          var old=(tEl.textContent||'').replace(/[^0-9:]/g,'').slice(0,5);
          if(old!==big) changed=true;
          var tc='plan';
          if(p.act && p.sch){ var d=toMin(p.act)-toMin(p.sch); tc = d>0?'late':(d<0?'early':'same'); }
          tEl.className='t t-'+tc;
          tEl.innerHTML=big+(keepNd?'<i class="nd">隔日</i>':'');
        }
        var gEl=row.getElementsByClassName('g')[0];
        if(gEl){
          var og=(gEl.textContent||'').trim();
          if(og!==p.gate) changed=true;
          gEl.innerHTML = p.gate ? '<b class="gn">'+esc2(p.gate)+'</b>' : '';
          row.setAttribute('data-z', p.gate?p.gate.charAt(0).toUpperCase():'');
        }
        var st=stOf(p), sEl=row.getElementsByClassName('st')[0];
        if(sEl){
          if((sEl.textContent||'').trim()!==st.txt) changed=true;
          sEl.className='st b-'+st.cls;
          sEl.textContent=st.txt;
        }
        var base=row.className.replace(/\\s*\\b(done|soon)\\b/g,'');
        var eta = big ? (toMin(big)-nowM) : 9999;
        var soon = !st.done && st.txt!=='取消' && eta>=0 && eta<=45;   /* 取消的不該發光 */
        row.className = base + (st.done?' done':(soon?' soon':''));
        return changed;
      }
    }

  }catch(e){}
})();
</script>
</body></html>`;
}


/* 轉址頁：手錶版併進 TDX 版之後，舊網址／舊書籤／加到主畫面的圖示都還要能用。
   meta refresh 當保險，JS 走 replace 才不會在上一頁堆一筆（按返回不會又彈回來）。
   沒有 JS 也看得到一條可以點的連結。 */
function redirectTo(to){
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta http-equiv="refresh" content="0;url=${to}">
<title>前往班機版</title>
<style>html,body{height:100%}body{margin:0;display:flex;align-items:center;justify-content:center;
background:#070A0F;color:#9AA3B0;font-family:-apple-system,"PingFang TC",system-ui,sans-serif;
font-size:14px;text-align:center;padding:16px}
a{color:#00EFD4;font-weight:800}</style></head>
<body><div>手錶版已經併進來了，正在前往…<br><br><a href="${to}">沒跳過去的話點這裡</a></div>
<script>location.replace('${to}');</script></body></html>`;
}

/* ---------- 主程式 ---------- */
/* ───────────── 解封印版：把「固定不顯示 06:00–13:30」拿掉，另存一份 ─────────────
   直接吃 repo 裡的 index.html / wtdx.html 再做字串取代，所以那兩個檔怎麼改，
   解封印版都會跟著變，不會有兩份程式碼各改各的問題。
   任何一條規則對不上就整份跳過並印出警告，正常版不受影響。            */
const T1EXTRA = '<option value="06:00">06 時</option><option value="07:00">07 時</option><option value="08:00">08 時</option><option value="09:00">09 時</option><option value="10:00">10 時</option><option value="11:00">11 時</option><option value="12:00">12 時</option><option value="13:00">13 時</option>';
const T2EXTRA = '<option value="06:59">07 時</option><option value="07:59">08 時</option><option value="08:59">09 時</option><option value="09:59">10 時</option><option value="10:59">11 時</option><option value="11:59">12 時</option><option value="12:59">13 時</option><option value="13:29">13:30</option>';

const UNLOCK = {
  'index.html': { out: 'all.html', rules: [
    ['<title>班機網頁版 · 2140 / 2153</title>', '<title>班機網頁版 · 全時段</title>', 1],
    ['<link rel="manifest" href="app.webmanifest">', '<link rel="manifest" href="app-all.webmanifest">', 1],
    ['img/og-arr.jpg', 'img/og-all.jpg', 2],
    ['content="入境班機 · 2140 / 2153"', 'content="入境班機 · 全時段"', 1],
    ['T2arrival21402153/index.html">', 'T2arrival21402153/all.html">', 1],
    ['content="韋 班機"', 'content="韋 全時段"', 1],
    ['班機網頁版 2140 / 2153</h1>', '班機網頁版 · 全時段</h1>', 1],
    ['      <span class="chip" data-t="13:30" data-e="17:59">13:30–18</span>\n',
     '      <span class="chip" data-t="06:00" data-e="13:29">06–13:30</span>\n'
   + '      <span class="chip" data-t="13:30" data-e="17:59">13:30–18</span>\n', 1],
    ['<option value="05:00">05 時</option><option value="13:30">13:30</option>',
     '<option value="05:00">05 時</option>' + T1EXTRA + '<option value="13:30">13:30</option>', 1],
    ['<option value="05:59">06 時</option><option value="13:59">14 時</option>',
     '<option value="05:59">06 時</option>' + T2EXTRA + '<option value="13:59">14 時</option>', 1],
    ["      if(t>='06:00'&&t<='13:30') return;          /* 固定排除 06:00–13:30 */\n", '', 2],
    ['　·　不含06:00–13:30', '　·　全時段', 2],
    ['    本頁固定不顯示 06:00–13:30 的班機\n',
     '    這是解封印版，<b>06:00–13:30 的班機也會顯示</b>　<a class="lk" href="index.html"><svg class="ic" viewBox="0 0 24 24"><use href="#i-lock"/></svg> 回一般版</a>\n', 1],
  ]},
  /* 11/4：出境也有全時段版（depall.html），規則照入境的抄 */
  'depart.html': { out: 'depall.html', rules: [
    ['<title>出境班機 · 2140 / 2153</title>', '<title>出境班機 · 全時段</title>', 1],
    ['<link rel="manifest" href="app-dep.webmanifest">', '<link rel="manifest" href="app-depall.webmanifest">', 1],
    ['content="出境班機 · 2140 / 2153"', 'content="出境班機 · 全時段"', 1],
    ['T2arrival21402153/depart.html">', 'T2arrival21402153/depall.html">', 1],
    ['content="韋 班機"', 'content="韋 出境全"', 1],
    ['出境班機 2140 / 2153</h1>', '出境班機 · 全時段</h1>', 1],
    ['      <span class="chip" data-t="13:30" data-e="17:59">13:30–18</span>\n',
     '      <span class="chip" data-t="06:00" data-e="13:29">06–13:30</span>\n'
   + '      <span class="chip" data-t="13:30" data-e="17:59">13:30–18</span>\n', 1],
    ['<option value="05:00">05 時</option><option value="13:30">13:30</option>',
     '<option value="05:00">05 時</option>' + T1EXTRA + '<option value="13:30">13:30</option>', 1],
    ['<option value="05:59">06 時</option><option value="13:59">14 時</option>',
     '<option value="05:59">06 時</option>' + T2EXTRA + '<option value="13:59">14 時</option>', 1],
    ["      if(t>='06:00'&&t<='13:30') return;          /* 固定排除 06:00–13:30 */\n", '', 2],
    ['　·　不含06:00–13:30', '　·　全時段', 2],
    ['    本頁固定不顯示 06:00–13:30 的班機\n',
     '    這是解封印版，<b>06:00–13:30 的班機也會顯示</b>　<a class="lk" href="depart.html"><svg class="ic" viewBox="0 0 24 24"><use href="#i-lock"/></svg> 回一般版</a>\n', 1],
  ]},
  'wtdx.html': { out: 'wtdxall.html', rules: [
    ['<title>班機TDX版 · 即時</title>', '<title>班機TDX版 · 全時段</title>', 1],
    ['content="韋 TDX"', 'content="韋 TDX全"', 1],
    ['<link rel="manifest" href="app-tdx.webmanifest">',
     '<link rel="manifest" href="app-tdxall.webmanifest">', 1],
    ['img/og-watch.jpg', 'img/og-watchall.jpg', 2],
    ['content="手錶版 · 2140 / 2153"', 'content="手錶版 · 全時段"', 1],
    ['T2arrival21402153/wtdx.html">', 'T2arrival21402153/wtdxall.html">', 1],
    ['<use href="#i-land"/></svg> 入境班機</b>', '<use href="#i-land"/></svg> 入境全時段</b>', 1],   /* 11/4：手錶標題改名 */
    ['.btn.zone,.btn.pre{flex:1 1 22%;font-size:12.5px;padding:8px 1px;letter-spacing:-.03em}',
     '.btn.zone,.btn.pre{flex:1 1 22%;font-size:12.5px;padding:8px 1px;letter-spacing:-.03em}\n'
   + '.btn.pre{flex:1 1 46%;font-size:13.5px;padding:8px 3px;letter-spacing:-.02em}', 1],
    ["    if(t>='06:00'&&t<='13:30') return false;   /* 固定排除 06:00–13:30 */\n", '', 1],
    ["      if(t>='06:00'&&t<='13:30') return;\n", '', 1],
    ["h<6 ? ['00:00','05:59'] : (h<18 ? ['13:30','17:59'] : ['18:00','23:59'])",
     "h<6 ? ['00:00','05:59'] : (nowMin()<810 ? ['06:00','13:29'] : (h<18 ? ['13:30','17:59'] : ['18:00','23:59']))", 2],
    ['function autoWin(){\n',
     'function nowMin(){ var d=new Date(); return d.getHours()*60+d.getMinutes(); }\n'
   + 'function autoWin(){\n', 1],
    ['var NX_SKIP_DAY=true;', 'var NX_SKIP_DAY=false;', 1],
    ['本頁固定不顯示 06:00–13:30 的班機<br>\n',
     '這是解封印版，<b>06:00–13:30 也會顯示</b>　<a class="lk" href="wtdx.html"><svg class="ic" viewBox="0 0 24 24"><use href="#i-lock"/></svg> 回一般版</a><br>\n', 1],
  ]},
};

async function writeUnlocked() {
  for (const [src, cfg] of Object.entries(UNLOCK)) {
    let t;
    try { await access(src); t = await readFile(src, 'utf8'); }
    catch { console.log('找不到 ' + src + '，略過解封印版'); continue; }
    let bad = '';
    for (const [a, b, want] of cfg.rules) {
      const hit = t.split(a).length - 1;
      if (hit !== want) { bad = `「${a.trim().slice(0, 40)}」出現 ${hit} 次，預期 ${want} 次`; break; }
      t = t.split(a).join(b);
    }
    if (bad) { console.log(`⚠️ ${cfg.out} 沒產生：${bad}（${src} 改過了，請更新 UNLOCK 規則）`); continue; }
    await writeFile(join(OUT, cfg.out), t, 'utf8');
    console.log('已產生 ' + cfg.out);
  }
}

async function main() {
  /* 離峰時段（02:00–13:00）只在整點跑一次。
     直接結束、不產生 dist，workflow 會跳過部署，線上維持上一份，不會被清空。 */
  /* 11/15：GitHub 排程實際上幾個小時才跑一次，跑的時候常常不是整點，以前就整輪跳過，快照一停就是十幾小時。
     改成看「線上那份是多久以前部署的」：超過 50 分鐘就照樣更新，不管現在幾分。 */
  let skip = SKIP;
  if (skip) {
    try {
      const r = await fetch('https://xsos32-design.github.io/T2arrival21402153/data.json?cb=' + Date.now(), { method: 'HEAD', signal: AbortSignal.timeout(8000) });
      const lm = Date.parse(r.headers.get('last-modified') || '');
      const age = isNaN(lm) ? Infinity : (Date.now() - lm) / 60000;
      console.log(`線上快照是 ${isFinite(age) ? Math.round(age) + ' 分鐘' : '不知道多久'}前部署的`);
      if (age >= 50) { skip = false; console.log('超過 50 分鐘沒更新 → 這輪照樣更新'); }
    } catch (e) { skip = false; console.log('查不到線上快照時間 → 這輪照樣更新'); }
  }
  if (skip) {
    console.log(`⏭️ ${stamp} 這一輪不抓資料也不重新部署（線上那份還很新）`);
    if (process.env.GITHUB_OUTPUT) {
      await writeFile(process.env.GITHUB_OUTPUT, 'skip=true\n', { flag: 'a' });
    }
    return;
  }
  console.log(`▶️ ${stamp}　${HOURLY ? '整點輪：今天＋明天＋出境班表＋機場名' : '半點輪：只抓今天的到站'}　離峰=${QUIET ? '是' : '否'}`);

  let flights = [], tomorrowSnap = [], err = '';
  const tried = [];
  const why = e => { const c = e && e.cause; return e.message + (c ? '｜' + (c.code || c.message || '') : ''); };

  /* ── 主要來源：TDX（政府官方，國外機房連得到）──
     先用金鑰；金鑰過期或認證失敗就改用匿名查詢再試一次。
     兩次都倒才往下掉到桃機開放資料。 */
  for (const mode of ['anon', 'key']) {   /* 10/29：先匿名（不吃點數），不行才用金鑰 */
  if (flights.length) break;
  try {
    const auth = mode === 'key' ? await tdxAuth() : '';
    const names = await tdxNames(auth);
    const nameOf = id => names[id] || id || '';
    /* 隔日那段只有「現在起6小時」跨日備援會用到，整點抓一次就夠。
       平常只抓今天 → 筆數少一半，流量也少一半。 */
    const arrFilter = HOURLY
      ? `date(FlightDate) ge ${todayISO} and date(FlightDate) le ${tomorrowISO} and IsCargo eq false`
      : `date(FlightDate) eq ${todayISO} and IsCargo eq false`;
    const arrURL = tdxURL('Arrival', arrFilter, ARR_SEL);
    const res = await fetch(arrURL, { headers: tdxHeaders(auth) });
    if (!res.ok) throw new Error('TDX 回應 ' + res.status);
    const tmD0 = new Date(nowTPE.getTime() + 86400000);
    const tomorrow0 = tmD0.getUTCFullYear() + '/' + pad(tmD0.getUTCMonth() + 1) + '/' + pad(tmD0.getUTCDate());
    const listAll = (await res.json())
      /* 貨機已經在 TDX 那端濾掉了 */
      .map(f => fromTDX(f, nameOf))
      .filter(f => f.OTime);
    const list = listAll.filter(f => f.ODate === today);
    if (!list.length) throw new Error('TDX 回傳 0 筆今日到站');
    flights = mergeCodeshare(list);
    const tomorrowSnapPre = mergeCodeshare(listAll.filter(f => f.ODate === tomorrow0));
    /* 出境班表：只拿來推估轉機比例，本來就是估的，一小時更新一次就夠。
       每次都抓等於白白多花 150KB × 288 次／天。 */
    if (!HOURLY) { DEPS = []; console.log('⏭️ 這一輪不抓出境班表（整點那一輪才抓），轉機推估沿用時段判斷'); }
    else try {
      const depURL = tdxURL('Departure', `date(FlightDate) eq ${todayISO} and IsCargo eq false`, DEP_SEL);
      const rd = await fetch(depURL, { headers: tdxHeaders(auth) });
      if (!rd.ok) throw new Error('回應 ' + rd.status);
      const rawDep = await rd.json();
      const dOf = x => String(x || '').split('T')[0].replace(/-/g, '/');
      /* 只留「當天」：跨午夜的銜接靠下面的 +1440 處理，多帶一天會讓每班都被重複算 */
      const dayDep = rawDep.filter(f => dOf(f.ScheduleDepartureTime || f.FlightDate) === today);
      /* TDX 的出境班表每個共掛班號各自一列，同一架飛機會被算好幾次。
         同時間＋同目的地＝同一班，只留在桃機班次最多的那家（多半就是實際執飛的）。 */
      const cnt = {};
      for (const f of dayDep) { const a = String(f.AirlineID || '').toUpperCase(); cnt[a] = (cnt[a] || 0) + 1; }
      const best = {};
      for (const f of dayDep) {
        const hm = (String(f.ActualDepartureTime || f.EstimatedDepartureTime || f.ScheduleDepartureTime || '').split('T')[1] || '').slice(0, 5);
        const c = String(f.ArrivalAirportID || '').toUpperCase();
        const a = String(f.AirlineID || '').toUpperCase();
        const k = hm + '|' + c;
        if (!best[k] || (cnt[a] || 0) > (cnt[best[k].a] || 0)) best[k] = { a, t: toMin(hm), c };
      }
      DEPS = Object.values(best).filter(x => !isNaN(x.t));
      console.log(`✈️ 出境班表 ${rawDep.length} 列 → 當天 ${dayDep.length} 列 → 併共掛後 ${DEPS.length} 班`);
    } catch (e) { DEPS = []; console.log('⚠️ 出境班表沒抓到，轉機推估沿用時段判斷：' + why(e)); }
    /* 先算好比例存進班機物件，data.json 快照帶著走，手錶版就不用再打一次 TDX */
    for (const f of flights) f.tx = +txRatio(f).toFixed(3);
    for (const f of tomorrowSnapPre) f.tx = +txRatio(f).toFixed(3);
    /* 隔日班機留一份給 data.json 快照 —— wtdx 的「現在起6小時」跨日備援要用 */
    tomorrowSnap = tomorrowSnapPre;
    console.log(`共掛合併：${list.length} 筆 → ${flights.length} 班`);
    console.log(`✅ TDX 成功（${mode === 'key' ? '金鑰' : '匿名'}），抓到 ${flights.length} 筆到站（${today}）`);
    if (mode === 'anon') console.log('ℹ️ 這次走匿名查詢（不吃帳號點數）。金鑰恢復後會自動改回用金鑰。');
  } catch (e) {
    tried.push('TDX(' + mode + ')=' + why(e));
    console.error(`❌ TDX ${mode === 'key' ? '金鑰' : '匿名'} 失敗：` + why(e));
  }
  }

  /* ── 備援：桃機開放資料平台（鎖台灣 IP，國外通常連不到）── */
  if (!flights.length) {
    try {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), 20000);
      const res = await fetch(ODP, { headers: { Accept: 'application/json' }, signal: ac.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error('回應 ' + res.status);
      const list = JSON.parse(await res.text())
        .filter(f => f['方向'] === 'A').map(fromODP)
        .filter(f => f.OTime && f.ODate === today);
      if (!list.length) throw new Error('0 筆');
      flights = list;
      console.log('✅ 備援 odp 成功');
    } catch (e) { tried.push('odp=' + why(e)); }
  }

  if (!flights.length) err = '所有來源都失敗｜' + tried.join('；');

  /* 桃機官方每小時人數：今天＋明天（明天的 19:00 後才有）。抓不到就沿用線上那份 pax.json */
  let OFF = {};
  for (const iso of [todayISO, tomorrowISO]) { const o = await officialPax(iso); if (o) OFF[iso] = o; }
  if (!OFF[todayISO]) {
    try {
      const r = await fetch('https://xsos32-design.github.io/T2arrival21402153/pax.json?cb=' + Date.now());
      const j = r.ok ? await r.json() : null;
      if (j && j.days) for (const k in j.days) if (!OFF[k]) OFF[k] = j.days[k];
      if (OFF[todayISO]) console.log('ℹ️ 官方人數這輪抓不到，沿用線上那份 pax.json');
    } catch {}
  }
  const nCal = calibrate(flights, todayISO, OFF[todayISO]);
  console.log(`👥 官方每小時人數：${Object.keys(OFF).join('、') || '沒有'}；今天校正了 ${nCal} 班`);

  await mkdir(OUT, { recursive: true });

  let n = 0;
  for (const full of [false, true]) {
    for (const p of (full ? PRESETS_FULL : PRESETS)) {
      for (const ids of COMBOS) {
        for (const hide of [false, true]) {
          await writeFile(join(OUT, fileFor(p.id, comboId(ids), hide, full)),
                          renderPage(flights, p.id, ids, hide, err, full), 'utf8');
          n++;
        }
      }
    }
  }
  /* 預設入口：自動挑「現在所在的那個六小時區間」＋只勾 2140／2153＋不隱藏。
     2026-10-04 起改名為 watch-static.html——手錶版跟 TDX 版合併成一個，
     watch.html 本身變成一張轉址頁。這份預先產生版留著當逃生門，沒有刪。 */
  await writeFile(join(OUT, 'watch-static.html'),
                  renderPage(flights, CURRENT_PRESET, ['40', '53'], false, err, false), 'utf8');
  await writeFile(join(OUT, 'watchall-static.html'),
                  renderPage(flights, CURRENT_PRESET_FULL, ['40', '53'], false, err, true), 'utf8');
  /* 2026-10-15：watch.html／watchall.html 轉址頁刪除，手錶只用 wtdx.html */
  console.log(`watch-static.html 時段 = ${CURRENT_PRESET}／watchall-static.html 時段 = ${CURRENT_PRESET_FULL}（現在 ${stamp}）`);

  /* 給 wtdx.html 當備援的資料快照：手錶連不上 TDX 時改讀這份（同網域一定通） */
  const snap = flights.concat(tomorrowSnap);
  /* 官方每小時人數給網頁／手錶自己校正用（同網域，小檔） */
  await writeFile(join(OUT, 'pax.json'), JSON.stringify({ t: stamp, days: OFF }), 'utf8');
  await writeFile(join(OUT, 'data.json'), JSON.stringify({ t: stamp, d: snap }), 'utf8');
  /* 手錶版每次開啟其實只要兩張對照表：機場中文名、轉機比例。
     單獨存一份小檔（約 12KB），它就不用每次拖 128KB 的完整快照下來。 */
  const metaN = {}, metaX = {};
  for (const f of snap) {
    if (f.Dep && f.CityName && f.CityName !== f.Dep) metaN[f.Dep] = f.CityName;
    if (f.flightCode && typeof f.tx === 'number') metaX[String(f.flightCode).toUpperCase()] = f.tx;
  }
  await writeFile(join(OUT, 'meta.json'), JSON.stringify({ t: stamp, n: metaN, x: metaX }), 'utf8');
  console.log(`meta.json：${Object.keys(metaN).length} 個機場名、${Object.keys(metaX).length} 筆轉機比例`);

  /* 省流量快照：手錶版平常就讀這份，不用打 TDX（214KB → 約 35KB）。
     欄位壓成陣列、時間去掉冒號、城市名交給 meta.json 對照，能省的都省了。
     每列＝[班號, 出發地, 登機門, 航廈, 表定時刻, 實際時刻, 表定日偏移, 實際日偏移, 備註, 轉機比例] */
  const hm4 = t => String(t || '').slice(0, 5).replace(':', '');
  const dayOff = d => {
    if (!d) return 0;
    const a0 = Date.parse(String(today).replace(/\//g, '-') + 'T00:00:00Z');
    const b0 = Date.parse(String(d).replace(/\//g, '-') + 'T00:00:00Z');
    return isNaN(a0) || isNaN(b0) ? 0 : Math.round((b0 - a0) / 86400000);
  };
  const rows = snap.map(f => [
    f.flightCode || '', f.Dep || '', f.Gate || '', String(f.BNO || ''),
    hm4(f.OTime), hm4(f.RTime), dayOff(f.ODate), dayOff(f.RDate),
    f.Memo || '', typeof f.tx === 'number' ? f.tx : 0,
  ]);
  await writeFile(join(OUT, 'snap.json'), JSON.stringify({ t: stamp, d: today, f: rows }), 'utf8');
  console.log(`snap.json：${rows.length} 班（省流量用）`);

  /* 11/22：出境快照 dep.json（給「起飛推播」tpe-push 用：Cloudflare、GitHub 都被桃機官網擋，改用 TDX）
     只有推播那邊真的有人在等出境班機才抓（省 TDX 流量）。
     每列＝[班號, 目的地, 登機門, 航廈, 表定時刻, 實際時刻, 表定日偏移, 實際日偏移, 備註, ''] */
  try {
    const need = await fetch('https://tpe-push.xsos32.workers.dev/need', { signal: AbortSignal.timeout(8000) }).then(r => r.json()).catch(() => ({ d: 0 }));
    if (!need || !need.d) throw new Error('沒人在等出境班機');
    const SEL = 'FlightDate,AirlineID,FlightNumber,ArrivalAirportID,Terminal,Gate,ScheduleDepartureTime,ActualDepartureTime,EstimatedDepartureTime,DepartureRemark';
    const flt = H >= 18 ? `date(FlightDate) ge ${todayISO} and date(FlightDate) le ${tomorrowISO} and IsCargo eq false`
                        : `date(FlightDate) eq ${todayISO} and IsCargo eq false`;
    let raw = null;
    for (const mode of ['anon', 'key']) {
      try {
        const auth = mode === 'key' ? await tdxAuth() : '';
        const r = await fetch(tdxURL('Departure', flt, SEL), { headers: tdxHeaders(auth), signal: AbortSignal.timeout(25000) });
        if (!r.ok) throw new Error('TDX 出境 ' + r.status);
        raw = await r.json(); if (raw && raw.length) break;
      } catch (e) { console.log('dep.json ' + mode + '：' + (e && e.message || e)); }
    }
    if (!raw || !raw.length) throw new Error('TDX 出境 0 筆');
    const thm = s => (String(s || '').split('T')[1] || '').slice(0, 5);
    const tdt = s => String(s || '').split('T')[0].replace(/-/g, '/');
    const drows = raw.map(f => {
      const sch = f.ScheduleDepartureTime || '', act = f.ActualDepartureTime || f.EstimatedDepartureTime || '';
      const rm = String(f.DepartureRemark || '');
      const memo = /取消|CANCEL/i.test(rm) ? '取消' : /已飛|出發|DEPARTED/i.test(rm) ? '出發' : /延誤|延遲|DELAY/i.test(rm) ? '延遲' : /更改|變更/.test(rm) ? '時間更改' : /準時|ON TIME/i.test(rm) ? '準時' : '';
      return [String(f.AirlineID || '') + String(f.FlightNumber || ''), String(f.ArrivalAirportID || ''), String(f.Gate || '').trim(), String(f.Terminal || ''),
        hm4(thm(sch)), act ? hm4(thm(act)) : '', dayOff(tdt(sch)), act ? dayOff(tdt(act)) : 0, memo, ''];
    }).filter(r => r[4]);
    await writeFile(join(OUT, 'dep.json'), JSON.stringify({ t: stamp, d: today, f: drows }), 'utf8');
    console.log(`dep.json：${drows.length} 班出境（TDX）`);
  } catch (e) { console.log('dep.json 略過：' + (e && e.message || e)); }
  console.log(`data.json 快照 ${snap.length} 筆（含隔日 ${tomorrowSnap.length} 筆）`);

  await writeUnlocked();

  /* 版本檔：把 index.html 裡的 PAGE_V 抄出來，前端拿它判斷自己是不是舊版 */
  try {
    const src = await readFile('index.html', 'utf8');
    const v = (src.match(/var PAGE_V='([^']*)'/) || [])[1] || '';
    if (v) { await writeFile(join(OUT, 'ver.json'), JSON.stringify({ v }), 'utf8'); console.log('已產生 ver.json（' + v + '）'); }
    else console.log('index.html 找不到 PAGE_V，略過 ver.json');
  } catch { console.log('讀不到 index.html，略過 ver.json'); }

  /* 把有 JavaScript 的手機／電腦版一起帶上（如果存在的話） */
  for (const f of ['404.html', 'index.html', 'wtest.html', 'wtdx.html', 'changelog.html', 'fleet.txt', 'depart.html', 'moved.html',
                   'icon-180.png', 'icon-192.png', 'icon-512.png',
                   'app.webmanifest', 'app-all.webmanifest',
                   'app-tdx.webmanifest', 'app-tdxall.webmanifest', 'app-dep.webmanifest', 'app-depall.webmanifest',
                   'app-watch.webmanifest', 'app-watchall.webmanifest']) {
    try { await access(f); await copyFile(f, join(OUT, f)); console.log('已複製 ' + f); }
    catch { console.log('找不到 ' + f + '，略過'); }
  }
  /* 設計系統（小韋班機看板）：tokens.css＋board.css，所有頁面共用 */
  try {
    await mkdir(join(OUT, 'ds'), { recursive: true });
    for (const f of await readdir('ds')) if (/\.css$/.test(f)) await copyFile(join('ds', f), join(OUT, 'ds', f));
    console.log('已複製 ds/（設計系統樣式）');
  } catch { console.log('沒有 ds/ 資料夾，略過'); }
  /* 圖示、分享縮圖：10/17 起收在 img/ 資料夾（每頁各自的主畫面圖示＋LINE／FB 分享縮圖），整包照原樣發佈 */
  try {
    const im = await readdir('img');
    await mkdir(join(OUT, 'img'), { recursive: true });
    for (const f of im) if (/\.(png|jpg|jpeg|webp|json)$/.test(f)) await copyFile(join('img', f), join(OUT, 'img', f));
    console.log('已複製 img/（' + im.length + ' 個檔）');
  } catch { console.log('沒有 img/ 資料夾，略過'); }
  /* 試作／預覽頁：10/13 起都收在 preview/ 資料夾，整包照原樣發佈 */
  try {
    const pv = await readdir('preview');
    await mkdir(join(OUT, 'preview'), { recursive: true });
    for (const f of pv) if (/\.(html|png|json|txt)$/.test(f)) await copyFile(join('preview', f), join(OUT, 'preview', f));
    console.log('已複製 preview/（' + pv.length + ' 個檔）');
  } catch { console.log('沒有 preview/ 資料夾，略過'); }
  /* 11/17：網頁正式版（免費／完整版，綠界啟用碼）：web/ 整個資料夾（含子資料夾）原樣發佈 */
  try {
    const { cp } = await import('node:fs/promises');
    await access('web');
    await cp('web', join(OUT, 'web'), { recursive: true });
    console.log('已複製 web/（網頁正式版）');
  } catch { console.log('沒有 web/ 資料夾，略過'); }
  /* 移民署人數：由你電腦上的 self-hosted runner 寫進 repo 的 data/imm.json，這裡原樣發佈 */
  try { await access('data/imm.json'); await copyFile('data/imm.json', join(OUT, 'imm.json')); console.log('已複製 data/imm.json → imm.json'); }
  catch { console.log('還沒有 data/imm.json（移民署中繼還沒跑過），略過'); }

  console.log(`產生 ${n + 2} 個靜態頁 → ${OUT}/`);
  if (err) process.exitCode = 0; // 抓取失敗也要部署（頁面會顯示錯誤訊息）
}

main();
