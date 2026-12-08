(function installTenPull() {
    if (!document.getElementById('homeView') || document.getElementById('basicTenPull')) return;
    // This extension runs inside the original game's closure.
    if (typeof save === 'undefined' || typeof packCards !== 'function' ||
        typeof parkPending !== 'function' || typeof syncCurrentPack !== 'function' ||
        typeof autoTear !== 'function' || typeof shownCount !== 'function' ||
        !validPackKey('base:10') || packCards('base:10') !== 10) {
      console.warn('[100bcards 十连开] 网站接口不兼容，未修改存档。');
      return;
    }

    const style = document.createElement('style');
    style.textContent = `
      #basicTenPullControls { flex:none; text-align:center; margin:8px 0 4px; padding:0 12px; }
      #basicTenPull { border:1px solid #8c78c9; border-radius:999px; padding:9px 18px;
        background:linear-gradient(135deg,#34254f,#19162b); color:#eee7ff;
        font:inherit; font-size:13px; cursor:pointer; touch-action:manipulation; }
      #basicTenPull:disabled { opacity:.45; cursor:default; }
      #basicTenPull:focus-visible { outline:2px solid #c6b2ff; outline-offset:3px; }
      #basicTenPullStatus { margin:5px 0 0; max-width:320px; font-size:11px; color:#c7bedb; }
      #basicTenPullStatus:empty { display:none; }
      .card-stage.ten-pull-reveal .card.reveal-0 .card-body {
        animation:ten-pull-flip .6s cubic-bezier(.25,.8,.25,1) backwards,sway 9s .6s ease-in-out infinite;
      }
      .card-stage.ten-pull-reveal .card.reveal-4 .card-body {
        animation:ten-pull-ur-arrive 1.1s cubic-bezier(.16,.8,.2,1) backwards,sway 9s 1.1s ease-in-out infinite;
      }
      @keyframes ten-pull-flip {
        from { transform:translateY(26px) rotateY(-180deg) scale(.96); }
        to { transform:rotateY(0deg); }
      }
      @keyframes ten-pull-ur-arrive {
        0% { opacity:0; transform:translateY(40px) scale(.55) rotateX(18deg) rotateY(-180deg); }
        60% { opacity:1; }
        100% { transform:none; }
      }
      #tenPullAutoHint { margin:0 0 8px; text-align:center; font-size:12px; color:#7a7080; }
      #resultView.ten-pull-summary-mode { width:min(100%,420px); }
      #resultView.ten-pull-summary-mode > :not(#tenPullSummary) { display:none; }
      #tenPullSummary { padding:8px 10px 20px; }
      #tenPullSummary h2,#tenPullSummary p { text-align:center; }
      #tenPullSummary p { margin:8px 0 16px; font-size:12px; color:#7a7080; }
      #tenPullSummary .binder-card { animation:none; }
      #tenPullSummary .binder-meta { padding-right:9px; }
      #tenPullSummary .summary-grade { position:absolute; top:10px; right:10px; font-size:10px; }
      #tenPullSummaryDone { display:block; width:100%; margin-top:22px; }
    `;
    document.head.append(style);
    const controls = document.createElement('div');
    controls.id = 'basicTenPullControls';
    const button = document.createElement('button');
    button.type = 'button';
    button.id = 'basicTenPull';
    button.title = '消耗当前选中的同一种卡包 10 个，自动展示全部卡片';
    const status = document.createElement('p');
    status.id = 'basicTenPullStatus';
    status.setAttribute('role', 'status');
    controls.append(button, status);
    document.getElementById('trayWrap').before(controls);

    const autoHint = document.createElement('p');
    autoHint.id = 'tenPullAutoHint';
    autoHint.textContent = '正在自动展示全部卡片…';
    autoHint.hidden = true;
    cardStage.before(autoHint);
    const summary = document.createElement('section');
    summary.id = 'tenPullSummary';
    summary.hidden = true;
    views.result.append(summary);
    let autoSession = null;
    let autoTimer = 0;
    let viewingSummaryCard = false;
    function clearAutoTimer() {
      clearTimeout(autoTimer);
      autoTimer = 0;
    }
    function stopAutomaticReveal() {
      clearAutoTimer();
      autoSession = null;
      viewingSummaryCard = false;
      autoHint.hidden = true;
      summary.hidden = true;
      summary.replaceChildren();
      views.result.classList.remove('ten-pull-summary-mode');
    }
    function showSummary() {
      if (!autoSession) return;
      clearAutoTimer();
      endCeremony();
      viewingSummaryCard = false;
      autoHint.hidden = true;
      views.result.classList.add('ten-pull-summary-mode');
      summary.innerHTML = `<h2 id="tenPullSummaryTitle" tabindex="-1">十连结果</h2>
        <p>${autoSession.packCount} 包 · 共 ${autoSession.people.length} 张 · 点击卡片查看详情</p><div class="binder-list">${autoSession.people.map((person, index) => {
          const grade = RARITIES[person.tier].key;
          return `<article class="binder-card rarity-frame ${grade}" style="--i:${index}">
            <button type="button" class="binder-open" data-summary-index="${index}" aria-label="查看${safe(nameOf(person))}">
              <span class="thumb"><canvas aria-hidden="true"></canvas></span>
              <span class="binder-meta"><strong>${safe(nameOf(person))}</strong><small>${safe(person.place)} · ${person.score} 分</small></span>
              <span class="rarity summary-grade ${grade}">${grade}</span>
            </button></article>`;
        }).join('')}</div><button type="button" class="primary" id="tenPullSummaryDone">返回开包</button>`;
      summary.hidden = false;
      summary.querySelectorAll('canvas').forEach((canvas, index) => portrait(canvas, autoSession.people[index]));
      if (LANG !== 'zh') trNode(summary);
      window.scrollTo(0, 0);
      summary.querySelector('h2').focus({preventScroll:true});
    }
    function scheduleAutomaticReveal(delay = 600) {
      clearAutoTimer();
      const active = autoSession && !viewingSummaryCard && summary.hidden &&
        screen === 'result' && resultSource === 'home';
      autoHint.hidden = !active;
      if (!active || document.hidden || dialog.open) return;
      autoTimer = setTimeout(() => {
        autoTimer = 0;
        if (!autoSession || viewingSummaryCard || !summary.hidden || screen !== 'result' ||
            resultSource !== 'home' || document.hidden || dialog.open) return;
        if (!canAdvanceResult()) { scheduleAutomaticReveal(200); return; }
        if (revealQueue.length) {
          advanceResult().catch(error => console.warn('[100bcards 十连开] 自动展示中断', error));
        } else showSummary();
      }, delay);
    }

    const originalShow = show;
    show = function (target) {
      if (target !== 'result') stopAutomaticReveal();
      return originalShow(target);
    };
    const originalFinishPack = finishPack;
    finishPack = function () {
      const key = save.pending?.pack ?? save.currentPack;
      const count = save.pending?.batch === 10 ? 10 : 1;
      const first = pending;
      const draws = save.draws;
      const result = originalFinishPack();
      if ((count === 10 || key === 'base:10') && save.draws === draws + count) {
        stopAutomaticReveal();
        autoSession = {people:[first, ...revealQueue], packCount:count};
      }
      return result;
    };

    const originalRenderPerson = renderPerson;
    renderPerson = function (person, source, animate = false) {
      clearAutoTimer();
      summary.hidden = true;
      views.result.classList.remove('ten-pull-summary-mode');
      originalRenderPerson(person, source, animate);
      if (viewingSummaryCard && source === 'binder') byId('resultBackLabel').textContent = '返回总览';
      if (autoSession && source === 'home' && !revealQueue.length) byId('againLabel').textContent = '查看全部';
      if (source === 'home' && revealTotal > 1 && animate && !motion.matches) {
        cardStage.classList.add('ten-pull-reveal');
        // N cards originally have neither a flip nor a back. Add the missing back
        // to the newly created body so consecutive N cards each start a fresh flip.
        const body = card.querySelector('.card-body');
        if (!body.querySelector('.card-back')) {
          const back = document.createElement('div');
          back.className = 'card-back';
          back.setAttribute('aria-hidden', 'true');
          body.insertBefore(back, body.querySelector('.card-inner'));
          prepareCardBackArt();
        }
      }
      scheduleAutomaticReveal(motion.matches ? 800 : REVEAL_DONE[person.tier] + 600);
    };
    summary.addEventListener('click', event => {
      if (event.target.closest('#tenPullSummaryDone')) { prepareNext(); return; }
      const entry = event.target.closest('[data-summary-index]');
      if (!entry || !autoSession) return;
      viewingSummaryCard = true;
      renderPerson(autoSession.people[Number(entry.dataset.summaryIndex)], 'binder');
    });
    byId('resultBack').addEventListener('click', event => {
      if (!viewingSummaryCard || !autoSession) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      showSummary();
    }, true);
    byId('againButton').addEventListener('click', event => {
      if (!autoSession || !summary.hidden || resultSource !== 'home' || revealQueue.length || !canAdvanceResult()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      showSummary();
    }, true);
    new MutationObserver(() => {
      if (dialog.open) clearAutoTimer();
      else scheduleAutomaticReveal();
    }).observe(dialog, {attributes:true, attributeFilter:['open']});
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) clearAutoTimer();
      else scheduleAutomaticReveal();
    });

    let busy = false;
    let displayedState = null;
    function canOpen() {
      return !busy && screen === 'home' && !opening && !swapping && !grip &&
        progress === 0 && !dialog.open && !chestBusy && shownCount(save.currentPack) >= 10;
    }
    function refresh() {
      const key = save.currentPack, count = shownCount(key), cards = packCards(key);
      const state = `${key}/${count}`;
      // The original language observer may translate this node. Only rewrite it
      // when the inventory changes, so the two observers cannot trigger a loop.
      if (state !== displayedState) {
        displayedState = state;
        button.textContent = `${packKind(key).name}${cards > 1 ? `（${cards}张）` : ''}十连开 · 剩余 ${count} 包`;
        button.title = `消耗 10 个${packKind(key).name}（每包 ${cards} 张），共展示 ${cards * 10} 张卡`;
      }
      const disabled = !canOpen();
      if (button.disabled !== disabled) button.disabled = disabled;
    }

    button.addEventListener('click', () => {
      if (!canOpen()) return;
      busy = true;
      refresh();
      status.textContent = '';
      const snapshot = JSON.stringify(save);
      try {
        // Abort before changing inventory if the backup cannot be written.
        localStorage.setItem(STORE + ':ten-pull-backup', snapshot);
        prepareTenPull();
        storeSave();
        if (storageIssue) throw new Error('存档写入失败');
        syncCurrentPack();
      } catch (error) {
        // Restore the pre-drawn pack and inventory when preparation cannot be saved.
        save = JSON.parse(snapshot);
        pending = savedPending();
        storeSave();
        try { syncCurrentPack(); } catch { /* Original inventory is already restored. */ }
        busy = false;
        status.textContent = '未能开始十连开，卡包数量已恢复。请检查浏览器存储空间。';
        console.warn('[宝可梦 十连开] 准备失败', error);
        refresh();
        return;
      }

      try {
        // Original code handles the draw, pity, exp, collection, reveal and persistence.
        autoTear({ detail: 0 });
      } catch (error) {
        recoverPackInput();
        status.textContent = '十连结果已保存，可点击中间的卡包继续开包。';
        console.warn('[100bcards 十连开] 开包中断', error);
      } finally {
        busy = false;
        refresh();
      }
    });

    function prepareTenPull() {
      createPending();
      if (save.pending.batch === 10) return;
      const original = save, firstPack = save.pending, key = firstPack.pack;
      const size = packCards(key), rest = [];
      // Simulate ten ordinary openings on a copy, including pity and level changes.
      // The first pack retains every card already drawn before the batch started.
      try {
        save = JSON.parse(JSON.stringify(original));
        const progress = packPityProgress();
        for (let pack = 0; pack < 10; pack++) {
          const people = [];
          for (let card = 0; card < size; card++) {
            let entry;
            if (pack === 0 && card === 0) {
              entry = {key:firstPack.cards[0], wishId:firstPack.wishId, queue:firstPack.queue};
            } else if (pack === 0 && firstPack.rest?.[card - 1]) {
              entry = firstPack.rest[card - 1];
            } else {
              const next = drawFromPack(key, save.drama, progress.lv);
              const person = availableWish(next.person, new Set(save.wishHistory));
              entry = {key:personKey(person), wishId:person.wishId, queue:next.queue};
            }
            const person = applyWish(loadPerson(entry.key), entry.wishId);
            collectCard(person, entry.queue);
            advancePackPity(progress, person.tier);
            people.push(person);
            if (pack || card) rest.push({...entry, tier:person.tier});
          }
          save.draws++;
          pityAfterPack(people);
          save.level.lv = progress.lv;
          save.level.charge = progress.charge;
          applyLevel();
        }
      } finally {
        save = original;
        applyLevel();
      }
      save.pending = {...firstPack, batch:10, rest};
      pending = savedPending();
    }

    // Observe existing UI updates instead of polling or replacing game functions.
    const observer = new MutationObserver(refresh);
    observer.observe(document.getElementById('homeView'), {
      subtree: true, childList: true, attributes: true,
      attributeFilter: ['class', 'hidden', 'aria-busy'],
    });
    observer.observe(dialog, { attributes: true, attributeFilter: ['open'] });
    document.addEventListener('visibilitychange', refresh);
    refresh();
  })();
