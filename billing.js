/* ───────── 결제 관리 · 크레딧 충전 (12/8 재작업) ─────────
   팀 플랜 전용. 화면 톤은 실서비스 src/pages/WorkspaceBilling.tsx (밝은 페이지 · 폭 880 · 흰 카드 · #18181b 버튼)를 따르고,
   내용은 유료서비스·환불 정책 제3~12조를 따른다. 엔터프라이즈·개인은 app.js 의 vCreditsOld / vChargeOld 를 그대로 쓴다.
   app.js 보다 먼저 불러온다 (ROUTES 가 vCredits · vCharge 를 참조). */
const BL = () => (UI.bl = UI.bl || { days: 0, fail: false, cancelOpen: false, refund: null, flash: null });
const blNow = () => addDays(new Date(), BL().days);
const blDay = (a, b) => Math.round((new Date(a) - new Date(b)) / 864e5);
const CH = { min: 1000, max: 1000000, step: 1000 }; // 정책 제6조: 1,000C 단위 · 한 번에 최대 1,000,000C
const blCard = () => `${S.sub.ctype === 'c' ? '법인' : '개인'}카드 •••• ${esc(S.sub.last4)}`;
const estLine = (credits) => costed().map((x) => `${esc(x.n)} (${esc(x.unit)}) 약 <b>${fmt(Math.floor(credits / x.c))}개</b>`).join(' · ') || '단가 확인 중';
const blKind = (g) => (g.src === 'topup' ? '충전' : g.src === 'bonus' ? '무상' : g.src === 'seat' ? '구독 (시트 추가)' : g.src === 'trial' ? '체험' : '구독');

/* 결제 건 하나의 환불 계산 — 정책 제9조(7일 이내 청약철회) · 제10조(7일 이후) */
function blRefund(o) {
  const t = +new Date(o.at);
  const type = o.kind === '충전' ? 'topup' : o.kind === '구독' || o.kind === '시트 추가' ? 'sub' : null;
  if (!type || !S.sub) return null;
  const want = type === 'topup' ? 'topup' : o.kind === '구독' ? 'sub' : 'seat';
  const g = o.gid ? S.grants.find((x) => x.id === o.gid) : S.grants.find((x) => x.src === want && Math.abs(+new Date(x.at) - t) < 5000);
  if (!g) return null;
  const days = Math.max(0, blDay(blNow(), t));
  const in7 = days <= 7;
  const used = g.amount - g.left;
  const r = { type, g, days, in7, used, rows: [], ok: true, why: '' };
  if (type === 'topup') {
    const base = in7 ? g.left : Math.floor(g.left * 0.9);
    r.rows.push([`미사용 충전 크레딧 ${fmt(g.left)}C × 1원`, won(g.left)]);
    if (!in7) r.rows.push(['공제 10% (결제 후 7일이 지남 · 제10조)', '−' + won(g.left - base)]);
    r.supply = base;
  } else {
    if (!in7) { r.ok = false; r.why = '결제 후 7일이 지나 환불되지 않아요 (제10조)'; return r; }
    const span = Math.max(1, blDay(S.sub.next, t));
    const left = Math.max(0, Math.min(span, blDay(S.sub.next, blNow())));
    const fee = Math.max(0, Math.round(o.amount / 1.1) - g.amount); // 가정: 결제 공급가 − 구독 크레딧(1C = 1원) = 시트 이용료
    const feeLeft = Math.round((fee * left) / span / 10) * 10;
    r.left = left; r.span = span;
    r.rows.push([`미사용 구독 크레딧 ${fmt(g.left)}C × 1원`, won(g.left)]);
    r.rows.push([`남은 기간 시트 이용료 ${won(fee)} × ${left}/${span}일 <i>가정</i>`, won(feeLeft)]);
    r.supply = g.left + feeLeft;
  }
  r.vat = Math.round(r.supply / 10);
  r.amount = Math.max(0, Math.min(o.amount, r.supply + r.vat));
  r.rows.push(['부가세 10%', won(r.vat)]);
  return r;
}

function blReview() {
  const b = BL();
  const day = (v, n) => `<button class="${b.days === v ? 'on' : ''}" data-act="bl-days" data-v="${v}">${n}</button>`;
  return `<div class="bl-ctl">
    <b>검토 스위치</b>
    <span>오늘이 결제 후</span><span class="bl-sg">${day(0, '당일')}${day(3, '3일째')}${day(10, '10일째')}</span>
    <span>구독 결제</span><span class="bl-sg"><button class="${b.fail ? '' : 'on'}" data-act="bl-fail" data-v="0">정상</button><button class="${b.fail ? 'on' : ''}" data-act="bl-fail" data-v="1">실패 (유예 7일)</button></span>
    <button class="bl-sim" data-act="bl-use">크레딧 23,000C 사용 (시뮬레이션)</button>
  </div>`;
}

function vCredits() {
  if (!isTeam()) return vCreditsOld();
  if (!S.user) { setTimeout(() => go('login')); return ''; }
  if (!S.sub || S.sub.trial) return `<div class="bl"><div class="bl-top"><button class="bl-ghost" data-go="workspace">← 작업공간</button></div>
    <h1>결제 관리</h1><p class="bl-desc">아직 구독이 없어요. 팀 플랜을 구독하면 여기서 구독·크레딧·결제 내역을 관리해요.</p>
    <div><button class="bl-primary" data-go="pricing">플랜 보기</button></div></div>`;

  const b = BL(), sub = S.sub, n = curSeats(), sp = seatPrice(n), np = seatPrice(nextSeats());
  const live = S.grants.filter((g) => g.left > 0 && !g.hold && new Date(g.exp) > new Date());
  const sum = (f) => live.filter(f).reduce((a, g) => a + g.left, 0);
  const subC = sum((g) => g.src === 'sub' || g.src === 'seat'), topC = sum((g) => g.src === 'topup'), freeC = sum((g) => g.src === 'bonus');
  const tops = live.filter((g) => g.src === 'topup').sort((x, y) => new Date(x.exp) - new Date(y.exp));
  const lastDay = addDays(sub.next, -1);
  const grace = addDays(new Date(), 7);
  const withdrawn = S.orders.some((o) => o.kind === '구독' && o.refund);

  const status = withdrawn ? '<span class="bl-chip red">환불 접수 · 구독 종료 예정</span>'
    : b.fail ? '<span class="bl-chip red">결제 실패 · 유예 중</span>'
    : `<span class="bl-chip green">이용 중</span>${sub.cancel ? '<span class="bl-chip amber">기간 종료 시 해지 예약</span>' : ''}`;

  const cancelPanel = b.cancelOpen ? `<div class="bl-confirm">
      <b>구독을 해지할까요?</b>
      <ul>
        <li><b>${ymd(sub.next)}</b>부터 요금이 청구되지 않아요. 그 전날(${ymd(lastDay)})까지는 지금처럼 ${n}시트를 쓸 수 있어요.</li>
        <li>남은 구독 크레딧 ${fmt(subC)}C는 ${ymd(lastDay)}까지 쓸 수 있고, 그 뒤에는 사라져요. 해지는 환불이 아니에요.</li>
        <li>충전 크레딧 ${fmt(topC)}C는 해지한 뒤에도 각자의 유효기간까지 남아 있어요.</li>
        <li>결제한 지 7일이 안 됐다면 해지 대신 <b>환불</b>을 신청할 수 있어요. 아래 결제 내역에서 신청해요.</li>
      </ul>
      <div class="bl-row"><button class="bl-danger" data-act="bl-cancel-do">해지 예약</button><button class="bl-ghost" data-act="bl-cancel-open">계속 이용</button></div>
    </div>` : '';

  const orderRows = S.orders.map((o, i) => {
    const r = blRefund(o);
    const bank = /뱅크페이|계좌/.test(o.method || '');
    let act = '';
    if (o.refund) act = `<span class="bl-chip amber">${o.refund.kind} 접수 · ${won(o.refund.amount)}</span><button class="bl-sim" data-act="bl-refund-undo" data-i="${i}">되돌리기 (시뮬레이션)</button>`;
    else if (r && r.ok) act = `<button class="bl-ghost sm" data-act="bl-refund-open" data-i="${i}">환불 신청</button><span class="bl-dim">${r.in7 ? (r.type === 'sub' ? '결제 후 7일 이내 · 쓴 만큼 빼고 환불' : '결제 후 7일 이내 · 안 쓴 크레딧 전액') : '결제 후 7일 지남 · 안 쓴 크레딧의 90%'}</span>`;
    else if (r) act = '<span class="bl-dim">환불 기간이 지났어요</span>';
    const open = b.refund === i && r && r.ok && !o.refund;
    return `<div class="bl-order ${open ? 'open' : ''}">
      <div class="bl-order-h">
        <div><b>${esc(o.kind)} · ${esc(o.name)}</b><span>${ymd(o.at)} · ${esc(o.method || '')}${r ? ` · 결제 후 ${r.days}일` : ''}</span></div>
        <div class="bl-order-r"><b>${won(o.amount)}</b><a href="#" data-act="bl-receipt">${bank ? '현금영수증' : '매출전표'}</a></div>
      </div>
      ${act ? `<div class="bl-order-a">${act}</div>` : ''}
      ${open ? `<div class="bl-refund">
        <b>환불 신청 — 환불 예정 금액 ${won(r.amount)}</b>
        <span class="bl-dim">${r.in7 ? '결제 후 7일 이내라 청약철회로 처리돼요 (정책 제9조).' : '결제 후 7일이 지나 10%를 빼고 환불해요 (정책 제10조).'}</span>
        <div class="bl-tiles c4">
          <div class="bl-tile"><label>결제 금액</label><b>${won(o.amount)}</b></div>
          <div class="bl-tile"><label>지급 크레딧</label><b>${fmt(r.g.amount)}C</b></div>
          <div class="bl-tile"><label>사용한 크레딧</label><b>${fmt(r.used)}C</b></div>
          <div class="bl-tile"><label>${r.type === 'sub' ? '남은 이용 일수' : '미사용 크레딧'}</label><b>${r.type === 'sub' ? `${r.left}일 / ${r.span}일` : `${fmt(r.g.left)}C`}</b></div>
        </div>
        <div class="bl-calc">${r.rows.map(([k, v]) => `<div><span>${k}</span><span>${v}</span></div>`).join('')}<div class="tot"><span>환불 예정 금액</span><span>${won(r.amount)}</span></div></div>
        <ul>
          ${r.type === 'sub' && o.kind === '구독' ? '<li class="warn">구독 결제를 환불받으면 이 결제 건 전체가 취소되고 <b>팀 구독이 끝나요.</b> 구성원 모두 생성을 할 수 없게 돼요.</li>' : ''}
          <li>신청하면 이 결제로 받은 크레딧 ${fmt(r.g.left)}C는 바로 쓸 수 없게 돼요.</li>
          <li>접수 후 3영업일 안에 결제를 취소해요. 결제한 수단(${esc(o.method || '')})으로 돌려드리고, 카드사에 따라 3~7영업일이 걸려요.</li>
        </ul>
        <label class="bl-check"><input type="checkbox" id="bl-rf-agree"> <span>환불 예정 금액과 계산 내역을 확인했어요</span></label>
        <div class="bl-err" id="bl-rf-err"></div>
        <div class="bl-row"><button class="bl-primary" data-act="bl-refund-do" data-i="${i}">${won(r.amount)} 환불 신청</button><button class="bl-ghost" data-act="bl-refund-open" data-i="-1">닫기</button></div>
      </div>` : ''}
    </div>`;
  }).join('') || '<div class="bl-dim">결제 내역이 없어요</div>';

  const grantRows = S.grants.filter((g) => g.left > 0).slice().sort((x, y) => new Date(x.exp) - new Date(y.exp)).map((g) => `<tr>
      <td>${blKind(g)}${g.hold ? ' <span class="bl-chip amber">환불 접수 · 사용 정지</span>' : ''}</td><td>${ymd(g.at)}</td><td class="r">${fmt(g.left)} / ${fmt(g.amount)}C</td>
      <td class="r">${g.src === 'topup' || g.src === 'bonus' ? ymd(g.exp) : ymd(addDays(g.exp, -1))}까지</td></tr>`).join('');

  return `<div class="bl">
    <div class="bl-top"><button class="bl-ghost" data-go="workspace">← 작업공간</button><span class="bl-bal">잔여 크레딧 <b>${fmt(balance())}</b></span></div>
    <div><h1>${esc(S.team?.name || '팀')} 결제 관리</h1>
      <p class="bl-desc">팀의 구독, 크레딧, 결제 내역을 관리해요. 어드민만 볼 수 있어요.</p></div>
    ${blReview()}
    ${b.flash ? `<div class="bl-band ok">${b.flash}</div>` : ''}
    ${b.fail && !withdrawn ? `<div class="bl-band err"><b>구독 결제에 실패했어요.</b> ${ymd(grace)}까지(7일) 결제 수단을 바꾸거나 다시 결제해 주세요. 그동안 새로 생성할 수 없고, 만든 작업물은 볼 수 있어요. 기한이 지나면 구독이 끝나요.</div>` : ''}

    <section class="bl-card">
      <div class="bl-card-h"><h2>현재 구독</h2><span class="bl-row">${status}</span></div>
      <div class="bl-tiles c3">
        <div class="bl-tile"><label>플랜</label><b>Team · ${n}시트</b><span>월 ${won(sp.price)} (VAT 포함) · 공급가 ${won(sp.supply)}</span><span>매월 ${fmt(sp.credits)}C · 저장 공간 ${n * SEAT.storageGb}GB</span></div>
        <div class="bl-tile"><label>${sub.cancel || withdrawn ? '이용 종료' : '다음 결제'}</label><b>${sub.cancel || withdrawn ? ymd(lastDay) : ymd(sub.next)}</b>
          <span>이번 기간 ${ymd(sub.periodStart || sub.start)} ~ ${ymd(lastDay)}</span>
          <span>${sub.cancel || withdrawn ? '다음 결제는 없어요' : `${won(np.price)} 자동 결제${sub.pendingSeats ? ` · ${sub.pendingSeats}시트로 줄어요` : ''}`}</span></div>
        <div class="bl-tile"><label>결제 수단</label><b>${blCard()}</b><span>매월 같은 날 자동 결제</span><span><button class="bl-ghost sm" data-act="bl-card">카드 교체</button></span></div>
      </div>
      <div class="bl-card-f">
        <div class="bl-row"><button class="bl-ghost" data-go="seats">시트 · 구성원 관리</button>${b.fail && !withdrawn ? `<button class="bl-primary" data-act="bl-retry">지금 재결제 (${won(sp.price)})</button>` : ''}</div>
        ${withdrawn ? '' : sub.cancel ? '<button class="bl-ghost" data-act="bl-cancel-undo">해지 예약 취소</button>' : `<button class="bl-danger" data-act="bl-cancel-open">구독 해지</button>`}
      </div>
      ${cancelPanel}
    </section>

    <section class="bl-card">
      <div class="bl-card-h"><h2>크레딧</h2><button class="bl-primary" data-go="charge">크레딧 충전</button></div>
      <div class="bl-tiles c4">
        <div class="bl-tile strong"><label>사용 가능</label><b>${fmt(balance())}C</b><span>팀이 함께 써요</span></div>
        <div class="bl-tile"><label>① 구독 크레딧</label><b>${fmt(subC)}C</b><span>${ymd(lastDay)}까지 · 다음 달로 넘어가지 않아요</span></div>
        <div class="bl-tile"><label>② 무상 크레딧</label><b>${fmt(freeC)}C</b><span>프로모션으로 받은 크레딧</span></div>
        <div class="bl-tile"><label>③ 충전 크레딧</label><b>${fmt(topC)}C</b><span>${tops.length ? `가장 빠른 만료 ${ymd(tops[0].exp)}` : '충전일부터 6개월'}</span></div>
      </div>
      <p class="bl-est">지금 잔액 ${fmt(balance())}C로 만들 수 있는 양 · ${estLine(balance())} <span>참고용 추정치예요. 모델·해상도·길이에 따라 달라져요.</span></p>
      <p class="bl-note">쓰는 순서는 ① 구독 → ② 무상 → ③ 충전이에요. 같은 종류 안에서는 만료가 빠른 것부터 써요. 충전 크레딧은 사라지기 30일 전과 7일 전에 알려 드려요.</p>
      ${grantRows ? `<table class="bl-tbl"><thead><tr><th>종류</th><th>받은 날</th><th class="r">남음 / 지급</th><th class="r">유효기간</th></tr></thead><tbody>${grantRows}</tbody></table>` : ''}
    </section>

    <section class="bl-card">
      <div class="bl-card-h"><h2>결제 내역</h2><span class="bl-dim">환불은 결제 건마다 신청해요 · 문의 admin@tabto.ai</span></div>
      <div class="bl-orders">${orderRows}</div>
    </section>

    <section class="bl-card">
      <div class="bl-card-h"><h2>사업자 지출증빙 <span class="bl-chip">선택</span></h2><span class="bl-dim">개인으로 쓰면 비워 두세요</span></div>
      <p class="bl-note" style="margin-top:0">회사 비용으로 처리하려면 사업자 정보를 등록하세요. 등록한 뒤의 결제부터 적용돼요. 카드는 매출전표가 증빙이고, 뱅크페이는 사업자등록번호로 지출증빙용 현금영수증을 발행해요.</p>
      ${S.biz ? `<div class="bl-tiles c3">
          <div class="bl-tile"><label>상호</label><b>${esc(S.biz.name)}</b></div><div class="bl-tile"><label>사업자등록번호</label><b>${esc(S.biz.no)}</b></div><div class="bl-tile"><label>증빙 받을 이메일</label><b>${esc(S.biz.email)}</b></div>
        </div><div class="bl-row" style="margin-top:12px"><button class="bl-ghost" data-act="biz-clear">등록 해제</button></div>`
      : `<div class="bl-form">
          <label><span>상호(법인명)</span><input id="bz-name" placeholder="예: (주)스튜디오모션"></label>
          <label><span>사업자등록번호</span><input id="bz-no" placeholder="000-00-00000" maxlength="12"></label>
          <label><span>증빙 받을 이메일</span><input id="bz-email" type="email" placeholder="tax@example.com"></label>
        </div><div class="bl-err">${UI.errs.biz || ''}</div>
        <div class="bl-row"><button class="bl-primary" data-act="biz-save">등록</button><button class="bl-sim" data-act="biz-demo">예시로 채우기 (시뮬레이션)</button></div>`}
    </section>

    ${memo(`<b>12/8 재작업</b> 화면 구성은 실서비스 구독 관리 페이지(WorkspaceBilling)를 따랐고, 내용은 유료서비스·환불 정책 제3~12조에 맞췄어요. 실서비스에 없던 것: 크레딧 종류별 잔액과 유효기간, 해지 확인 안내, 결제 건별 환불 신청.<br>
      <b>12/8 UX 수정</b> 버튼 이름을 "청약철회"에서 <b>"환불 신청"</b>으로 바꾸고, 7일 이내인지에 따른 차이는 옆에 한 줄로 적었어요. 약관 용어(청약철회)는 신청 화면 안에 남겼어요. 화면 톤은 요금·시트 관리와 같은 어두운 톤으로 맞췄어요.<br>
      <b>환불-04 · 미결</b> 구독·시트 추가 청약철회(제9조)는 "남은 기간 시트 이용료"를 돌려주는데, 시트 요금 50,000원 중 얼마가 시트 이용료인지 정책에 없어요. 화면은 <b>결제 공급가 − 구독 크레딧(1C = 1원)</b>으로 가정했어요 (1시트 = 크레딧 40,000원 + 이용료 10,000원). 요금-03과 같이 정해야 해요.<br>
      <b>환불-05 · 미결</b> 구독을 청약철회하면 팀 구독이 <b>언제</b> 끝나는지(접수 즉시인지, 결제 취소 시점인지), 그사이 충전 크레딧은 어떻게 되는지 정책에 없어요. 화면은 접수 즉시 해당 크레딧만 사용 정지로 그렸어요 (제12조).<br>
      <b>크레딧-03 · 미결</b> 정책 제7조 ②는 어드민이 충전 크레딧을 구성원별로 <b>배분·회수</b>할 수 있다고 적었지만 화면이 없어요. 실서비스 조직 설정의 Limits 탭으로 대신할지, 조항을 뺄지 정해야 해요.<br>
      <b>결제 실패</b>(제3조): 7일 유예 동안 생성 중지·조회 가능. 카드 교체는 가입 때와 같은 토스 카드 등록 창을 다시 여는 것으로 가정했어요.<br>
      <b>지금 코드</b>와 다른 점: 구독 크레딧 유효기간(코드는 6개월), 사용 순서(코드는 만료일 순서만), 결제 건별 환불 신청(코드에 없음).`)}
  </div>`;
}

/* ───────── 크레딧 충전 ───────── */
function vCharge() {
  if (!isTeam()) return vChargeOld();
  if (!S.user) { setTimeout(() => go('login')); return ''; }
  if (!S.sub || S.sub.trial) return `<div class="bl"><div class="bl-top"><button class="bl-ghost" data-go="workspace">← 작업공간</button></div>
    <h1>크레딧 충전</h1><p class="bl-desc">구독 중인 팀만 충전할 수 있어요. 팀 플랜을 먼저 구독해 주세요.</p><div><button class="bl-primary" data-go="pricing">플랜 보기</button></div></div>`;
  const c = S.charge;
  if (!['saved', 'card', 'bank'].includes(c.method) || !c.picked) { c.method = 'saved'; c.picked = true; } // 기본은 구독에 등록한 카드
  c.bank = 'bankpay';
  const k = chargeItem(), chk = payCheck(k.pay);
  const exp = addMonths(new Date(), 6);
  const presets = PACKS.t.map((x) => `<button class="bl-pack ${x.credits === k.credits ? 'on' : ''}" data-act="amt" data-v="${x.credits}"><b>${fmt(x.credits)} 크레딧</b><span>${won(x.pay)} (VAT 포함)</span></button>`).join('');
  const d = (v) => `<button class="bl-ghost sm" data-act="bl-amt-d" data-v="${v}" ${k.credits + v < CH.min || k.credits + v > CH.max ? 'disabled' : ''}>${v > 0 ? '+' : '−'}${fmt(Math.abs(v))}</button>`;
  const cardRows = CARDS.map((x) => {
    const u = S.used['card:' + x.n] || 0;
    const ok = (!x.per || k.pay <= x.per) && (!x.mon || u + k.pay <= x.mon);
    return `<tr><td>${x.n}</td><td>${x.per ? won(x.per) : '–'}</td><td>${x.mon ? won(x.mon) : '–'}${x.note ? ` · ${x.note}` : ''}</td><td class="r">${ok ? '<span class="bl-chip green">가능</span>' : '<span class="bl-chip red">불가</span>'}</td></tr>`;
  }).join('');
  const bank = BANKS.find((x) => x.k === 'bankpay');

  return `<div class="bl">
    <div class="bl-top"><button class="bl-ghost" data-go="credits">← 결제 관리</button><span class="bl-bal">잔여 크레딧 <b>${fmt(balance())}</b></span></div>
    <div><h1>크레딧 충전</h1>
      <p class="bl-desc">충전한 크레딧은 ${esc(S.team?.name || '팀')} 구성원이 함께 쓰고, 충전한 날부터 6개월 동안 쓸 수 있어요.</p></div>

    <section class="bl-card">
      <div class="bl-card-h"><h2>충전할 크레딧</h2><span class="bl-dim">1,000 크레딧 단위 · 한 번에 최대 1,000,000</span></div>
      <div class="bl-packs">${presets}</div>
      <div class="bl-amt">
        <label for="bl-amt">직접 입력</label>
        <div class="bl-row">${d(-10000)}${d(-1000)}<span class="bl-inp"><input id="bl-amt" inputmode="numeric" value="${fmt(k.credits)}" aria-label="충전할 크레딧"><i>크레딧</i></span>${d(1000)}${d(10000)}</div>
      </div>
      <div class="bl-tiles c3" style="margin-top:14px">
        <div class="bl-tile strong"><label>결제 금액 (VAT 포함)</label><b>${won(k.pay)}</b><span>공급가 ${won(k.supply)} + 부가세 ${won(k.pay - k.supply)} · 1크레딧 = 1원</span></div>
        <div class="bl-tile"><label>유효기간</label><b>${ymd(exp)}까지</b><span>충전한 날부터 6개월</span></div>
        <div class="bl-tile"><label>충전 후 잔여 크레딧</label><b>${fmt(balance() + k.credits)}C</b><span>지금 ${fmt(balance())}C</span></div>
      </div>
      <p class="bl-est">${fmt(k.credits)}C로 만들 수 있는 양 · ${estLine(k.credits)} <span>참고용 추정치예요. 모델·해상도·길이에 따라 달라져요.</span></p>
    </section>

    <section class="bl-card">
      <div class="bl-card-h"><h2>결제 수단</h2><span class="bl-dim">${c.method === 'saved' ? '등록 카드는 결제창 없이 바로 결제해요' : '토스페이먼츠 결제창에서 결제해요'}</span></div>
      <div class="bl-packs three">
        <button class="bl-pack ${c.method === 'saved' ? 'on' : ''}" data-act="method" data-v="saved"><b>등록 카드 •••• ${esc(S.sub.last4)}</b><span>구독에 쓰는 카드로 바로 결제</span></button>
        <button class="bl-pack ${c.method === 'card' ? 'on' : ''}" data-act="method" data-v="card"><b>다른 카드</b><span>신용 · 체크 · 법인카드</span></button>
        <button class="bl-pack ${c.method === 'bank' ? 'on' : ''}" data-act="method" data-v="bank"><b>뱅크페이 (계좌이체)</b><span>${bank.lim}</span></button>
      </div>
      ${c.method === 'card' ? `<div class="bl-amt"><label>카드사</label><div class="bl-row">${CARDS.map((x) => `<button class="bl-ghost sm ${c.issuer === x.n ? 'on' : ''}" data-act="issuer" data-v="${x.n}">${x.n}</button>`).join('')}</div></div>` : ''}
      <div class="bl-band ${chk.ok ? 'ok' : 'err'}" style="margin-top:12px">${c.method === 'saved' ? `${blCard()}로 ${won(k.pay)}이 바로 결제되고 크레딧이 즉시 들어와요.` : chk.ok ? `${chk.label}로 결제할 수 있어요. 인증: ${esc(chk.auth)}` : `${chk.label}로는 결제가 거절될 수 있어요. ${chk.reason}. 다른 카드나 뱅크페이를 고르거나 금액을 줄여 주세요.`}</div>
      ${c.method === 'card' ? `<details class="bl-det"><summary>카드사별 충전 한도 보기 (${won(k.pay)} 기준 ${cardsOkNow(k.pay)} / ${CARDS.length}곳 가능)</summary>
        <table class="bl-tbl"><thead><tr><th>카드사</th><th>1회 한도</th><th>월 누적 한도</th><th class="r">이 금액</th></tr></thead><tbody>${cardRows}</tbody></table>
        <p class="bl-note">크레딧 충전에는 카드사가 정한 한도가 있어요. 실제 승인은 카드사 기준에 따라 달라질 수 있어요.</p></details>` : ''}
    </section>

    <section class="bl-card">
      <div class="bl-card-h"><h2>결제 확인</h2></div>
      <ul class="bl-list">
        <li>${fmt(k.credits)} 크레딧을 ${won(k.pay)}에 충전해요. ${ymd(exp)}까지 쓸 수 있고, 그 뒤에 남은 크레딧은 사라져요.</li>
        <li>구독 크레딧이 남아 있으면 구독 크레딧을 먼저 써요.</li>
        <li>결제 후 7일 안에는 쓰지 않은 크레딧을 전액 환불받을 수 있어요. 7일이 지나면 쓰지 않은 크레딧 금액의 90%를 환불해요. 결제 관리 › 결제 내역에서 신청해요.</li>
        <li>구독을 해지해도 충전 크레딧은 유효기간까지 남아 있어요.</li>
      </ul>
      <label class="bl-check"><input type="checkbox" id="ch-agree"> <span>[필수] 위 내용과 <a href="#/refund" target="_blank">유료서비스·환불 정책</a>을 확인했고 결제에 동의해요</span></label>
      <div class="bl-err" id="ch-err"></div>
      <div class="bl-row"><button class="bl-primary big" data-act="${c.method === 'saved' ? 'bl-pay-saved' : 'open-pay'}">${c.method === 'saved' ? `등록 카드로 ${won(k.pay)} 결제` : `${won(k.pay)} 결제하기`}</button><button class="bl-ghost" data-go="credits">취소</button></div>
    </section>

    ${memo(`<b>12/8 재작업</b> 정책 제6조에 맞춰 <b>크레딧 단위</b>로 고르게 바꿨어요 (이전 화면은 금액 단위 드래그바). 1,000C 단위, 한 번에 최대 1,000,000C, 1C = 1원(VAT 별도).<br>
      <b>결제-10 · 미결 (12/8 UX 수정)</b> 기본 결제수단을 <b>구독에 등록한 카드로 바로 결제</b>로 바꿨어요. 실서비스도 지금 이렇게 결제하고, 사용자는 카드를 다시 고르지 않아도 돼요. 다만 토스 심사 조건은 충전을 <b>환금성 MID · 단건 결제창</b>으로 받는 것이라, <b>토스가 빌링키 충전을 허용한다는 가정</b>이에요. 안 된다고 하면 이 선택지를 빼고 "다른 카드 · 뱅크페이"만 남겨요. 그 둘은 결제창에서 결제하고 카드사 한도가 걸려요.<br>
      <b>예상 생성량</b>은 단가가 확인된 모델만 보여 줘요. 다른 모델 단가가 정해지면 같이 늘어나요.<br>
      <b>충전-04 · 미결</b> 정책은 "1,000C 단위"만 적어서 최소 1,000C(1,100원) 결제가 가능해요. 최소 충전량을 따로 둘지 정해야 해요. 프리셋은 5만 · 10만 · 30만 · 50만 · 100만 C예요.<br>
      <b>약관-05 · 미결</b> 간편결제(카카오페이·네이버페이 등)는 정책 제6조 문구가 고쳐지면 다시 넣어요. 퀵계좌이체는 정책에 없어서 뺐어요.<br>
      프로모션 보너스(무상 크레딧)는 아직 정해진 게 없어서 표시하지 않았어요.`)}
  </div>`;
}

const BL_ACT = {
  'bl-days'(el) { BL().days = +el.dataset.v; BL().refund = null; render(); },
  'bl-fail'(el) { BL().fail = el.dataset.v === '1'; BL().flash = null; render(); },
  'bl-use'() { if (!spend(23000, '씨댄스 2.5 · 10회 (예시)')) { toast('크레딧이 모자라요'); return; } toast('23,000C를 썼어요 (구독 크레딧부터 차감)'); render(); },
  'bl-card'() { S.sub.last4 = S.sub.last4 === '8765' ? '4321' : '8765'; save(); toast('카드를 바꿨어요 (토스 카드 등록 창 · 시뮬레이션)'); render(); },
  'bl-retry'() { BL().fail = false; BL().flash = `재결제가 완료됐어요. 다음 결제일은 ${ymd(S.sub.next)}이에요.`; render(); },
  'bl-cancel-open'() { BL().cancelOpen = !BL().cancelOpen; render(); },
  'bl-cancel-do'() { S.sub.cancel = true; save(); BL().cancelOpen = false; BL().flash = `해지를 예약했어요. ${ymd(addDays(S.sub.next, -1))}까지 이용할 수 있고, ${ymd(S.sub.next)}부터 청구되지 않아요.`; render(); },
  'bl-cancel-undo'() { S.sub.cancel = false; save(); BL().flash = '해지 예약을 취소했어요. 구독이 그대로 이어져요.'; render(); },
  'bl-receipt'(el, e) { e.preventDefault(); toast('토스페이먼츠 영수증이 새 창으로 열려요 (시뮬레이션)'); },
  'bl-refund-open'(el) { const i = +el.dataset.i; BL().refund = BL().refund === i ? null : i; render(); },
  'bl-refund-do'(el) {
    if (!$('#bl-rf-agree').checked) { $('#bl-rf-err').textContent = '계산 내역을 확인하고 체크해 주세요'; return; }
    const o = S.orders[+el.dataset.i], r = blRefund(o);
    o.refund = { at: blNow(), amount: r.amount, kind: '환불', gid: r.g.id };
    r.g.hold = true; save();
    BL().refund = null; BL().flash = `${o.refund.kind} 신청을 접수했어요. 3영업일 안에 ${won(r.amount)}을 결제한 수단으로 취소해요.`;
    render(); window.scrollTo(0, 0);
  },
  'bl-refund-undo'(el) { const o = S.orders[+el.dataset.i]; const g = S.grants.find((x) => x.id === o.refund.gid); if (g) delete g.hold; delete o.refund; save(); BL().flash = null; render(); },
  'bl-pay-saved'() {
    if (!$('#ch-agree').checked) { $('#ch-err').textContent = '필수 항목에 동의해 주세요'; return; }
    completePay();
    BL().flash = `${fmt(UI.lastPay.credits)}C를 충전했어요. ${ymd(addMonths(UI.lastPay.at, 6))}까지 쓸 수 있어요.`;
    go('credits');
  },
  'bl-amt-d'(el) { S.charge.amt = Math.max(CH.min, Math.min(CH.max, chargeItem().credits + +el.dataset.v)); save(); render(); },
};
document.addEventListener('change', (e) => {
  if (e.target.id !== 'bl-amt') return;
  const v = +String(e.target.value).replace(/\D/g, '') || CH.min;
  S.charge.amt = Math.max(CH.min, Math.min(CH.max, Math.round(v / CH.step) * CH.step));
  save(); render();
});
