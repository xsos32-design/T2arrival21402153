/* 桃機出入境看板・大改版試覽（v2）
   疊在原本的看板上面：原本的功能、按鍵、訂閱規則都沒動，只改排版。
   1. 接機查詢：輸入班號 → 幾點落地、人幾點出來、現在出門來不來得及
   2. 看板：一班兩行的密集清單；六顆功能鍵固定在底部；按了從下方滑出
   手錶版不動。 */
(function () {
  'use strict';
  var D = document, H = D.documentElement, W = window;
  if (W.__v2) return; W.__v2 = 1;
  H.classList.add('v2');
  var DEP = /dep/i.test(location.pathname);
  var HOME = 'v2.html', DEPP = 'v2dep.html';
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function $(id) { return D.getElementById(id); }

  /* ───────── 樣式 ───────── */
  var P = 'html.v2 body:not(#_):not(#_1):not(#_2):not(#_3) ';
  var Q = 'html.v2 body:not(.fs2):not(.fs3):not(.fs4):not(#_):not(#_1):not(#_2):not(#_3) .list .r:not(.head)';
  var css = [
    'html.v2{--v2bar:60px}',
    P + '{padding-bottom:calc(var(--v2bar) + 54px + env(safe-area-inset-bottom,0px))!important}',
    /* 最上面：品牌縮成一行，右邊放「接機查詢」 */
    P + '#brand{display:flex!important;flex-direction:row!important;align-items:center!important;justify-content:space-between!important;gap:8px!important;min-height:0!important;height:auto!important;text-align:left!important;padding:9px max(12px,env(safe-area-inset-right,0px)) 9px max(12px,env(safe-area-inset-left,0px))!important;margin:0 0 4px!important}',
    P + '#brand b{font-size:18px!important;line-height:1.2!important;margin:0!important;white-space:nowrap;letter-spacing:.08em!important}',
    P + '#brand i{display:none!important}',
    '#v2go{all:unset;box-sizing:border-box;cursor:pointer;font:900 14px/1 system-ui,-apple-system,"PingFang TC","Noto Sans TC",sans-serif;color:#04201c;background:#00efd4;padding:9px 13px;white-space:nowrap;clip-path:polygon(0 0,calc(100% - 8px) 0,100% 8px,100% 100%,8px 100%,0 calc(100% - 8px));box-shadow:0 0 14px rgba(0,239,212,.5)}',
    'html.dep #v2go{background:#ff2a6d;color:#fff}',
    /* 底部功能列：原本那六顆鍵，順序不變 */
    P + '#dock{position:fixed!important;left:0!important;right:0!important;bottom:0!important;top:auto!important;z-index:76!important;margin:0!important;grid-template-columns:repeat(6,minmax(0,1fr))!important;gap:4px!important;padding:6px max(6px,env(safe-area-inset-right,0px)) calc(6px + env(safe-area-inset-bottom,0px)) max(6px,env(safe-area-inset-left,0px))!important;background:rgba(5,7,12,.97)!important;border-top:1px solid rgba(0,239,212,.5)!important;box-shadow:0 -10px 26px rgba(0,0,0,.7)!important}',
    P + '#dock>button{min-height:48px!important;padding:3px 1px!important;grid-column:auto!important;flex-direction:column!important;gap:1px!important;white-space:normal!important;text-align:center!important}',
    P + '#dock>button b{font-size:11.5px!important;letter-spacing:-.02em!important;line-height:1.25!important;white-space:nowrap!important}',
    P + '#dock>button small{font-size:11px!important;line-height:1.2!important}',
    P + '#dock>button::after{display:none!important}',
    P + '#dock>button[data-k=gap] b{font-size:10.5px!important;letter-spacing:-.06em!important}',
    P + '#dock>#hidetop{font-size:10.5px!important;letter-spacing:-.03em!important;line-height:1.15!important;padding:3px 0!important;gap:2px!important}',
    P + '#dock>#hidetop span{white-space:nowrap!important}',
    P + '#dock>#hidetop .sublk{margin:0!important}',
    'html.v2 body.tier-free:not(#_):not(#_1):not(#_2):not(#_3) #dock .sublk{font-size:9.5px!important;letter-spacing:-.05em!important;padding:0 3px 0 2px!important;margin:1px 0 0!important;gap:1px!important;line-height:1.5!important;white-space:nowrap!important}',
    'html.v2 body.tier-free:not(#_):not(#_1):not(#_2):not(#_3) #dock .sublk::before{width:10px!important;height:10px!important;background-size:contain!important}',
    'html.v2 body.tier-free:not(#_):not(#_1):not(#_2):not(#_3) #dock>#hidetop{flex-direction:column!important}',
    'html.v2pick .btoast{display:none!important}',
    /* 置頂／6 小時／更新：縮小，浮在功能列上面靠右 */
    P + '#fab{position:fixed!important;left:auto!important;right:max(8px,env(safe-area-inset-right,0px))!important;top:auto!important;bottom:calc(var(--v2bar) + 10px + env(safe-area-inset-bottom,0px))!important;display:flex!important;flex-direction:row!important;gap:6px!important;z-index:70!important;width:auto!important;padding:0!important;background:none!important;border:0!important}',
    P + '#fab .fabb{min-height:32px!important;height:32px!important;padding:0 9px!important;font-size:12px!important;gap:3px!important;flex:0 0 auto!important;width:auto!important;min-width:0!important}',
    /* 按功能鍵 → 從下方滑出 */
    'html.v2.dk-set body:not(#_):not(#_1):not(#_2):not(#_3) .wrap>.card,html.v2.dk-gap body:not(#_):not(#_1):not(#_2):not(#_3) #infobox,html.v2.dk-chg body:not(#_):not(#_1):not(#_2):not(#_3) #infobox,html.v2.dk-pax body:not(#_):not(#_1):not(#_2):not(#_3) #infobox{position:fixed!important;left:0!important;right:0!important;top:auto!important;bottom:calc(var(--v2bar) + env(safe-area-inset-bottom,0px))!important;max-height:72vh!important;overflow-y:auto!important;-webkit-overflow-scrolling:touch;z-index:75!important;margin:0!important;border-radius:0!important;border-top:2px solid #00efd4!important;box-shadow:0 -16px 44px rgba(0,0,0,.8)!important;background-color:#0a0e15!important;padding:16px max(12px,env(safe-area-inset-right,0px)) 16px max(12px,env(safe-area-inset-left,0px))!important;animation:v2up .18s ease-out}',
    '@keyframes v2up{from{transform:translateY(24px);opacity:.3}to{transform:none;opacity:1}}',
    '#v2back{display:none;position:fixed;inset:0;z-index:73;background:rgba(0,0,0,.6)}',
    'html.v2.dk-set #v2back,html.v2.dk-gap #v2back,html.v2.dk-chg #v2back,html.v2.dk-pax #v2back{display:block}',
    /* 班機：一班兩行（字體選「大」以上維持原本的大卡片） */
    Q + '{grid-template-columns:auto minmax(0,1fr) auto auto!important;grid-template-areas:"time fno shop gate" "tsub city city st"!important;gap:3px 6px!important;padding:6px 6px 6px 10px!important;margin-bottom:4px!important;align-items:center!important;min-height:0!important}',
    Q + ' .c-time b{grid-area:time!important;font-size:23px!important;line-height:1.1!important}',
    Q + ' .c-time i{grid-area:tsub!important;font-size:11.5px!important;line-height:1.3!important;align-self:center!important;white-space:nowrap!important;margin:0!important}',
    Q + ' .c-fno{grid-area:fno!important;min-width:0!important;gap:5px!important;align-items:center!important;flex-wrap:nowrap!important;overflow:hidden!important}',
    Q + ' .c-fno b{font-size:18px!important;line-height:1.15!important}',
    Q + ' .c-fno .cty{font-size:11px!important;padding:0 4px!important;line-height:1.5!important;flex:0 0 auto!important}',
    Q + ' .c-fno small{display:none!important}',
    Q + ' .c-shop{grid-area:shop!important;display:flex!important;flex-direction:row-reverse!important;align-items:center!important;gap:5px!important;justify-self:end!important;margin:0!important;width:auto!important}',
    Q + ' .c-shop .tag{font-size:11px!important;padding:1px 5px!important;line-height:1.5!important;white-space:nowrap!important;max-width:5.4em!important;overflow:hidden!important;text-overflow:ellipsis!important;margin:0!important}',
    Q + ' .c-shop .bvstar{width:auto!important;height:auto!important;margin:0!important;font-size:16px!important;line-height:1.1!important;display:inline-flex!important;align-items:center!important;gap:1px!important;white-space:nowrap!important}',
    Q + ' .c-shop .bvstar em{font-size:11px!important;position:static!important;margin:0!important;transform:none!important}',
    Q + ' .c-gate{grid-area:gate!important;margin:0!important;align-self:center!important;justify-self:end!important;gap:2px!important;flex-direction:column!important;align-items:flex-end!important;min-width:0!important;width:auto!important}',
    Q + ' .c-gate .gn{font-size:20px!important;line-height:1.2!important;padding:1px 7px!important;min-width:46px!important;text-align:center!important}',
    Q + ' .c-gate .t3tag{font-size:10px!important;line-height:1.35!important;padding:0 4px!important;margin:0!important}',
    Q + ' .c-gate .ac{display:none!important}',
    Q + ' .c-city{grid-area:city!important;display:flex!important;font-size:12.5px!important;gap:6px!important;min-width:0!important;align-items:center!important;flex-wrap:nowrap!important;overflow:hidden!important;margin:0!important}',
    Q + ' .c-city .cn{font-size:13.5px!important;white-space:nowrap!important;min-width:0!important;overflow:hidden!important;text-overflow:ellipsis!important;flex:0 1 auto!important}',
    Q + ' .c-city .px{font-size:13px!important;white-space:nowrap!important;flex:0 0 auto!important}',
    Q + ' .c-city .bvout{font-size:11px!important;padding:0 6px!important;line-height:1.6!important;white-space:nowrap!important;flex:0 0 auto!important;margin:0!important}',
    Q + ' .c-st{grid-area:st!important;justify-self:end!important;margin:0!important;gap:4px!important;align-items:center!important;flex-wrap:nowrap!important}',
    Q + ' .c-st .badge{font-size:11.5px!important;padding:1px 6px!important;line-height:1.5!important;white-space:nowrap!important}',
    Q + ' .c-st .tapmore{font-size:0!important;padding:2px 7px!important;line-height:1.5!important;min-height:0!important;white-space:nowrap!important}',
    Q + ' .c-st .tapmore b{font-size:13px!important;margin:0!important}',
    '@media (min-width:430px){' + Q + ' .c-st .tapmore{font-size:11.5px!important}}',
    Q + ' .rdr{grid-column:1/-1!important;margin:3px 0 0!important;padding:3px 8px!important;min-height:0!important}',
    Q + ' .dt{grid-column:1/-1!important}',
    Q + ' .fxstamp{font-size:13px!important;padding:1px 8px!important;letter-spacing:.12em!important;right:104px!important;top:72%!important}',
    Q + ' .c-st .tapmore{min-width:0!important;width:auto!important;height:22px!important}',
    P + '.list .wave{margin:4px 0!important}',
    /* ── 接機查詢 ── */
    '#v2pick{display:none;position:fixed;inset:0;z-index:90;overflow-y:auto;-webkit-overflow-scrolling:touch;color:#e6edf5;font:16px/1.6 system-ui,-apple-system,"PingFang TC","Noto Sans TC",sans-serif;background:radial-gradient(ellipse 90% 36% at 0 0,#0b3a40,transparent 70%),radial-gradient(ellipse 80% 36% at 100% 100%,#3a0f3a,transparent 70%),#05070c;padding:calc(12px + env(safe-area-inset-top,0px)) max(16px,env(safe-area-inset-right,0px)) calc(28px + env(safe-area-inset-bottom,0px)) max(16px,env(safe-area-inset-left,0px))}',
    'html.v2pick #v2pick{display:block}html.v2pick,html.v2pick body{overflow:hidden!important}',
    '#v2pick *{box-sizing:border-box}#v2pick .v2-in{max-width:560px;margin:0 auto}',
    '#v2pick .v2-tp{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:40px}',
    '#v2pick .v2-tp b{font-size:15px;letter-spacing:.05em}#v2pick .v2-tp b span{color:#00efd4}#v2pick .v2-tp small{color:#8d99a9;font-size:12px;margin-left:6px;font-weight:500}',
    '#v2pick button{all:unset;box-sizing:border-box;cursor:pointer;font:inherit}',
    '#v2pick .v2-lnk{color:#00efd4;font-weight:800;font-size:15px;padding:8px 2px}',
    '#v2pick h2{font-size:27px;line-height:1.3;margin:14px 0 12px;color:#fff}',
    '#v2pick form{display:flex;border:2px solid #00efd4;box-shadow:0 0 18px rgba(0,239,212,.35);background:#0a0e15;height:58px}',
    '#v2pick input{flex:1;min-width:0;background:none;border:0;outline:0;color:#fff;font:800 20px/1 system-ui,-apple-system,sans-serif;padding:0 14px;letter-spacing:.04em;text-transform:uppercase}',
    '#v2pick input::placeholder{color:#5d6675;font-weight:500;letter-spacing:0;text-transform:none;font-size:16px}',
    '#v2pick form button{background:#00efd4;color:#04201c;font-weight:900;font-size:18px;padding:0 20px;display:flex;align-items:center}',
    '#v2pick .v2-rc{font-size:13.5px;color:#8d99a9;margin:10px 0 4px;line-height:1.9}',
    '#v2pick .v2-rc button{border:1px solid #00efd4;color:#00efd4;font-weight:800;padding:0 10px;font-size:14px;margin-left:6px;line-height:1.7}',
    '#v2pick .v2-msg{margin-top:10px;border-left:4px solid #ffc53d;background:#1c1606;color:#ffe9a8;padding:9px 12px;font-size:15px}',
    '#v2pick .v2-en{display:flex;align-items:center;gap:12px;width:100%;margin-top:12px;background:#0d1424;border:1px solid #2a3545;padding:13px 14px;clip-path:polygon(0 0,calc(100% - 14px) 0,100% 14px,100% 100%,14px 100%,0 calc(100% - 14px))}',
    '#v2pick .v2-en b{display:block;font-size:19px;color:#fff}#v2pick .v2-en small{display:block;font-size:14px;color:#9aa6b8;line-height:1.45}#v2pick .v2-en u{margin-left:auto;text-decoration:none;color:#00efd4;font-size:24px;font-weight:900}',
    '#v2pick h3{font-size:13.5px;color:#00efd4;letter-spacing:.08em;margin:20px 0 8px}',
    '#v2pick .v2-st{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}#v2pick .v2-st div{background:#140f26;border:1px solid #2a3545;padding:9px 6px;text-align:center}#v2pick .v2-st b{display:block;font-size:23px;line-height:1.3;color:#fff}#v2pick .v2-st small{font-size:12.5px;color:#9aa6b8}',
    '#v2pick .v2-lk a{display:flex;justify-content:space-between;padding:11px 14px;background:#0d1424;border:1px solid #2a3545;border-bottom:0;color:#e6edf5;text-decoration:none;font-size:15.5px}#v2pick .v2-lk a:last-child{border-bottom:1px solid #2a3545}#v2pick .v2-lk a u{text-decoration:none;color:#5d6675}',
    '#v2pick .v2-ft{margin-top:18px;font-size:12.5px;color:#6b7686;line-height:1.6}',
    /* 查到班機後 */
    '#v2pick .v2-hero{margin-top:10px;border:1.5px solid #00efd4;box-shadow:0 0 20px rgba(0,239,212,.35),inset 0 0 26px rgba(0,239,212,.08);background:#0d1424;padding:14px 16px;clip-path:polygon(0 0,calc(100% - 18px) 0,100% 18px,100% 100%,18px 100%,0 calc(100% - 18px))}',
    '#v2pick .v2-hero.v2-bad{border-color:#ff2a6d;box-shadow:0 0 20px rgba(255,42,109,.35)}',
    '#v2pick .v2-hero .v2-k{font-size:14px;color:#00efd4;font-weight:800;display:flex;justify-content:space-between;gap:8px;align-items:center}',
    '#v2pick .v2-hero .v2-k em{font-style:normal;background:#9be15d;color:#0a1400;font-weight:900;font-size:17px;padding:0 9px;white-space:nowrap}',
    '#v2pick .v2-hero .v2-big{font-size:31px;font-weight:900;line-height:1.3;color:#fff;margin:4px 0 2px}',
    '#v2pick .v2-hero .v2-sub{font-size:15px;color:#cfd8e3}#v2pick .v2-hero .v2-sub b{color:#ffc53d}#v2pick .v2-hero .v2-rdl{font-size:13.5px;color:#ffc53d;font-weight:800;margin-top:4px}',
    '#v2pick .v2-stp{display:flex;margin-top:12px;font-size:12px;text-align:center;color:#6b7686}#v2pick .v2-stp div{flex:1;position:relative}#v2pick .v2-stp div:before{content:"";display:block;width:12px;height:12px;border-radius:50%;background:#2a3545;margin:0 auto 4px;position:relative;z-index:1}#v2pick .v2-stp div:after{content:"";position:absolute;top:5px;left:-50%;width:100%;height:2px;background:#2a3545}#v2pick .v2-stp div:first-child:after{display:none}',
    '#v2pick .v2-stp .v2-dn{color:#9ff5ea}#v2pick .v2-stp .v2-dn:before,#v2pick .v2-stp .v2-dn:after{background:#00efd4}#v2pick .v2-stp .v2-nw{color:#fff;font-weight:900}#v2pick .v2-stp .v2-nw:before{box-shadow:0 0 0 4px rgba(0,239,212,.35),0 0 12px #00efd4}',
    '#v2pick .v2-bx{margin-top:10px;background:#140f26;border:1px solid #2a3545;padding:12px 14px}',
    '#v2pick .v2-bx .v2-o{font-size:20px;font-weight:900;color:#fff;line-height:1.4}#v2pick .v2-bx .v2-o em{font-style:normal;color:#00efd4;font-size:27px}',
    '#v2pick .v2-bx p{margin:3px 0 0;font-size:14.5px;color:#a9b8c6;line-height:1.55}',
    '#v2pick .v2-bx h4{margin:0 0 4px;font-size:16.5px;color:#fff}',
    '#v2pick .v2-go{display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-top:1px solid #232a3a;font-size:15px}#v2pick .v2-go b{white-space:nowrap}#v2pick .v2-ok{color:#5ff0b0}#v2pick .v2-lt{color:#ff8a5c}#v2pick .v2-mu{color:#8d99a9}',
    '#v2pick .v2-bt{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}',
    '#v2pick .v2-bt button{min-height:52px;display:flex;align-items:center;justify-content:center;gap:6px;text-align:center;font-weight:900;font-size:15.5px;padding:6px 8px;line-height:1.3}',
    '#v2pick .v2-b1{background:#00efd4;color:#04201c}#v2pick .v2-b1.v2-on{background:#0d1424;color:#00efd4;border:1.5px solid #00efd4}#v2pick .v2-b2{border:1.5px solid #06c755;color:#3fe07f}#v2pick .v2-b3{grid-column:1/-1;border:1.5px solid #2a3545;color:#e6edf5}',
    '#v2pick .v2-b0{border:1.5px dashed #ffc53d;color:#ffc53d}#v2pick .v2-lk2{background:#ffc53d;color:#1a1200;font-size:11.5px;font-weight:900;padding:1px 6px;white-space:nowrap}',
    '.v2flash{animation:v2fl 1.6s ease-out 1}@keyframes v2fl{0%,60%{box-shadow:0 0 0 3px #ffc53d,0 0 26px #ffc53d}100%{box-shadow:none}}'
  ].join('\n');
  var st = D.createElement('style'); st.id = 'v2css'; st.textContent = css; (D.head || H).appendChild(st);

  /* ───────── 時間、班機工具 ───────── */
  function twNow() { return new Date(Date.now() + 288e5); }                    /* 用 UTC 讀出台灣時間 */
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function today() { var t = twNow(); return t.getUTCFullYear() + '/' + p2(t.getUTCMonth() + 1) + '/' + p2(t.getUTCDate()); }
  function nowM() { var t = twNow(); return t.getUTCHours() * 60 + t.getUTCMinutes(); }
  function hm(s) { var m = String(s || '').match(/(\d\d):(\d\d)/); return m ? (+m[1]) * 60 + (+m[2]) : NaN; }
  function fmt(m) { m = ((Math.round(m) % 1440) + 1440) % 1440; return p2(Math.floor(m / 60)) + ':' + p2(m % 60); }
  function dayDiff(d) { if (!d) return 0; var a = Date.parse(String(d).replace(/\//g, '-') + 'T00:00:00Z'), b = Date.parse(today().replace(/\//g, '-') + 'T00:00:00Z'); return isNaN(a) ? 0 : Math.round((a - b) / 864e5); }
  function norm(s) { s = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); var m = s.match(/^([A-Z0-9]{2})0*(\d+[A-Z]?)$/); return m ? m[1] + m[2] : s; }
  function codeOf(f) { return f.flightCode || ((f.ACode || '') + (f.FlightNo || '')); }
  function rows() { return Array.isArray(W.lastRows) ? W.lastRows : []; }
  /* 這班的時間（以今天 00:00 為 0，跨日會加減 1440） */
  function times(f) {
    var o = hm(f.OTime) + dayDiff(f.ODate) * 1440, e = hm(f.RTime);
    e = isNaN(e) ? o : e + dayDiff(f.RDate || f.ODate) * 1440;
    return { o: o, e: e };
  }
  function find(q) {
    var k = norm(q), r = rows(), i, j, best = null, bd = 1e9, t;
    if (k.length < 3) return null;
    for (i = 0; i < r.length; i++) {
      var hit = norm(codeOf(r[i])) === k, via = '';
      if (!hit && r[i].sharing) for (j = 0; j < r[i].sharing.length; j++) if (norm(r[i].sharing[j].flightCode) === k) { hit = true; via = r[i].sharing[j].flightCode; }
      if (!hit) continue;
      t = Math.abs(times(r[i]).e - nowM());                                       /* 同班號有昨天、今天兩筆時，拿離現在最近的 */
      if (t < bd) { bd = t; best = { f: r[i], via: via }; }
    }
    return best;
  }
  function isFree() { return D.body.classList.contains('tier-free'); }
  function cardOf(f) {
    var c = codeOf(f), list = D.querySelectorAll('.list .r[data-k]'), i;
    for (i = 0; i < list.length; i++) if (norm(list[i].getAttribute('data-k')) === norm(c)) return list[i];
    return null;
  }

  /* ───────── 接機查詢畫面 ───────── */
  var pick = null, curCode = '', tick = 0;
  function recent(add) {
    var a = []; try { a = JSON.parse(ls('v2recent') || '[]'); } catch (e) { }
    if (add) { a = [add].concat(a.filter(function (x) { return x !== add; })).slice(0, 4); ls('v2recent', JSON.stringify(a)); }
    return a;
  }
  function ensure() {
    if (pick) return pick;
    pick = D.createElement('div'); pick.id = 'v2pick'; pick.setAttribute('role', 'dialog'); pick.setAttribute('aria-label', '接機查詢');
    pick.innerHTML = '<div class="v2-in" id="v2in"></div>';
    D.body.appendChild(pick);
    pick.addEventListener('click', onClick);
    pick.addEventListener('submit', function (e) { e.preventDefault(); var i = $('v2q'); if (i) search(i.value); });
    return pick;
  }
  function openPick(code) {
    if (DEP) { location.href = HOME + '#pick'; return; }
    ensure(); H.classList.add('v2pick'); pick.scrollTop = 0; hold(true);
    if (code) search(code); else home();
    clearInterval(tick); tick = setInterval(function () { if (!H.classList.contains('v2pick')) return; if (curCode) result(curCode, true); else stats(); }, 20000);
  }
  function hold(on) { var x = $('v2hold'); if (on && !x) { x = D.createElement('i'); x.id = 'v2hold'; x.className = 'sheet mfsheet'; x.setAttribute('style', 'display:none!important'); D.body.appendChild(x); } else if (!on && x) x.remove(); }
  function closePick() { hold(false); H.classList.remove('v2pick'); clearInterval(tick); curCode = ''; if (location.hash) try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { } }
  function top() { return '<div class="v2-tp"><b>桃機<span>出入境</span>看板<small>非官方</small></b><button type="button" class="v2-lnk" data-a="board">看板 ›</button></div>'; }
  function home(msg) {
    curCode = '';
    var rc = recent();
    $('v2in').innerHTML = top()
      + '<h2>要接哪一班飛機？</h2>'
      + '<form><input id="v2q" type="search" inputmode="text" enterkeyhint="search" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="輸入班號，例如 BR868" aria-label="輸入班號"><button type="submit">查詢</button></form>'
      + '<div class="v2-rc">' + (rc.length ? '最近查過' + rc.map(function (c) { return '<button type="button" data-a="q" data-c="' + esc(c) + '">' + esc(c) + '</button>'; }).join('') : '共用班號也查得到，例如機票上寫 JL5113 也可以') + '</div>'
      + (msg ? '<div class="v2-msg">' + msg + '</div>' : '')
      + '<button type="button" class="v2-en" data-a="board"><div><b>我在機場工作</b><small>照登機門分組的即時看板、人數、空檔、回報</small></div><u>›</u></button>'
      + '<h3>現在的桃園機場・接下來 1 小時</h3><div class="v2-st" id="v2st"></div>'
      + '<h3>常用</h3><div class="v2-lk"><a href="/pickup.html">接機怎麼抓時間<u>›</u></a><a href="/terminal.html">第一、第二航廈怎麼往返<u>›</u></a><a href="/parking.html">機場停車怎麼停<u>›</u></a><a href="/transport.html">機場到台北怎麼走<u>›</u></a><a href="/quarantine.html">入境不能帶什麼食物<u>›</u></a></div>'
      + '<div class="v2-ft">個人開發的非官方工具，班機資料來自桃園國際機場公開資料。「人幾點出來」是用落地後約 20 分鐘估的，請以現場為準。</div>';
    stats();
    if (!rows().length) { var n = 0, w = setInterval(function () { n++; if (rows().length || n > 60 || curCode) { clearInterval(w); stats(); } }, 1000); }
  }
  function stats() {
    var el = $('v2st'); if (!el) return;
    var r = rows(), n = nowM(), cnt = 0, late = 0, can = 0;
    r.forEach(function (f) {
      if (/取消/.test(f.Memo || '')) { if (dayDiff(f.ODate) === 0) can++; return; }
      var t = times(f); if (isNaN(t.e) || /已到/.test(f.Memo || '')) return;
      if (t.e >= n && t.e <= n + 60) { cnt++; if (t.e - t.o >= 15) late++; }
    });
    el.innerHTML = r.length ? '<div><b>' + cnt + ' 班</b><small>入境班機</small></div><div><b style="color:#ffc53d">' + late + ' 班</b><small>晚 15 分以上</small></div><div><b style="color:#ff7a95">' + can + ' 班</b><small>今天取消</small></div>'
      : '<div style="grid-column:1/-1"><small>班機資料讀取中…</small></div>';
  }
  function search(q) {
    var k = norm(q);
    if (k.length < 3) { home('請輸入完整班號，例如 BR868。'); return; }
    if (!rows().length) { home('班機資料還在讀取，請過幾秒再按一次查詢。'); var i = $('v2q'); if (i) i.value = q; return; }
    var hit = find(k);
    if (!hit) { home('今天的入境班機裡找不到 ' + esc(k) + '。可能是明天以後的班機，或是出境班機。'); var i2 = $('v2q'); if (i2) i2.value = q; return; }
    recent(norm(codeOf(hit.f)));
    try { history.replaceState(null, '', '#' + norm(codeOf(hit.f))); } catch (e) { }
    result(norm(codeOf(hit.f)), false, hit.via);
  }
  function info(f) {
    var t = times(f), n = nowM(), memo = String(f.Memo || '').trim(), cs = String(f.CurrentStatus || '');
    var g = t.e - t.o, o = { t: t, n: n, g: g };
    o.cancel = /取消/.test(memo);
    o.arr = /已到/.test(memo) || /抵達/.test(cs);
    o.taxi = !o.arr && /滑行/.test(cs);
    o.d = t.e - n;                                      /* 還有幾分鐘落地 */
    o.out = t.e + 20;                                   /* 預估開始出關：落地後約 20 分鐘（跟看板同一個算法） */
    o.gt = g >= 1 ? '比表定晚 ' + g + ' 分鐘' : g <= -1 ? '比表定早 ' + (-g) + ' 分鐘' : '和表定一樣';
    o.term = String(f.BNO) === '1' ? '第一航廈' : String(f.BNO) === '2' ? '第二航廈' : '';
    o.gate = String(f.Gate || '').trim();
    o.t3 = /^[CD]1[1-8]/.test(o.gate);
    o.day = dayDiff(f.RDate || f.ODate);
    return o;
  }
  function result(code, keep, via) {
    var hit = find(code); if (!hit) { home(); return; }
    var f = hit.f, o = info(f), c = norm(codeOf(f)), card = cardOf(f), free = isFree();
    curCode = c;
    var big, sub, step, bad = false, dayT = o.day === 1 ? '明天 ' : o.day === -1 ? '昨天 ' : '';
    if (o.cancel) { big = '這班取消了'; sub = '請聯絡旅客，確認改搭哪一班。'; step = -1; bad = true; }
    else if (o.arr) { big = '已經落地了'; sub = dayT + fmt(o.t.e) + ' 落地，<b>' + o.gt + '</b>'; step = o.n >= o.out ? 3 : 2; }
    else if (o.taxi) { big = '已落地，滑行中'; sub = '正在開往登機門，<b>' + o.gt + '</b>'; step = 2; }
    else if (o.d > 120) { big = '預計 ' + dayT + fmt(o.t.e) + ' 落地'; sub = '還有約 ' + Math.floor(o.d / 60) + ' 小時 ' + (o.d % 60) + ' 分鐘，<b>' + o.gt + '</b>'; step = 0; }
    else if (o.d > 0) { big = '約 ' + o.d + ' 分鐘後落地'; sub = '預計 ' + fmt(o.t.e) + '，<b>' + o.gt + '</b>'; step = o.d <= 20 ? 1 : 0; }
    else { big = '快落地了'; sub = '預計 ' + fmt(o.t.e) + ' 已經過了，還沒看到落地紀錄'; step = 1; }
    var rdl = '';
    if (!free && card && !o.arr && !o.cancel) { var sg = card.querySelector('.rdr .rd-sg'), dtl = card.querySelector('.rdr .rd-dt'); if (sg && dtl) rdl = '<div class="v2-rdl">雷達：' + esc(sg.textContent) + '・' + esc(dtl.textContent) + '</div>'; }
    var steps = ['等待中', '快到了', '已落地', '開始出關'];
    var stp = step < 0 ? '' : '<div class="v2-stp">' + steps.map(function (s, i) { return '<div class="' + (i < step ? 'v2-dn' : i === step ? 'v2-dn v2-nw' : '') + '">' + s + '</div>'; }).join('') + '</div>';
    var where = (o.term ? o.term + ' 1 樓入境大廳' : '入境大廳') + '等。' + (o.t3 ? '這班停第三航廈北廊廳，旅客要走回第二航廈入境，會多走一段。' : '') + '行李多、人多時會更久。';
    var outBox = o.cancel ? '' : '<div class="v2-bx"><div class="v2-o">' + (o.arr && o.n >= o.out ? '人應該已經陸續走出來了' : '人大約 <em>' + fmt(o.out) + '</em> 開始走出來') + '</div><p>' + (o.arr && o.n >= o.out ? '大約 ' + fmt(o.out) + ' 起。' : '') + '在' + where + '</p></div>';
    var goBox = '';
    if (!o.cancel && !(o.arr && o.n >= o.out) && o.d <= 600) {
      goBox = '<div class="v2-bx"><h4>現在出門來得及嗎？</h4>' + [['已經在機場停車場', 10, '再走去大廳'], ['桃園市區（車程約 30 分鐘）', 30, '出門'], ['台北、新北（車程約 1 小時）', 60, '出門']].map(function (x) {
        var leave = o.out - x[1], gap = leave - o.n, tx, cl;
        if (gap > 5) { tx = fmt(leave) + ' ' + x[2]; cl = 'v2-ok'; } else if (gap >= -5) { tx = '現在' + (x[1] === 10 ? '走過去' : '出門') + '剛好'; cl = 'v2-ok'; } else { tx = '會晚約 ' + (-gap) + ' 分鐘'; cl = 'v2-lt'; }
        return '<div class="v2-go"><span>' + x[0] + '</span><b class="' + cl + '">' + tx + '</b></div>';
      }).join('') + '<p class="v2-mu" style="font-size:12.5px">車程是粗估，請照當天路況調整。</p></div>';
    }
    var nb = '';
    if (!o.cancel && !o.arr) {
      if (free) nb = '<button type="button" class="v2-b0" data-a="pay">落地通知<span class="v2-lk2">訂閱開啟</span></button>';
      else { var rm = card && card.querySelector('.dt .remind'); nb = '<button type="button" class="v2-b1' + (rm && /✓|取消/.test(rm.textContent) ? ' v2-on' : '') + '" data-a="remind">' + (rm ? esc(rm.textContent) : '落地時通知我') + '</button>'; }
    }
    var html = '<div class="v2-tp"><button type="button" class="v2-lnk" data-a="home">‹ 重新查詢</button><button type="button" class="v2-lnk" data-a="board">看板 ›</button></div>'
      + '<div class="v2-hero' + (bad ? ' v2-bad' : '') + '"><div class="v2-k"><span>' + esc(c) + (via || hit.via ? '（' + esc(via || hit.via) + ' 共用班號）' : '') + '　' + esc(f.CityName || '') + ' → 桃園' + '</span>' + (o.gate ? '<em>' + esc(o.gate) + '</em>' : '') + '</div>'
      + '<div class="v2-big">' + big + '</div><div class="v2-sub">' + sub + '</div>' + rdl + stp + '</div>'
      + outBox + goBox
      + '<div class="v2-bt">' + nb + (o.cancel ? '' : '<button type="button" class="v2-b2" data-a="share">傳給家人（LINE）</button>') + (card ? '<button type="button" class="v2-b3" data-a="card">在看板看這班（詳細、雷達地圖）</button>' : '') + '</div>'
      + '<h3>接機會用到</h3><div class="v2-lk"><a href="/parking.html">機場停車：前 30 分鐘免費<u>›</u></a><a href="/pickup.html">接機怎麼抓時間<u>›</u></a>' + (o.t3 ? '<a href="/t3.html">第三航廈北廊廳是什麼<u>›</u></a>' : '') + '</div>'
      + '<div class="v2-ft">資料每 20 秒自動更新一次。「人幾點出來」是落地後約 20 分鐘的估計，不是官方數字。</div>';
    var y = pick.scrollTop; $('v2in').innerHTML = html; if (keep) pick.scrollTop = y; else pick.scrollTop = 0;
  }
  function shareText() {
    var hit = find(curCode); if (!hit) return '';
    var f = hit.f, o = info(f);
    return curCode + ' ' + (f.CityName || '') + '→桃園' + (o.term ? '（' + o.term + '）' : '') + '，' + (o.arr ? fmt(o.t.e) + ' 已落地' : '預計 ' + fmt(o.t.e) + ' 落地') + '，人大約 ' + fmt(o.out) + ' 開始走出來。\n即時狀態：https://tpeboard.com/' + HOME + '#' + curCode;
  }
  function onClick(e) {
    var b = e.target.closest('[data-a]'); if (!b) return;
    var a = b.getAttribute('data-a');
    if (a === 'board') { ls('v2mode', 'board'); closePick(); }
    else if (a === 'home') { try { history.replaceState(null, '', location.pathname + location.search); } catch (x) { } home(); pick.scrollTop = 0; }
    else if (a === 'q') { search(b.getAttribute('data-c')); }
    else if (a === 'pay') { var pb = $('probtn'); closePick(); if (pb) pb.click(); }
    else if (a === 'share') {
      var t = shareText(); if (!t) return;
      if (navigator.share) { navigator.share({ text: t })['catch'](function () { }); }
      else { W.open('https://line.me/R/share?text=' + encodeURIComponent(t), '_blank', 'noopener'); }
    }
    else if (a === 'card' || a === 'remind') {
      var hit = find(curCode), card = hit && cardOf(hit.f); if (!card) return;
      if (a === 'remind') {
        if (!card.classList.contains('open')) { var tm = card.querySelector('.tapmore'); if (tm) tm.click(); }
        setTimeout(function () { var rm = card.querySelector('.dt .remind'); if (rm) rm.click(); setTimeout(function () { if (curCode) result(curCode, true); }, 400); }, 250);
        return;
      }
      closePick();
      setTimeout(function () { try { card.scrollIntoView({ block: 'center' }); } catch (x) { card.scrollIntoView(); } card.classList.add('v2flash'); setTimeout(function () { card.classList.remove('v2flash'); }, 1700); }, 60);
    }
  }

  /* ───────── 看板上的小調整 ───────── */
  function boot() {
    var brand = $('brand');
    if (brand && !$('v2go')) { var g = D.createElement('button'); g.type = 'button'; g.id = 'v2go'; g.textContent = '接機查詢'; g.addEventListener('click', function () { openPick(); }); brand.appendChild(g); }
    if (!$('v2back')) { var bk = D.createElement('div'); bk.id = 'v2back'; bk.addEventListener('click', function () { var on = D.querySelector('#dock>button[data-k].on'); if (on) on.click(); }); D.body.appendChild(bk); }
    /* 入境／出境切換留在試覽版裡 */
    [].forEach.call(D.querySelectorAll('#iosw a'), function (a) { var h = a.getAttribute('href') || ''; if (/^index\.html/.test(h)) a.setAttribute('href', HOME); else if (/^depall\.html/.test(h)) a.setAttribute('href', DEPP); });
    /* 功能列實際高度（字體放大、訂閱標籤都會讓它變高） */
    var dk = $('dock'); if (dk) { var hh = Math.round(dk.getBoundingClientRect().height); if (hh > 30) H.style.setProperty('--v2bar', Math.max(0, hh - (parseFloat(getComputedStyle(dk).paddingBottom) || 0) + 6) + 'px'); }
  }
  boot(); setInterval(boot, 1200);
  D.addEventListener('DOMContentLoaded', boot);

  /* 第一次來：先看到接機查詢；選過「我在機場工作」就直接進看板。網址帶 #班號 直接查那一班 */
  function start() {
    if (DEP) return;
    var h = decodeURIComponent((location.hash || '').replace(/^#/, ''));
    if (/[#&]code=/.test(location.hash)) return;                        /* 付款完成帶啟用碼回來的不擋 */
    if (h && h !== 'pick' && /^[A-Za-z0-9]{3,8}$/.test(h)) {
      openPick(); home('讀取 ' + esc(norm(h)) + ' 中…');
      var n = 0, w = setInterval(function () { n++; if (rows().length || n > 40) { clearInterval(w); search(h); } }, 500);
      return;
    }
    if (h === 'pick' || ls('v2mode') !== 'board') openPick();
  }
  if (D.body) start(); else D.addEventListener('DOMContentLoaded', start);
  W.__v2api = { open: openPick, close: closePick };
})();
