/* tpeboard.com 網頁版：「看板更新了」跳窗（做法跟 T2arrival21402153/all.html 一樣）
   之後改版只要在 NEWS 最後加一筆；看過的版本記在這台裝置（tpenews1）。網址加 ?news=1 可以重看。 */
(function () {
  var D = document;
  var NEWS = [
    { v: '2026-11-20', d: '11/20', t: '網頁版跟 App 同步', it: [
      ['land', '', '新網址 tpeboard.com', '網頁版搬到 <em>tpeboard.com</em>，好記也好分享。',
        '舊網址會繼續可以用。方案與價格在 tpeboard.com/pricing，隱私權政策在 tpeboard.com/privacy。'],
      ['users', 'pk', '訂閱頁看得到功能畫面', '訂閱完整版的頁面，每個功能都配一張<em>實際畫面縮圖</em>，一看就懂。',
        '照實際落地時間排序、每班預估人數、提早延誤與班距空檔、雷達地圖、分類名稱與登機門、分類顏色、群組回報，每項都有縮圖和一句說明。'],
      ['copy', '', '回報鍵寫清楚', '設定裡的回報按鍵改成「<em>複製回報文字：分類名稱</em>」，一看就知道按了會做什麼。',
        '回報只會帶「今天幾點後」、而且上面有打勾的分類的班機，整理好直接貼 LINE 群組。'],
      ['cog', 'yl', '分類可以自己改', '設定標題改成「分類設定（<em>名稱／顏色／登機門</em>）」，第一次開通完整版會提示一次。',
        '分類名稱、顏色、負責的登機門都可以照自己的工作區域改，只記在這台裝置。']] },
    { v: '2026-11-20b', d: '11/20', t: '新手引導＋年繳更划算', it: [
      ['check', '', '30 秒設定引導', '第一次打開會帶你設定<em>負責的登機門、組名、顏色、字體</em>，不想設定可以直接跳過。',
        '設定完就只看你要的班機；之後都能在「設定 › 分類設定」改。'],
      ['users', 'pk', '功能導覽', '一個一個指給你看：時間怎麼看、表定差、登機門顏色、設定在哪、怎麼更新。',
        '想再看一次：打開「設定」，最下面按「使用引導：重新設定」或「功能導覽」。'],
      ['unlock', 'yl', '365 天方案標出省多少', '訂閱頁把 <em>365 天方案</em>放第一個，直接標「最划算・省 NT$90」。',
        '365 天 NT$990，平均每月不到 NT$83；買 12 次 30 天要 NT$1,080。']] },
    { v: '2026-11-21', d: '11/21', t: '免費版看 4 小時', it: [
      ['clock', '', '免費版延長到 4 小時', '免費版現在可以看<em>現在起 4 小時</em>的班機（原本 3 小時）。',
        '要看整天、明天或自訂時段，訂閱完整版就能隨意切換。'],
      ['check', 'pk', '引導按鍵移到左右兩側', '設定引導和功能導覽的「上一步／下一步」改放在<em>畫面左右兩側</em>，不會再被下面擋住。',
        '想再看一次：「設定」最下面按「使用引導」。']] },
    { v: '2026-11-22', d: '11/22', t: '抵達通知・時段鍵', it: [
      ['alert', 'pk', '班機抵達跳通知', '點開班機按「<em>抵達時通知我</em>」，班機一標抵達就跳通知（出境頁是起飛時）。',
        '訂閱完整版功能。網頁要允許瀏覽器通知，而且看板要開著；iPhone 用 Safari 的話要先「加入主畫面」。'],
      ['clock', '', '時段鍵改成每 6 小時', '四顆時段鍵統一成 <em>00–06、06–12、12–18、18–24</em>，App 跟網頁一樣。',
        '訂閱完整版還是可以按「自訂時段鍵」改成自己的上班時段。']] },
    { v: '2026-11-23', d: '11/23', t: 'App 關著也通知・桌面小工具', it: [
      ['alert', 'pk', 'App 關著也收得到抵達通知', 'iPhone App 按「<em>抵達時通知我</em>」後，App 關著也會跳通知（出境是起飛時）；班機取消也會通知。',
        '每班只通知一次，隔天自動取消。通知依機場公開資料，可能比現場晚幾分鐘，以現場為準。訂閱完整版功能；網頁版還是要開著看板。'],
      ['clock', 'yl', 'iPhone 桌面小工具', '不用開 App：<em>小</em>看下一班、<em>中</em>看接下來 3 班、<em>大</em>看 7 班＋1 小時人數（估計）。',
        '鎖定畫面也能放（長方形、圓形、一行文字）；可以選要看哪幾個分類。需要 App 1.4，訂閱完整版功能。'],
      ['users', '', 'Apple Watch 分類兩字標籤', '登機門色塊旁多了分類標籤，自動縮成兩個字：<em>分一、分二、大A、大B、一航、二航</em>。',
        '城市名放不下時會先拿掉「入境」小字，不再被擠成「…」。'],
      ['check', '', '功能導覽多一步', '功能導覽會指給你看「<em>抵達時通知我</em>」在哪裡：點班機的「詳細」就看得到。',
        '想再看一次：「設定」最下面按「功能導覽」。']] },
    { v: '2026-11-24', d: '11/24', t: '網頁版關著也通知', it: [
      ['alert', 'pk', '網頁版關著也收得到抵達通知', '按「<em>抵達時通知我</em>」並允許瀏覽器通知後，<em>看板關著也會跳通知</em>（出境是起飛時）。',
        '電腦、Android 用 Chrome／Edge 都可以；iPhone 要先用 Safari 把 tpeboard.com「加入主畫面」，從主畫面打開再按。每班只通知一次，訂閱完整版功能。']] },
    { v: '2026-11-30', d: '11/30', t: '第三航廈', it: [
      ['plane', 'yl', '三航標籤、三航篩選', '第三航廈北廊廳（<em>D11～D18</em>）的班機，登機門下面多一個黃色「<em>第三航廈</em>」標籤。',
        '北廊廳的旅客下機後一樣走回二航，官方資料仍寫「二航」，看板改用登機門自動判斷。']] },
    { v: '2026-12-01', d: '12/1', t: '詳細、設定改版', it: [
      ['cog', 'yl', '班機詳細換新版面', '點「詳細」後是兩欄格子，最上面一格是<em>雷達狀態</em>，下面兩顆大鍵「抵達時通知我」「看地圖」。', ''],
      ['cog', '', '設定分組卡片', '時段、分類、區域、回報、樣式、說明各一張卡片；10 種外觀樣式的卡片、詳細、小視窗都換成各自的配色。', '']] },
    { v: '2026-12-02', d: '12/2', t: '操作動畫、三航 C 區', it: [
      ['cog', 'yl', '科技感操作動畫', '卡片進場、按鍵光圈、詳細格子依序亮起；<em>10 種外觀樣式各有自己的動畫風格</em>，下一班的卡片外框會呼吸發光。', '手機設定開了「減少動態效果」會自動關掉動畫。'],
      ['plane', '', 'C11～C18 歸分點一', '三航北廊廳 C11～C18 跟 D11～D18 一樣照區分類，預設歸在第一個分類。', ''],
      ['cog', '', '分類設定改成小視窗', '點「分類設定」從下面跳出小視窗，不用再捲到最下面。', '']] },
    { v: '2026-12-04', d: '12/4', t: '使用說明文章', it: [
      ['check', '', '新增使用說明與機場資訊', '網站最下面多了接機、入境流程、第三航廈、班機狀態、人潮時段、看板使用教學等文章。', '免費版可以看<em>現在起 3 小時</em>的班機；訂閱完整版時段隨意切換。']] }
,
    { v: '2026-12-05', d: '12/5', t: '網頁自動換新版', it: [
      ['cog', '', '網頁自動更新到最新版', '網頁開著也會定時檢查，有新版就<em>自動換成新畫面</em>，不用自己清快取或重開。', '']] },
    { v: '2026-12-07', d: '12/7', t: 'App 1.4.7：新手體驗、看廣告解鎖', it: [
      ['unlock', 'yl', '新安裝送 2 天完整版（App）', '第一次安裝 App 的前 2 天，可以用<em>完整版的功能</em>（Apple Watch、桌面小工具除外）。', ''],
      ['unlock', '', '看廣告解鎖每次 1 小時（App）', '看一則廣告用進階功能 1 小時，每天 2 次。<em>預估人數、抵達通知</em>只限訂閱。', '群組回報文字免費版也能產生，看一則廣告可以一鍵複製一次。'],
      ['clock', '', '免費版看現在起 3 小時', '網頁版、App 的免費版都改成看<em>現在起 3 小時</em>的班機；訂閱完整版時段隨意切換。', '']] },
    { v: '2026-12-07b', d: '12/7', t: 'App 1.4.8：廣告時間送 30 分鐘、新版提醒', it: [
      ['clock', 'yl', '廣告時間可以領 30 分鐘（App）', '每 30 分鐘的廣告時間，可以選「<em>看完送 30 分鐘進階功能</em>」；不要的話照常播一般廣告。已經在試用中的不會再問。', ''],
      ['check', '', '有新版本會提醒（App）', 'App 有新版本時會提醒你更新，可以按「稍後」，每天最多提醒一次。', ''],
      ['check', '', '畫面細節修正', '第一次打開不會再同時跳好幾個視窗；像素街機外觀＋大字體時班號不再被登機門擋住；「落地後約幾分」字放大一點。', ''],
      ['check', '', '「隱藏已抵達」預設開啟', '新使用者打開就是隱藏已抵達 30 分鐘以上的班機；之前自己關過的照舊。', ''],
      ['check', '', '標題改成「出入境班機即時看板」', '入境、出境頁的標題統一；加到主畫面的名稱改成「桃機看板」。', '']] },
    { v: '2026-12-07g', d: '12/7', t: '用語整理、訂閱版預設看整天', it: [
      ['cog', 'yl', '預設分類改名', '預設分類改成「<em>第 1 組、第 2 組、A、D 區、B、C 區</em>」；自己改過名稱的不受影響。', ''],
      ['clock', '', '訂閱版打開就看整天', '訂閱完整版打開預設看整天的班機；免費版一樣看現在起 3 小時。', ''],
      ['check', '', '「預估到店」改叫「預估出關」', '點開班機詳細裡的「預估出關」＝落地後約 20 分鐘，旅客大概開始走出來的時間。', ''],
      ['check', '', '設定最下面顯示版本', '說明、更新日誌下面多一行版本，App 會寫 App 版本和畫面版本，方便對照網頁版。', ''],
      ['check', '', '修正同一班顯示兩次', '跨午夜的班機在今天、明天兩份資料都有時，同一班號同一天只顯示一次（網頁、App、手錶、小工具）。', '']] },
    { v: '2026-12-10c', d: '12/10', t: '已抵達、已起飛的班機正確隱藏', it: [
      ['clock', '', '過午夜的班機也會收起', '前一天表定、過了午夜才抵達／起飛的班機，<em>30 分鐘後</em>一樣自動收起，不會一直掛在上面。', ''],
      ['check', '', '「隱藏已抵達／已起飛」回到預設開啟', '之前被關掉的統一打開一次；之後自己關掉的會照舊記住。手錶版也預設開啟。', '']] },
    { v: '2026-12-11a', d: '12/11', t: '1.4.9：回報搬到「空檔」', it: [
      ['copy', '', '回報放進空檔頁', '「今天幾點後」「<em>複製回報文字</em>」「開會時間」「開會設定」從「設定」搬到「<em>空檔</em>」頁，排會、回報跟空檔放一起看。',
        '按上面「空檔」鍵就看得到；設定頁不再放回報。']] },
    { v: '2026-12-12a', d: '12/12', t: '1.5.0：版本號統一', it: [
      ['check', '', '網頁和 App 用同一個版本號', '設定最下面的版本改成跟 App 一樣的號碼（這版是 <em>1.5.0</em>）。',
        'App 會顯示「App 版本・畫面版本」，兩個數字不一樣就代表 App 還沒更新到最新網頁。']] },
    { v: '2026-12-13a', d: '12/13', t: '1.5.1：延誤班機也會回報', it: [
      ['copy', '', '延誤到回報時間後的班機照報', '表定在「今天幾點後」之前、但延誤還沒到的班機，回報會照列並標「<em>延誤</em>」；延到過午夜的排在最後。',
        '例：表定 21:30 的杭州延誤到 22:34，22:30 後的回報也會列出來。']] }
  ];
  var K = 'tpenews1', seen = '';
  try { seen = localStorage.getItem(K) || ''; } catch (e) {}
  /* 12/7：第一次來的人不跳更新日誌（還沒看過引導＝新使用者），直接記成看過最新版 */
  try { if (!seen && !localStorage.getItem('guide1') && !/[?&]news=1/.test(location.search)) { localStorage.setItem(K, NEWS[NEWS.length - 1].v); seen = NEWS[NEWS.length - 1].v; } } catch (e) {}
  var list = NEWS.filter(function (n) { return n.v > seen; });
  if (/[?&]news=1/.test(location.search)) list = NEWS;
  window.__TPE_NEWS = NEWS;
  if (!list.length || /changelog\.html$/.test(location.pathname)) return;
  function ic(n) { return '<svg class="ic" viewBox="0 0 24 24"><use href="#i-' + n + '"/></svg>'; }
  function show() {
    if (D.getElementById('fxnews')) return;
    /* 12/7：手錶提醒、設定引導、導覽、訂閱頁開著時先不跳，關掉後再跳（不疊在一起） */
    if (D.getElementById('fxmv') || D.getElementById('setupg') || D.getElementById('tourg') || D.getElementById('paywall')) { setTimeout(show, 1500); return; }
    var n = 0, h = '', lastD = '';
    list.forEach(function (s) {
      if (s.d !== lastD) { lastD = s.d; h += '<div class="nw-d"><i>' + s.d + '</i><span>' + list.filter(function (x) { return x.d === s.d; }).map(function (x) { return x.t; }).join('、') + '</span></div>'; }
      s.it.forEach(function (x) { h += '<div class="nw-i ' + x[1] + '" style="--n:' + (n++) + '" role="button" tabindex="0" aria-expanded="false"><div class="nw-ic">' + ic(x[0]) + '</div><div><b>' + x[2] + '<u>看更多 ▾</u></b><p>' + x[3] + '</p><div class="nw-x"><div>' + x[4] + '</div></div></div></div>'; });
    });
    var o = D.createElement('div'); o.id = 'fxnews'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-label', '更新資訊');
    o.innerHTML = '<div class="nw"><div class="nw-h"><small>WHAT\'S NEW</small><b>看板更新了</b></div><div class="nw-b">' + h + '</div>' +
      '<div class="nw-f"><a class="nw-log" href="changelog.html">完整更新日誌 ›</a><button type="button" class="nw-go">開始使用</button></div></div>';
    function close() { try { localStorage.setItem(K, NEWS[NEWS.length - 1].v); } catch (e) {} o.classList.add('out'); setTimeout(function () { o.remove(); }, 260); }
    o.querySelector('.nw-go').onclick = close;
    [].forEach.call(o.querySelectorAll('.nw-i'), function (it) { it.addEventListener('click', function () { var op = it.classList.toggle('open'); it.setAttribute('aria-expanded', op ? 'true' : 'false'); var u = it.querySelector('b u'); if (u) u.textContent = op ? '收起 ▴' : '看更多 ▾'; }); });
    o.addEventListener('click', function (e) { if (e.target === o) close(); });
    o.querySelector('.nw-log').addEventListener('click', function () { try { localStorage.setItem(K, NEWS[NEWS.length - 1].v); } catch (e) {} });
    D.body.appendChild(o);
  }
  function go() { setTimeout(show, 1700); }
  if (D.readyState === 'complete') go(); else addEventListener('load', go);
})();
