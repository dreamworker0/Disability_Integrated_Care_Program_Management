// 서비스 워커 강제 퍼지 (PURGE_VER을 바꾸면 재실행)
//
// 예전 버전이 남긴 서비스 워커·캐시를 한 번 비우고 새로고침한다. 새로고침은 **실제로 비운 것이 있을 때만**
// 한다 — 예전에는 무조건 1초 뒤 새로고침해서, 처음 방문한 사람(지울 것이 없는 사람)도 랜딩이 뜨자마자
// 한 번 다시 로드됐다. 그 사이 문의 모달을 열거나 입력을 시작했으면 내용이 사라졌다
// (2026-11 P2 E2E 가 고정 대기를 상태 대기로 바꾸자 master CI 에서 드러났다).
(function () {
    var PURGE_KEY = 'sw_purge_v';
    var PURGE_VER = '4';
    if (localStorage.getItem(PURGE_KEY) === PURGE_VER) return;

    var none = function () { return 0; };
    var jobs = [];
    if ('serviceWorker' in navigator) {
        jobs.push(navigator.serviceWorker.getRegistrations().then(function (regs) {
            return Promise.all(regs.map(function (r) { return r.unregister(); })).then(function () { return regs.length; });
        }).catch(none));
    }
    if (typeof caches !== 'undefined') {
        jobs.push(caches.keys().then(function (names) {
            return Promise.all(names.map(function (n) { return caches.delete(n); })).then(function () { return names.length; });
        }).catch(none));
    }
    // IndexedDB 선별 삭제 — Firestore/Firebase 오프라인 캐시는 보존
    if (typeof indexedDB !== 'undefined' && indexedDB && indexedDB.databases) {
        jobs.push(indexedDB.databases().then(function (dbs) {
            var targets = dbs.filter(function (d) {
                return d.name && d.name.indexOf('firestore') === -1 && d.name.indexOf('firebase') === -1;
            });
            targets.forEach(function (d) { indexedDB.deleteDatabase(d.name); });
            return targets.length;
        }).catch(none));
    }
    localStorage.setItem(PURGE_KEY, PURGE_VER);

    Promise.all(jobs).then(function (counts) {
        var purged = counts.some(function (c) { return c > 0; });
        if (purged) location.reload();
    });
})();
