/* 12/28：文章頁共用的入境班機資料。先用中繼站（幾分鐘內的新資料），失敗才退回 data.json 快照；城市中文名取自快照 */
window.fltSrc=function(){
  function get(u){var c=null;try{c=new AbortController()}catch(e){}var k=setTimeout(function(){try{c&&c.abort()}catch(e){}},8000);
    return fetch(u,{signal:c?c.signal:undefined}).then(function(r){clearTimeout(k);if(!r.ok)throw 0;return r.json()},function(e){clearTimeout(k);throw e})}
  function no(){return null}
  return Promise.all([get('https://tpe-board.xsos32.workers.dev/snap')['catch'](no),get('https://xsos32-design.github.io/T2arrival21402153/data.json?v='+Math.floor(Date.now()/600000))['catch'](no)]).then(function(a){
    var s=a[0],o=a[1];
    if(!s||!s.d||!s.f||!s.f.length){if(o&&o.d)return o;throw new Error('no data')}
    var city={},seen={},out=[],b=Date.parse(s.d.replace(/\//g,'-')+'T00:00:00Z');
    ((o&&o.d)||[]).forEach(function(f){if(f.Dep&&f.CityName)city[f.Dep]=f.CityName});
    function ds(n){return new Date(b+(n||0)*864e5).toISOString().slice(0,10).replace(/-/g,'/')}
    function hm(x){return x?String(x).slice(0,2)+':'+String(x).slice(2,4)+':00':''}
    s.f.forEach(function(r){var od=ds(r[6]),k=r[0]+od;if(seen[k])return;seen[k]=1;
      out.push({flightCode:r[0],Dep:r[1],CityName:city[r[1]]||r[1],Gate:r[2],BNO:r[3],ODate:od,OTime:hm(r[4]),RDate:r[5]?ds(r[7]):'',RTime:hm(r[5]),Memo:r[8]||''})});
    return {t:s.t,d:out}})};
