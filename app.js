/* 앱테크 트래커 — 모든 데이터는 이 기기의 localStorage에만 저장됩니다. */
(function () {
  "use strict";

  var KEY = "apptech-tracker:v1";
  var PALETTE = ["#FF7A59", "#5030E5", "#21C7A8", "#37A9F2", "#FFB020", "#F2669B"];

  var SEED = [
    { name: "[예시] 캐시워크", current: 3200, target: 5000, memo: "5,000원부터 계좌 출금", color: "#FF7A59" },
    { name: "[예시] 토스 만보기", current: 12500, target: 10000, memo: "10,000원부터 토스뱅크 즉시", color: "#37A9F2" },
    { name: "[예시] 모니모", current: 1800, target: 30000, memo: "30,000원 이상 · 신한 계좌", color: "#5030E5" }
  ];

  var db = load();
  var editingId = null;
  var detailId = null;
  var dtCustom = false;
  var pendingWithdrawId = null;
  var pendingColor = PALETTE[0];
  var confirmAction = null;
  var toastTimer = null;

  /* ---------- 저장 ---------- */
  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  function num(v) {
    var n = Number(String(v == null ? "" : v).replace(/[^\d.-]/g, ""));
    return isFinite(n) ? Math.max(0, Math.round(n)) : 0;
  }
  function normalize(raw) {
    var items = [];
    if (raw && Array.isArray(raw.items)) items = raw.items;
    else if (Array.isArray(raw)) items = raw;
    items = items
      .filter(function (it) { return it && typeof it === "object"; })
      .map(function (it, i) {
        return {
          id: typeof it.id === "string" && it.id ? it.id : uid() + i,
          name: String(it.name == null ? "이름 없음" : it.name).slice(0, 40),
          current: num(it.current),
          target: num(it.target),
          memo: String(it.memo == null ? "" : it.memo).slice(0, 60),
          color: /^#[0-9a-fA-F]{6}$/.test(it.color || "") ? it.color : PALETTE[i % PALETTE.length],
          createdAt: Number(it.createdAt) || Date.now() + i,
          withdrawnTotal: num(it.withdrawnTotal),
          example: !!it.example
        };
      });
    return {
      items: items,
      seeded: !!(raw && raw.seeded),
      filter: ["all", "ready", "saving"].indexOf(raw && raw.filter) >= 0 ? raw.filter : "all",
      sort: raw && raw.sort === "recent" ? "recent" : "rate"
    };
  }
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) return normalize(JSON.parse(raw));
    } catch (e) { /* 저장소를 못 읽으면 예시 데이터로 시작 */ }
    var seed = normalize({
      items: SEED.map(function (s, i) {
        return Object.assign({}, s, { id: uid() + i, createdAt: Date.now() + i, example: true });
      }),
      seeded: true
    });
    try { localStorage.setItem(KEY, JSON.stringify(seed)); } catch (e) {}
    return seed;
  }
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(db));
      return true;
    } catch (e) {
      toast("저장 공간이 가득 찼어요. JSON으로 백업해 주세요");
      return false;
    }
  }

  /* ---------- 계산 ---------- */
  function rate(it) {
    if (!it.target) return it.current > 0 ? 100 : 0;
    return (it.current / it.target) * 100;
  }
  function isReady(it) { return it.target > 0 && it.current >= it.target; }
  function fmt(n) { return Number(n || 0).toLocaleString("ko-KR") + "원"; }
  function fmtNum(n) { return Number(n || 0).toLocaleString("ko-KR"); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function pctSmall(r) {
    var n = r >= 100 ? Math.round(r) : Math.floor(r);
    return n > 999 ? "999+" : String(n);
  }
  function pctText(r) { return pctSmall(r) + "%"; }

  /* 원형 링 SVG — viewBox 0 0 100 100 */
  function ringSVG(pct, color, stroke) {
    var c = 2 * Math.PI * 44;
    var p = Math.max(0, Math.min(100, pct));
    var off = c * (1 - p / 100);
    return '<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">' +
      '<circle cx="50" cy="50" r="44" fill="none" stroke="' + color + '" stroke-opacity=".13" stroke-width="' + stroke + '"/>' +
      '<circle cx="50" cy="50" r="44" fill="none" stroke="' + color + '" stroke-width="' + stroke + '" stroke-linecap="round" ' +
      'stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '" transform="rotate(-90 50 50)"/>' +
      "</svg>";
  }

  /* ---------- 메인 렌더 ---------- */
  function render() {
    var items = db.items;
    var total = items.reduce(function (s, it) { return s + it.current; }, 0);
    var target = items.reduce(function (s, it) { return s + it.target; }, 0);
    var ready = items.filter(isReady).length;
    var avg = items.length
      ? items.reduce(function (s, it) { return s + Math.min(100, rate(it)); }, 0) / items.length
      : 0;

    document.getElementById("hTotal").textContent = fmt(total);
    document.getElementById("hCount").textContent = items.length + "개 등록";
    document.getElementById("hReady").textContent = ready + "개 출금 가능";
    document.getElementById("hMeta").textContent =
      "현재 " + fmt(total) + " / 총 목표 " + fmt(target) + " · 평균 달성률 " + Math.round(avg) + "%";
    document.getElementById("hBar").style.width = Math.min(100, target ? (total / target) * 100 : 0) + "%";

    document.querySelectorAll(".chip").forEach(function (c) {
      var on = c.getAttribute("data-filter") === db.filter;
      c.classList.toggle("active", on);
      c.setAttribute("aria-selected", on ? "true" : "false");
    });
    document.getElementById("sortSelect").value = db.sort;

    var list = items.slice();
    if (db.filter === "ready") list = list.filter(isReady);
    if (db.filter === "saving") list = list.filter(function (it) { return !isReady(it); });
    list.sort(db.sort === "recent"
      ? function (a, b) { return b.createdAt - a.createdAt; }
      : function (a, b) { return rate(b) - rate(a) || b.current - a.current; });

    var box = document.getElementById("list");
    var html = "";
    if (!list.length) {
      html += '<div class="empty"><div class="emoji">' + (items.length ? "🔍" : "🌱") + "</div><p>" +
        (items.length
          ? "이 필터에 해당하는 앱테크가 없어요.<br>다른 탭을 눌러 보세요."
          : "아직 등록한 앱테크가 없어요.<br>아래 <b>+ 새 앱테크</b>로 추가해 보세요.") +
        "</p></div>";
    } else {
      html += list.map(cardHTML).join("");
    }
    html += addCardHTML();
    box.innerHTML = html;
  }

  function cardHTML(it) {
    var r = rate(it);
    var ready = isReady(it);
    var color = it.color || PALETTE[0];
    var remain = Math.max(0, it.target - it.current);
    return '<button type="button" class="card' + (ready ? " is-ready" : "") + '" data-id="' + esc(it.id) + '" ' +
      'aria-label="' + esc(it.name) + " 상세 열기, 달성률 " + pctText(r) + ", " + fmt(it.current) + " / " + fmt(it.target) + '">' +
      '<span class="ring">' + ringSVG(r, color, 9) +
        '<b class="ring-pct"><span>' + pctSmall(r) + "<small>%</small></span></b></span>" +
      '<span class="card-name">' + esc(it.name) + "</span>" +
      '<span class="card-amt"><b>' + fmt(it.current) + "</b> / " + fmt(it.target) + "</span>" +
      '<span class="card-foot">' +
        (ready
          ? '<span class="badge">✓ 출금 가능</span>'
          : '<span class="card-remain">남은 ' + fmt(remain) + "</span>") +
      "</span>" +
      "</button>";
  }

  function addCardHTML() {
    return '<button type="button" class="card card-add" id="cardAdd" aria-label="새 앱테크 추가">' +
      '<span class="plus"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" ' +
      'stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></span>' +
      '<span class="add-label">새 앱테크</span>' +
      "</button>";
  }

  /* ---------- 상세 시트 ---------- */
  function renderDetail() {
    var it = detailId ? find(detailId) : null;
    if (!it) {
      detailId = null;
      if (document.getElementById("detailSheet").classList.contains("open")) closeSheet("detailSheet");
      return;
    }
    var r = rate(it);
    var ready = isReady(it);
    var remain = Math.max(0, it.target - it.current);
    var color = it.color || PALETTE[0];

    document.getElementById("dtTitle").innerHTML =
      '<span class="dot" style="background:' + color + '"></span>' + esc(it.name);

    var html = "" +
      '<div class="dt-hero">' +
        '<div class="dt-ring">' + ringSVG(r, color, 8) +
          '<div class="dt-ring-txt"><b>' + pctSmall(r) + "<small>%</small></b><small>달성률</small></div>" +
        "</div>" +
        '<div class="dt-info">' +
          '<div class="dt-current">' + fmt(it.current) + "</div>" +
          '<div class="dt-target">/ ' + fmt(it.target) + " 목표</div>" +
          (ready
            ? '<div class="dt-remain ready">✓ 출금 가능</div>'
            : '<div class="dt-remain">남은 금액 <b>' + fmt(remain) + "</b></div>") +
        "</div>" +
      "</div>" +
      '<div class="dt-stats">' +
        "<div><span>누적 출금</span><b>" + fmt(it.withdrawnTotal) + "</b></div>" +
        "<div><span>출금 기준</span><b>" + fmt(it.target) + "</b></div>" +
      "</div>" +
      '<div class="dt-memo"><span>메모</span><p class="' + (it.memo ? "" : "muted") + '">' +
        (it.memo ? esc(it.memo) : "메모가 없어요") + "</p></div>" +
      '<div class="dt-quick">' +
        '<button type="button" data-dt="add" data-amount="100">+100</button>' +
        '<button type="button" data-dt="add" data-amount="500">+500</button>' +
        '<button type="button" data-dt="add" data-amount="1000">+1,000</button>' +
        '<button type="button" class="accent" data-dt="custom">직접 입력</button>' +
      "</div>" +
      '<div class="dt-custom' + (dtCustom ? "" : " hidden") + '">' +
        '<input type="text" inputmode="numeric" data-dt-input placeholder="금액 입력 (원)" autocomplete="off">' +
        '<div class="dt-custom-row">' +
          '<button type="button" data-dt="custom-add">더하기</button>' +
          '<button type="button" data-dt="custom-set">덮어쓰기</button>' +
        "</div>" +
      "</div>" +
      '<button type="button" class="btn-withdraw" data-dt="withdraw">' +
        '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg>' +
        "출금 완료" +
      "</button>" +
      '<div class="dt-foot">' +
        '<button type="button" data-dt="edit">수정</button>' +
        '<button type="button" class="danger" data-dt="delete">삭제</button>' +
      "</div>";

    document.getElementById("detailBody").innerHTML = html;
  }

  function focusDtInput() {
    var input = document.querySelector("#detailBody [data-dt-input]");
    if (input) setTimeout(function () { input.focus(); }, 60);
  }

  /* ---------- 동작 ---------- */
  function find(id) {
    for (var i = 0; i < db.items.length; i++) if (db.items[i].id === id) return db.items[i];
    return null;
  }
  function toast(msg) {
    var el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 2000);
  }
  function shortName(name) { return String(name || "").replace(/^\[예시\]\s*/, ""); }
  function refresh() {
    render();
    updateExamples();
    if (detailId) renderDetail();
  }
  function addAmount(id, amount) {
    var it = find(id);
    if (!it || !amount) return;
    it.current += amount;
    save();
    refresh();
    toast(shortName(it.name) + " +" + fmtNum(amount) + "원");
  }
  function setAmount(id, amount) {
    var it = find(id);
    if (!it) return;
    it.current = amount;
    save();
    refresh();
    toast("현재 금액을 " + fmt(amount) + "으로 바꿨어요");
  }
  function withdraw(id, mode) {
    var it = find(id);
    if (!it) return;
    var amount = mode === "partial" ? Math.min(it.current, it.target) : it.current;
    it.withdrawnTotal += amount;
    it.current = mode === "partial" ? Math.max(0, it.current - it.target) : 0;
    save();
    refresh();
    closeSheet("withdrawSheet");
    toast(fmt(amount) + " 출금 처리 완료!");
  }

  /* ---------- 시트 ---------- */
  function openSheet(id) {
    var el = document.getElementById(id);
    el.classList.add("open");
    el.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
  }
  function closeSheet(id) {
    var el = document.getElementById(id);
    el.classList.remove("open");
    el.setAttribute("aria-hidden", "true");
    if (!document.querySelector(".sheet-wrap.open")) document.body.style.overflow = "";
    if (id === "detailSheet") { detailId = null; dtCustom = false; }
  }
  function openConfirm(title, desc, okLabel, fn) {
    document.getElementById("cfTitle").textContent = title;
    document.getElementById("cfDesc").textContent = desc;
    var ok = document.getElementById("cfOk");
    ok.textContent = okLabel;
    confirmAction = fn;
    openSheet("confirmSheet");
  }

  function openDetail(id) {
    if (!find(id)) return;
    detailId = id;
    dtCustom = false;
    renderDetail();
    openSheet("detailSheet");
  }

  function renderSwatches() {
    var list = PALETTE.slice();
    if (pendingColor && list.indexOf(pendingColor) < 0) list.unshift(pendingColor);
    document.getElementById("swatches").innerHTML = list.map(function (c) {
      return '<button type="button" class="swatch' + (c === pendingColor ? " active" : "") +
        '" data-color="' + c + '" style="background:' + c + '" aria-label="색상 ' + c + '"></button>';
    }).join("");
  }

  function openEdit(id) {
    editingId = id || null;
    var it = id ? find(id) : null;
    document.getElementById("editTitle").textContent = it ? "앱테크 수정" : "앱테크 추가";
    document.getElementById("fId").value = it ? it.id : "";
    document.getElementById("fName").value = it ? it.name : "";
    document.getElementById("fCurrent").value = it ? String(it.current) : "";
    document.getElementById("fTarget").value = it ? String(it.target) : "";
    document.getElementById("fMemo").value = it ? it.memo : "";
    document.getElementById("btnDelete").style.display = it ? "" : "none";
    pendingColor = it ? it.color : PALETTE[db.items.length % PALETTE.length];
    renderSwatches();
    openSheet("editSheet");
  }

  function openWithdraw(id) {
    var it = find(id);
    if (!it) return;
    if (it.current <= 0) { toast("출금할 금액이 없어요"); return; }
    pendingWithdrawId = id;
    document.getElementById("wdCurrent").textContent = fmt(it.current);
    document.getElementById("wdTarget").textContent = fmt(it.target);
    document.getElementById("wdDesc").textContent = isReady(it)
      ? "출금 기준을 넘었어요. 출금 후 잔액을 어떻게 처리할까요?"
      : "아직 출금 기준에 도달하지 않았어요. 그래도 출금 처리할까요?";
    document.getElementById("wdPartial").textContent = it.current > it.target
      ? "출금 기준 금액만 차감 (" + fmt(it.current - it.target) + " 유지)"
      : "출금 기준 금액만 차감";
    openSheet("withdrawSheet");
  }

  function askDelete(id) {
    var it = find(id);
    if (!it) return;
    openConfirm("삭제할까요?", '"' + it.name + '" 항목을 목록에서 지울게요. 되돌릴 수 없어요.', "삭제", function () {
      db.items = db.items.filter(function (x) { return x.id !== id; });
      if (detailId === id) detailId = null;
      save();
      refresh();
      closeSheet("detailSheet");
      toast("삭제했어요");
    });
  }

  /* ---------- 백업 ---------- */
  function backupData() {
    return {
      app: "apptech-tracker",
      version: 1,
      exportedAt: new Date().toISOString(),
      items: db.items.map(function (it) {
        return {
          name: it.name, current: it.current, target: it.target, memo: it.memo,
          color: it.color, createdAt: it.createdAt, withdrawnTotal: it.withdrawnTotal,
          example: it.example
        };
      })
    };
  }
  function exportFile() {
    try {
      var blob = new Blob([JSON.stringify(backupData(), null, 2)], { type: "application/json" });
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "apptech-backup-" + new Date().toISOString().slice(0, 10) + ".json";
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      toast("백업 파일을 만들었어요");
    } catch (e) {
      toast("내보내기에 실패했어요. JSON 복사를 이용해 주세요");
    }
  }
  function exportClip() {
    var text = JSON.stringify(backupData());
    function done() { toast("JSON을 클립보드에 복사했어요"); }
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); done(); }
      catch (e) { toast("복사에 실패했어요. 파일로 내보내 주세요"); }
      ta.remove();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else fallback();
  }
  function importFile(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var data = JSON.parse(String(reader.result));
        var incoming = normalize(data);
        if (!incoming.items.length) { toast("불러올 항목이 없어요"); return; }
        openConfirm("불러오기", "현재 목록 " + db.items.length + "개를 백업 파일의 " +
          incoming.items.length + "개로 바꿀까요?", "불러오기", function () {
            db.items = incoming.items;
            db.seeded = true;
            detailId = null;
            save();
            refresh();
            closeSheet("detailSheet");
            toast(incoming.items.length + "개 항목을 불러왔어요");
          });
      } catch (e) {
        toast("JSON 파일을 읽지 못했어요");
      }
    };
    reader.onerror = function () { toast("파일을 읽지 못했어요"); };
    reader.readAsText(file);
  }
  function updateExamples() {
    var n = db.items.filter(function (it) { return it.example; }).length;
    document.getElementById("exampleCount").textContent = n ? "예시 " + n + "개" : "남은 예시 없음";
    document.getElementById("btnClearExamples").style.display = n ? "" : "none";
    var banner = document.getElementById("exampleBanner");
    banner.classList.toggle("hidden", !n);
    document.getElementById("exampleBannerCount").textContent = "예시 " + n + "개";
  }

  function askClearExamples() {
    var n = db.items.filter(function (it) { return it.example; }).length;
    if (!n) return;
    openConfirm("예시 데이터 지우기", "예시 항목 " + n + "개를 지울까요? 직접 추가한 항목은 그대로 남아요.", "지우기", function () {
      db.items = db.items.filter(function (it) { return !it.example; });
      if (detailId && !find(detailId)) detailId = null;
      save();
      refresh();
      closeSheet("detailSheet");
      toast("예시 데이터를 지웠어요");
    });
  }

  /* ---------- 이벤트 ---------- */
  document.getElementById("list").addEventListener("click", function (e) {
    if (e.target.closest("#cardAdd")) { openEdit(null); return; }
    var card = e.target.closest(".card[data-id]");
    if (card) openDetail(card.getAttribute("data-id"));
  });

  document.getElementById("detailBody").addEventListener("click", function (e) {
    var btn = e.target.closest("[data-dt]");
    if (!btn) return;
    var act = btn.getAttribute("data-dt");
    var it = detailId ? find(detailId) : null;
    if (!it) return;

    if (act === "add") {
      addAmount(it.id, Number(btn.getAttribute("data-amount")) || 0);
    } else if (act === "custom") {
      dtCustom = !dtCustom;
      renderDetail();
      if (dtCustom) focusDtInput();
    } else if (act === "custom-add" || act === "custom-set") {
      var input = document.querySelector("#detailBody [data-dt-input]");
      var v = num(input ? input.value : 0);
      if (!v) { toast("금액을 입력해 주세요"); return; }
      if (act === "custom-add") {
        addAmount(it.id, v);
      } else {
        setAmount(it.id, v);
      }
    } else if (act === "withdraw") {
      openWithdraw(it.id);
    } else if (act === "edit") {
      var id = it.id;
      closeSheet("detailSheet");
      openEdit(id);
    } else if (act === "delete") {
      askDelete(it.id);
    }
  });

  document.getElementById("detailBody").addEventListener("keydown", function (e) {
    if (e.key !== "Enter") return;
    var el = e.target;
    if (!el || !el.hasAttribute("data-dt-input")) return;
    e.preventDefault();
    var v = num(el.value);
    if (!v) { toast("금액을 입력해 주세요"); return; }
    if (detailId) addAmount(detailId, v);
  });

  document.querySelectorAll(".chip").forEach(function (chip) {
    chip.addEventListener("click", function () {
      db.filter = chip.getAttribute("data-filter");
      save();
      render();
    });
  });

  document.getElementById("sortSelect").addEventListener("change", function (e) {
    db.sort = e.target.value === "recent" ? "recent" : "rate";
    save();
    render();
  });

  document.getElementById("btnSettings").addEventListener("click", function () {
    updateExamples();
    openSheet("settingsSheet");
  });

  document.getElementById("editForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var id = document.getElementById("fId").value;
    var name = document.getElementById("fName").value.trim();
    var target = num(document.getElementById("fTarget").value);
    var current = num(document.getElementById("fCurrent").value);
    var memo = document.getElementById("fMemo").value.trim();
    if (!name) { toast("앱테크 이름을 입력해 주세요"); return; }
    if (!target) { toast("출금 기준 금액을 입력해 주세요"); return; }

    if (id && find(id)) {
      var it = find(id);
      it.name = name; it.target = target; it.current = current; it.memo = memo; it.color = pendingColor;
      toast("수정했어요");
    } else {
      db.items.push({
        id: uid(), name: name, current: current, target: target, memo: memo,
        color: pendingColor, createdAt: Date.now(), withdrawnTotal: 0, example: false
      });
      toast("앱테크를 추가했어요");
    }
    save();
    refresh();
    closeSheet("editSheet");
  });

  document.getElementById("btnDelete").addEventListener("click", function () {
    var id = document.getElementById("fId").value;
    var it = find(id);
    if (!it) return;
    closeSheet("editSheet");
    askDelete(id);
  });

  document.getElementById("swatches").addEventListener("click", function (e) {
    var b = e.target.closest("[data-color]");
    if (!b) return;
    pendingColor = b.getAttribute("data-color");
    renderSwatches();
  });

  document.getElementById("wdReset").addEventListener("click", function () {
    if (pendingWithdrawId) withdraw(pendingWithdrawId, "full");
  });
  document.getElementById("wdPartial").addEventListener("click", function () {
    if (pendingWithdrawId) withdraw(pendingWithdrawId, "partial");
  });

  document.getElementById("btnClearExamples").addEventListener("click", askClearExamples);
  document.getElementById("btnClearExamplesInline").addEventListener("click", askClearExamples);

  document.getElementById("btnExportFile").addEventListener("click", exportFile);
  document.getElementById("btnExportClip").addEventListener("click", exportClip);
  document.getElementById("btnImport").addEventListener("click", function () {
    document.getElementById("fileInput").click();
  });
  document.getElementById("fileInput").addEventListener("change", function (e) {
    var f = e.target.files && e.target.files[0];
    if (f) importFile(f);
    e.target.value = "";
  });

  document.getElementById("cfOk").addEventListener("click", function () {
    var fn = confirmAction;
    confirmAction = null;
    closeSheet("confirmSheet");
    if (typeof fn === "function") fn();
  });

  document.addEventListener("click", function (e) {
    var closer = e.target.closest("[data-close]");
    if (closer) closeSheet(closer.getAttribute("data-close"));
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      var opens = document.querySelectorAll(".sheet-wrap.open");
      if (opens.length) closeSheet(opens[opens.length - 1].id);
    }
  });

  window.addEventListener("storage", function (e) {
    if (e.key === KEY) { db = load(); refresh(); }
  });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").catch(function () {});
    });
  }

  render();
  updateExamples();
})();
