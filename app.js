/* 앱테크 트래커 — 모든 데이터는 이 기기의 localStorage에만 저장됩니다. */
(function () {
  "use strict";

  var KEY = "apptech-tracker:v1";
  var PALETTE = ["#6366f1", "#ec4899", "#f59e0b", "#10b981", "#0ea5e9", "#8b5cf6"];

  var SEED = [
    { name: "[예시] 캐시워크", current: 3200, target: 5000, memo: "5,000원부터 계좌 출금", color: "#f59e0b" },
    { name: "[예시] 토스 만보기", current: 12500, target: 10000, memo: "10,000원부터 토스뱅크 즉시", color: "#0ea5e9" },
    { name: "[예시] 모니모", current: 1800, target: 30000, memo: "30,000원 이상 · 신한 계좌", color: "#6366f1" }
  ];

  var db = load();
  var editingId = null;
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
  function pct(n) { return Math.round(n) + "%"; }

  /* ---------- 렌더 ---------- */
  function render() {
    var items = db.items;
    var total = items.reduce(function (s, it) { return s + it.current; }, 0);
    var target = items.reduce(function (s, it) { return s + it.target; }, 0);
    var ready = items.filter(isReady).length;
    var avg = items.length
      ? items.reduce(function (s, it) { return s + Math.min(100, rate(it)); }, 0) / items.length
      : 0;

    document.getElementById("sumTotal").textContent = fmt(total);
    document.getElementById("sumCount").textContent = items.length;
    document.getElementById("sumReady").textContent = ready;
    document.getElementById("sumTarget").textContent = fmt(target);
    document.getElementById("sumRate").textContent = pct(avg);
    document.getElementById("sumBar").style.width = Math.min(100, target ? (total / target) * 100 : 0) + "%";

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
    if (!list.length) {
      box.innerHTML = '<div class="empty"><div class="emoji">' +
        (items.length ? "🔍" : "🌱") + '</div><p>' +
        (items.length
          ? "이 필터에 해당하는 앱테크가 없어요.<br>다른 탭을 눌러 보세요."
          : "아직 등록한 앱테크가 없어요.<br>오른쪽 아래 <b>+</b> 버튼으로 추가해 보세요.") +
        "</p></div>";
      return;
    }
    box.innerHTML = list.map(cardHTML).join("");
  }

  function cardHTML(it) {
    var r = rate(it);
    var ready = isReady(it);
    var remain = Math.max(0, it.target - it.current);
    var w = Math.min(100, r);
    var color = it.color || PALETTE[0];
    return '' +
      '<article class="item' + (ready ? " is-ready" : "") + '" data-id="' + esc(it.id) + '">' +
        '<div class="item-head">' +
          '<span class="dot" style="background:' + color + '"></span>' +
          '<h2 class="item-name">' + esc(it.name) + "</h2>" +
          (ready ? '<span class="badge">✅ 출금 가능</span>' : "") +
          '<button class="edit-btn" data-act="edit" aria-label="' + esc(it.name) + ' 수정">' +
            '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
            '<path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17v3z"/></svg>' +
          "</button>" +
        "</div>" +
        '<div class="amount-row">' +
          '<span class="amount">' + fmt(it.current) + "</span>" +
          '<span class="amount-of">/ ' + fmt(it.target) + "</span>" +
          '<em class="rate" style="color:' + color + '">' + pct(r) + "</em>" +
        "</div>" +
        '<div class="bar"><i style="width:' + w + "%;background:linear-gradient(90deg," + color + "," + color + 'cc)"></i></div>' +
        '<div class="meta">' +
          (ready
            ? '<span class="goal">🎉 목표 달성 · 출금할 수 있어요</span>'
            : "<span>남은 금액 <b>" + fmt(remain) + "</b></span>") +
          (it.withdrawnTotal > 0 ? '<span class="withdrawn">누적 출금 ' + fmt(it.withdrawnTotal) + "</span>" : "") +
        "</div>" +
        (it.memo ? '<p class="memo">' + esc(it.memo) + "</p>" : "") +
        '<div class="quick">' +
          '<button class="qbtn" data-act="add" data-amount="100">+100</button>' +
          '<button class="qbtn" data-act="add" data-amount="500">+500</button>' +
          '<button class="qbtn" data-act="add" data-amount="1000">+1,000</button>' +
          '<button class="qbtn accent" data-act="custom">직접 입력</button>' +
        "</div>" +
        '<div class="custom-panel' + (customOpenId === it.id ? "" : " hidden") + '">' +
          '<input type="text" inputmode="numeric" placeholder="금액 입력" value="" data-custom-input>' +
          '<button class="cbtn primary" data-act="custom-add">더하기</button>' +
          '<button class="cbtn" data-act="custom-set">덮어쓰기</button>' +
        "</div>" +
        '<button class="wd-link" data-act="withdraw">출금 완료 처리</button>' +
      "</article>";
  }

  var customOpenId = null;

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
  function addAmount(id, amount) {
    var it = find(id);
    if (!it) return;
    it.current += amount;
    save();
    render();
    toast(it.name.replace(/^\[예시\]\s*/, "") + " +" + fmtNum(amount) + "원");
  }
  function setAmount(id, amount) {
    var it = find(id);
    if (!it) return;
    it.current = amount;
    save();
    render();
    toast("현재 금액을 " + fmt(amount) + "으로 바꿨어요");
  }
  function withdraw(id, mode) {
    var it = find(id);
    if (!it) return;
    var amount = mode === "partial" ? Math.min(it.current, it.target) : it.current;
    it.withdrawnTotal += amount;
    it.current = mode === "partial" ? Math.max(0, it.current - it.target) : 0;
    save();
    render();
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
  }
  function openConfirm(title, desc, okLabel, fn) {
    document.getElementById("cfTitle").textContent = title;
    document.getElementById("cfDesc").textContent = desc;
    var ok = document.getElementById("cfOk");
    ok.textContent = okLabel;
    confirmAction = fn;
    openSheet("confirmSheet");
  }

  function renderSwatches() {
    document.getElementById("swatches").innerHTML = PALETTE.map(function (c) {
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
            save();
            render();
            updateExamples();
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
      save();
      render();
      updateExamples();
      toast("예시 데이터를 지웠어요");
    });
  }

  /* ---------- 이벤트 ---------- */
  document.getElementById("list").addEventListener("click", function (e) {
    var btn = e.target.closest("[data-act]");
    if (!btn) return;
    var card = e.target.closest(".item");
    if (!card) return;
    var id = card.getAttribute("data-id");
    var act = btn.getAttribute("data-act");

    if (act === "add") {
      addAmount(id, Number(btn.getAttribute("data-amount")) || 0);
    } else if (act === "custom") {
      customOpenId = customOpenId === id ? null : id;
      render();
      if (customOpenId) {
        var input = document.querySelector('.item[data-id="' + id + '"] [data-custom-input]');
        if (input) setTimeout(function () { input.focus(); }, 60);
      }
    } else if (act === "custom-add" || act === "custom-set") {
      var el = card.querySelector("[data-custom-input]");
      var v = num(el ? el.value : 0);
      if (!v) { toast("금액을 입력해 주세요"); return; }
      var it = find(id);
      if (!it) return;
      if (act === "custom-add") {
        it.current += v; save(); render();
        toast("+" + fmtNum(v) + "원 더했어요");
      } else {
        it.current = v; save(); render();
        toast("현재 금액을 " + fmt(v) + "으로 바꿨어요");
      }
    } else if (act === "edit") {
      openEdit(id);
    } else if (act === "withdraw") {
      openWithdraw(id);
    }
  });

  document.getElementById("list").addEventListener("keydown", function (e) {
    if (e.key !== "Enter") return;
    var el = e.target;
    if (el && el.hasAttribute("data-custom-input")) {
      e.preventDefault();
      var card = el.closest(".item");
      var v = num(el.value);
      if (!v) { toast("금액을 입력해 주세요"); return; }
      addAmount(card.getAttribute("data-id"), v);
    }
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

  document.getElementById("btnAdd").addEventListener("click", function () { openEdit(null); });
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
    render();
    closeSheet("editSheet");
  });

  document.getElementById("btnDelete").addEventListener("click", function () {
    var id = document.getElementById("fId").value;
    var it = find(id);
    if (!it) return;
    openConfirm("삭제할까요?", '"' + it.name + '" 항목을 목록에서 지울게요. 되돌릴 수 없어요.', "삭제", function () {
      db.items = db.items.filter(function (x) { return x.id !== id; });
      save();
      render();
      closeSheet("editSheet");
      toast("삭제했어요");
    });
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
    if (closer) {
      closeSheet(closer.getAttribute("data-close"));
      if (closer.getAttribute("data-close") === "editSheet") customOpenId = null;
    }
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      var open = document.querySelector(".sheet-wrap.open");
      if (open) closeSheet(open.id);
    }
  });

  window.addEventListener("storage", function (e) {
    if (e.key === KEY) { db = load(); render(); }
  });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").catch(function () {});
    });
  }

  render();
  updateExamples();
})();
