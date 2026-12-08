/* TabTo 결제 흐름 프로토타입 — 실제 결제·서버 호출 없음. 모든 상태는 브라우저 세션에만 저장된다. */

const $ = (s) => document.querySelector(s);
const fmt = (n) => Math.round(n).toLocaleString('ko-KR');
const won = (n) => fmt(n) + '원';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const addMonths = (d, m) => { const x = new Date(d); const day = x.getDate(); x.setMonth(x.getMonth() + m); if (x.getDate() < day) x.setDate(0); return x; };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const ymd = (d) => { const x = new Date(d); return `${x.getFullYear()}.${String(x.getMonth() + 1).padStart(2, '0')}.${String(x.getDate()).padStart(2, '0')}`; };

/* ───────── 상품 (TabTo 사업계획서 v1.3 + 11/27 회의 시트제 변경) ─────────
   2027.1 Team 우선 출시 · Personal은 2028.1 출시. 충전 6개월은 경영관리본부 승인 전 검토안.
   팀 (12/1 가격 변경): 1인권 공급가 50,000원(결제 55,000원) · 1인당 매월 40,000C 포함 · 1~30인 셀프 결제 · 31명 이상 엔터프라이즈.
   2인권 100,000원 · 80,000C / 3인권 150,000원 · 120,000C / 4인권 200,000원 · 160,000C … (1인당 같은 비율)
   차감: 공급사 모델 원가 × 1.3 (마진 배율, 12/1 확정) · API 환율 가정 1,500원/USD. */
const PLAN_VER = 'v1.3';
const PROPOSAL = '상품 변경 제안 (11/27 회의)'; // 사업계획 v1.3 상품 구성에 대한 변경 제안 · 회의에서 승인
const MARGIN = 1.3; // 12/1 확정 (11/30까지 프로토타입은 1.2)
const SEAT = { supply: 50000, credits: 40000, min: 2, max: 30, def: 2, storageGb: 20 };
const seatPrice = (n) => ({ supply: n * SEAT.supply, vat: n * SEAT.supply / 10, price: n * SEAT.supply * 1.1, credits: n * SEAT.credits });
const clampSeats = (n) => Math.max(SEAT.min, Math.min(SEAT.max, n));
const PERSONAL_LAUNCH = '2028년 1월';
const PLANS = {
  free: { id: 'free', who: 'p', name: 'Free Trial', price: 0, credits: 5000, line: '핵심 제작 경험 체험', feats: ['5,000C 지급 · 14일', '핵심 제작 기능 체험', '별도 충전 불가'], review: '5,000C · 14일은 검토안' },
  basic: { id: 'basic', who: 'p', name: 'Personal Basic', price: 29000, credits: 20000, line: '개인 창작자의 정기 제작', feats: ['매월 20,000C', '남은 크레딧은 다음 결제일에 소멸', '별도 충전 1원/C + VAT'] },
  plus: { id: 'plus', who: 'p', name: 'Personal Plus', price: 79000, credits: 70000, line: '월간 제작량 확대', feats: ['매월 70,000C', '남은 크레딧은 다음 결제일에 소멸', '별도 충전 1원/C + VAT'], hot: true },
  team: { id: 'team', who: 't', name: 'Team', line: '팀 워크스페이스 · 공용 크레딧', feats: ['1인당 매월 40,000C 포함 (팀 공용 풀)', '공동 워크스페이스 · 제작 자산 공유', '팀원별 사용량 · 한도 관리', '시트는 언제든 추가 · 감소'], hot: true },
};
const PACKS = {
  /* 11/30 변경: 5만 · 10만 · 30만 · 50만 · 100만 원 (공급가). 보너스는 미정 (협의 필요) → 지급 크레딧 = 공급가 */
  t: [50000, 100000, 300000, 500000, 1000000].map((s) => ({ pay: s * 1.1, supply: s, credits: s, bonus: null })),
  p: [
    { pay: 11000, supply: 10000, credits: 10000, bonus: 0 },
    { pay: 33000, supply: 30000, credits: 30000, bonus: 0 },
    { pay: 55000, supply: 50000, credits: 50000, bonus: 0 },
  ],
};

/* ───────── 토스페이먼츠 환금성 단건 결제 한도 (배규익 매니저 메일 기준) ───────── */
const CARDS = [
  { n: '국민', per: null, mon: null, note: '일 4회', auth: () => 'ISP + SMS 인증 + 공동인증서 (3단계)' },
  { n: '하나', per: null, mon: 1000000, auth: (a) => (a < 500000 ? '하나1Q페이' : '하나1Q페이 + ARS 또는 공동인증서') },
  { n: '비씨', per: null, mon: null, auth: (a) => (a <= 500000 ? '페이북 비밀번호' : a <= 1000000 ? '페이북 비밀번호 + ARS' : '페이북 비밀번호 + 인증서 + ARS') },
  { n: '신한', per: null, mon: 50000, auth: (a) => (a > 100000 ? '신한플레이 + ARS' : '신한플레이') },
  { n: '삼성', per: null, mon: null, note: '월 50회', auth: () => '삼성앱카드 · 삼성페이 · 3단계 인증 중 선택' },
  { n: '현대', per: 110000, mon: 550000, note: '일 5회', auth: () => '앱카드 비밀번호 또는 생체인증 (필요 시 ARS)' },
  { n: '롯데', per: null, mon: 500000, auth: (a) => (a < 100000 ? '앱카드 간편비밀번호' : '앱카드 간편비밀번호 + ARS') },
  { n: 'NH농협', per: 100000, mon: 500000, note: '일 10회', auth: () => '앱카드 + ARS (일반결제 불가)' },
  { n: '우리', per: 300000, mon: 300000, auth: (a) => (a >= 200000 ? '우리페이 + ARS' : '우리페이 또는 휴대폰 본인인증') },
];
const EASY = [
  { k: 'toss', n: '토스페이', per: 300000, mon: 5000000, lim: '머니 1회 30만 · 1일 200만 · 월 500만', auth: '토스 앱에서 결제 승인' },
  { k: 'kakao', n: '카카오페이', per: null, mon: 1000000, lim: '머니 월 100만', auth: '카카오페이 비밀번호' },
  { k: 'naver', n: '네이버페이', per: 500000, mon: 2000000, lim: '머니 1회 50만 · 1일 200만', auth: '네이버페이 비밀번호' },
  { k: 'payco', n: '페이코', per: null, mon: null, lim: '별도 한도 없음', auth: '페이코 비밀번호' },
];
const BANKS = [
  { k: 'quick', n: '퀵계좌이체', per: 300000, mon: 1000000, lim: '1회 30만 · 1일 100만 · 월 200만', fee: '1.8%', auth: '등록 계좌 비밀번호' },
  { k: 'bankpay', n: '실시간 계좌이체 (뱅크페이)', per: null, mon: 10000000, lim: '1일 1계좌 최대 1,000만', fee: '1.8%', auth: '은행 인증 (공동인증서 등)' },
];

/* ───────── 상태 ───────── */
const DEF = () => ({
  persona: 't', act: 'a', plan: null, seats: SEAT.def, user: null, verified: false, active: false, team: null, sub: null, members: [],
  grants: [], usage: [], orders: [], used: {}, ent: null,
  charge: { pack: 0, method: 'card', issuer: '국민', easy: 'toss', bank: 'quick' },
});

/* 엔터프라이즈 계약 (현행: 견적 → 청구서·세금계산서 → 계좌이체 → 입금 확인 후 2영업일 내 크레딧 지급) */
const ENT_AMOUNTS = [
  { supply: 3000000, label: '300만 원', note: '현행 조건' },
  { supply: 5000000, label: '500만 원', note: '예시' },
  { supply: 10000000, label: '1,000만 원', note: '예시' },
];
const ENT_BONUS = 10;
let S = load();
/* 개인 구매자는 선택지에서 뺐다(12/8). 예전 탭에 남은 상태는 팀으로 돌린다 */
if (S.persona === 'p') { S.persona = 't'; if (S.plan && S.plan !== 'team') S.plan = null; }
const UI = { signupPhase: 'form', modal: null, step: 1, lastPay: null, errs: {} };

function load() {
  try { const raw = sessionStorage.getItem('tabto-proto'); if (raw) return { ...DEF(), ...JSON.parse(raw) }; } catch (e) { /* 저장소를 못 쓰면 기본값 */ }
  return DEF();
}
function save() { try { sessionStorage.setItem('tabto-proto', JSON.stringify(S)); } catch (e) { /* 무시 */ } }

/* 팀 플랜은 시트 수로 금액·크레딧을 계산한다. 구독 중이면 구독 시트 수 기준. */
const curSeats = () => (S.sub && !S.sub.trial && S.sub.seats ? S.sub.seats : S.seats || SEAT.def);
const nextSeats = () => (S.sub?.pendingSeats ?? curSeats());
function plan() {
  const p = PLANS[S.plan];
  if (!p) return null;
  return p.id === 'team' ? { ...p, ...seatPrice(curSeats()), seats: curSeats() } : p;
}
const isTeam = () => S.persona === 't';
/* 이메일 인증이 끝난 사람이 다음에 갈 곳. 활성화 안내 화면을 거치지 않는다 (12/8) */
function afterVerify() {
  const p = plan();
  if (isEnt()) return 'enterprise';
  if (!p) return 'workspace';
  if (p.id === 'free') return 'activate';
  S.active = S.act === 'a' ? true : !!(S.sub && !S.sub.trial); save();
  if (S.sub && !S.sub.trial) return 'workspace';
  return isTeam() ? (S.team ? 'checkout' : 'team') : 'checkout';
}
const isEnt = () => S.persona === 'e';
const balance = () => S.grants.filter((g) => g.left > 0 && !g.hold && new Date(g.exp) > new Date()).reduce((a, g) => a + g.left, 0);

function go(route) { if (location.hash === '#/' + route) render(); else location.hash = '#/' + route; }
function toast(msg) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 2200); }
const memo = (html) => `<div class="memo"><b>검토 메모</b> · ${html}</div>`;

/* 구매 경로 진행 바 (가입 → 활성화 → (팀) → 결제 동의 → 카드 등록) */
function prog(at) {
  const groups = isTeam() ? [['계정', ['signup', 'activate']], ['팀', ['team']], ['결제', ['checkout', 'billing']]] : [['계정', ['signup', 'activate']], ['결제', ['checkout', 'billing']]];
  const i = groups.findIndex((g) => g[1].includes(at));
  return `<ol class="prog2">${groups.map((g, k) => `<li class="${k < i ? 'done' : k === i ? 'on' : ''}"><i>${k < i ? '✓' : k + 1}</i>${g[0]}</li>`).join('')}</ol>`;
}

/* ───────── 1. 상품 페이지 ───────── */
const personaSeg = () => `<div class="seg"><button class="${S.persona === 't' ? 'on' : ''}" data-act="persona" data-v="t">팀</button><button class="${S.persona === 'e' ? 'on' : ''}" data-act="persona" data-v="e">엔터프라이즈</button></div>`;
const SIX_MONTH_NOTE = '6개월 (경영관리본부 승인 전 검토안)';

/* 시트 조절 (−/+) — 2~30시트, 30시트에서 + 막고 엔터프라이즈 안내 (정책 제2조 ③) */
const stepper = (n, act, max = SEAT.max) => `<div class="stepper">
  <button data-act="${act}" data-d="-1" ${n <= SEAT.min ? (act === 'seats' ? 'class="at-min" aria-disabled="true"' : 'disabled') : ''} aria-label="시트 한 개 줄이기">−</button>
  <span><b>${n}</b>시트${n >= max ? '<i>max</i>' : ''}</span>
  <button data-act="${act}" data-d="1" ${n >= max ? 'disabled' : ''} aria-label="시트 한 개 늘리기">+</button></div>`;
const entHint = (n) => (n >= SEAT.max
  ? `<div class="ent-hint">31인 이상은 <a href="#/enterprise" data-act="go-ent">엔터프라이즈 문의</a>로 별도 계약을 맺어요.</div>`
  : `<div class="tiny dim">${SEAT.min}~${SEAT.max}시트까지 바로 결제 · 1시트만은 구매할 수 없어요 · 31인 이상은 <a href="#/enterprise" data-act="go-ent">엔터프라이즈 문의</a></div>`);

function teamCard() {
  const n = clampSeats(S.seats || SEAT.def);
  const q = seatPrice(n);
  const p = PLANS.team;
  const seatPay = SEAT.supply * 1.1;
  return `<div class="plan hot">
    <span class="badge b-o top">2027.1 출시</span>
    <div><div class="h3">${p.name}</div><div class="small muted">팀 워크스페이스 · 팀 공용 크레딧</div></div>
    <div class="price">${won(seatPay)}<small>/시트 · 월 · VAT 포함</small></div>
    <div class="tiny dim">공급가 ${won(SEAT.supply)} + 부가세 ${won(seatPay - SEAT.supply)} · 시트마다 매월 ${fmt(SEAT.credits)}C</div>
    <div class="seat-box">
      <div class="between"><span class="small muted">시트 수</span>${stepper(n, 'seats')}</div>
      <div class="seat-min">최소 ${SEAT.min}시트부터예요. 혼자 쓰더라도 ${SEAT.min}시트(월 ${won(seatPrice(SEAT.min).price)})를 결제해요.</div>
      <div class="kv"><span>월 결제금액</span><span><b>${won(q.price)}</b> <span class="tiny dim">(공급가 ${won(q.supply)} + 부가세 ${won(q.vat)})</span></span></div>
      <div class="kv"><span>매월 구독 크레딧</span><span><b>${fmt(q.credits)}C</b> <span class="tiny dim">(시트당 ${fmt(SEAT.credits)}C · 팀 공용)</span></span></div>
      <div class="kv"><span>스토리지</span><span><b>${n * SEAT.storageGb}GB</b> <span class="tiny dim">(구성원마다 ${SEAT.storageGb}GB)</span></span></div>
      <div class="est-inline">${fmt(q.credits)}C로 만들 수 있는 양 · ${estLine(q.credits)}<span>참고용 추정치예요. 모델·해상도·길이에 따라 달라져요.</span></div>
    </div>
    ${entHint(n)}
    <ul class="feat">
      <li>시트 1개는 구성원 1인이 이용해요</li>
      <li>구독 크레딧은 구성원이 함께 쓰고, 어드민이 구성원별 사용 내역을 확인해요</li>
      <li>시트 추가는 바로 적용 (남은 일수만큼 결제) · 감소는 다음 결제일부터</li>
      <li>매월 같은 날 등록 카드로 자동 결제 · 언제든 해지</li>
    </ul>
    <button class="btn btn-o btn-block" data-act="pick" data-id="team">${n}시트로 시작하기</button>
  </div>`;
}

function vPricing() {
  if (isEnt()) return vEntPricing();
  const t = isTeam();
  if (t) return vTeamPricing();
  const ids = ['free', 'basic', 'plus'];
  const cards = ids.map((id) => {
    const p = PLANS[id];
    const blockFree = id === 'free' && S.act === 'b';
    const price = p.price === 0 ? '무료' : t ? `${won(p.supply)}<small>/월 · VAT 별도</small>` : `${won(p.price)}<small>/월 · VAT 포함</small>`;
    return `<div class="plan ${p.hot ? 'hot' : ''}">
      ${p.hot ? '<span class="badge b-o top">추천</span>' : ''}
      <div><div class="h3">${p.name}</div><div class="small muted">${p.line}</div></div>
      <div class="price">${price}</div>
      ${t ? `<div class="tiny dim">실제 결제액 ${won(p.price)}/월 (VAT 포함)</div>` : ''}
      <ul class="feat">${p.feats.map((f) => `<li>${f}</li>`).join('')}</ul>
      ${p.review ? `<span class="badge b-a">${p.review}</span>` : ''}
      ${blockFree ? '<div class="tiny" style="color:var(--amber)">“결제해야 활성화” 방식에서는 무료 체험을 열 수 없어요</div>' : ''}
      <button class="btn ${p.hot ? 'btn-o' : 'btn-g'} btn-block ${blockFree ? 'is-off' : ''}" data-act="pick" data-id="${id}">${p.price === 0 ? '무료로 시작하기' : '시작하기'}</button>
    </div>`;
  }).join('');

  const packRows = '';

  return `
  <section class="sec wrap">
    <div class="eyebrow">PRICING</div>
    <h1 class="h1">Tab To Create.<br>작업 규모에 맞게 고르세요.</h1>
    <p class="lead">${t ? '팀 구독료는 플랫폼 이용료예요. AI 제작에 쓰는 크레딧은 필요한 만큼 따로 충전해요.' : '매월 크레딧이 들어오는 개인 구독이에요. 모자라면 1원 = 1C로 추가 충전할 수 있어요.'}</p>
    <div class="mt24">${personaSeg()}</div>
    ${t ? '' : `<div class="panel mt24" style="border-color:var(--amber)"><div class="between" style="flex-wrap:wrap;gap:8px"><div><div class="h3">개인 플랜은 ${PERSONAL_LAUNCH} 출시 예정이에요</div><div class="small muted">2027년에는 팀 플랜만 판매해요. 아래는 출시 예정 구성이고, 가격·조건은 바뀔 수 있어요.</div></div><span class="badge b-a">2027년 판매 안 함</span></div></div>`}
    <div class="grid g3 mt32">${cards}</div>
    ${t ? `
    <div class="grid g2 mt32">
      <div class="panel">
        <div class="h3">팀 크레딧 충전</div>
        <p class="small muted" style="margin:0 0 12px">1C = 1원 (VAT 별도) · 유효기간 ${SIX_MONTH_NOTE} · 팀 구독 중에만 충전 가능</p>
        <div class="scroll-x"><table class="tbl"><thead><tr><th>구매 공급가</th><th>결제액 (VAT 포함)</th><th class="r">지급 크레딧</th><th class="r">보너스</th></tr></thead><tbody>${packRows}
        <tr><td>100만 원 초과</td><td colspan="3" class="muted">별도 견적 · 세금계산서 계약</td></tr></tbody></table></div>
      </div>
      <div class="panel" style="display:flex;flex-direction:column;gap:12px">
        <div class="h3">Enterprise</div>
        <p class="small muted" style="margin:0">전용 모델, 대규모 처리량, 맞춤 계약이 필요한 조직은 상담으로 진행해요. 견적서와 세금계산서, 계좌이체로 결제해요.</p>
        <button class="btn btn-g" data-act="go-ent" style="align-self:flex-start;margin-top:auto">엔터프라이즈 보기</button>
      </div>
    </div>` : `
    <div class="panel mt32"><div class="between" style="flex-wrap:wrap"><div><div class="h3">추가 충전</div><div class="small muted">Basic · Plus 구독 중에 1원/C + VAT로 충전 · 보너스 없음 · 유효기간 6개월 (검토 중)</div></div><span class="badge b-a">최소 금액·단위 미정</span></div></div>`}
    ${t ? '<p class="tiny dim mt16">추가 좌석과 플랜별 세부 기능 범위는 확정 전 검토사항이에요.</p>' : ''}
    <div class="mt24">${memo(t
      ? `팀 구독은 <b>빌링 MID</b>(카드 정기결제, D+4 정산), 충전은 <b>환금성 MID</b>(단건 결제, M+4 정산)로 나뉘어요. 110만 원 패키지는 카드사 9곳 중 3곳(국민·비씨·삼성)에서만 결제돼요.<br>사업계획 ${PLAN_VER}은 조직당 <b>월 충전 Pro 200만 · Business 900만 원</b>을 가정해요. 셀프 충전 상한(110만 원)을 넘으니 충전 매출 대부분은 <b>견적·세금계산서 경로</b>로 들어와요. 손익은 팀 충전 전액에 보너스 5%를 가정했어요.`
      : `사업계획 ${PLAN_VER}: 개인 플랜은 <b>${PERSONAL_LAUNCH} 출시</b>, 2027년 개인 매출 없음. Free Trial 조건과 개인 추가 충전 최소 단위는 미확정이에요.<br>토스 빌링 조건: ① 크레딧 외 기능 제공 ② 미사용 크레딧 이월 불가 ③ 연 단위 결제 금지 → <b>연간 결제 할인은 둘 수 없어요.</b>`)}</div>
  </section>`;
}

const cardsOk = (pay) => CARDS.filter((x) => (!x.per || pay <= x.per) && (!x.mon || pay <= x.mon)).length;
function vTeamPricing() {
  const seatPay = SEAT.supply * 1.1;
  const packRows = PACKS.t.map((k) => `<tr><td><b>${fmt(k.credits)}C</b></td><td>${won(k.pay)}</td><td class="r muted">${won(k.supply)} + 부가세 ${won(k.pay - k.supply)}</td></tr>`).join('');
  return `
  <section class="sec wrap pr">
    <div class="eyebrow">PRICING</div>
    <h1 class="h1">Tab To Create.<br>팀 시트 수만큼 고르세요.</h1>
    <p class="lead">시트당 월 ${won(seatPay)}(VAT 포함)이고, 시트마다 매월 ${fmt(SEAT.credits)}C가 들어와요. ${SEAT.min}시트부터 ${SEAT.max}시트까지 고를 수 있고, 결제하면 바로 제작을 시작할 수 있어요.</p>
    <div class="mt24">${personaSeg()}</div>
    <div class="grid g2 mt32" style="align-items:stretch">
      ${teamCard()}
      <div class="panel" style="display:flex;flex-direction:column;gap:12px">
        <div class="h3">Enterprise</div>
        <p class="small muted" style="margin:0">31인 이상이거나 전용 모델, 대규모 처리량, 맞춤 계약이 필요한 조직은 상담으로 진행해요. 요금, 정산, 환불은 개별 계약에 따라요.</p>
        <ul class="feat" style="margin:4px 0 0"><li>인원 제한 없음</li><li>개별 계약 (요금 · 정산 · 환불)</li><li>견적서 · 세금계산서 · 계좌이체</li></ul>
        <button class="btn btn-g" data-act="go-ent" style="align-self:flex-start;margin-top:auto">엔터프라이즈 문의</button>
      </div>
    </div>
    <div class="panel mt24 pr-know">
      <div class="h3">결제 전에 알아 두세요</div>
      <ul>
        <li><b>구독 크레딧은 다음 결제일 전날까지 쓸 수 있고, 남아도 다음 달로 넘어가지 않아요.</b></li>
        <li><b>결제일부터 7일 안에는 청약철회를 신청할 수 있고, 7일이 지나면 구독 요금은 환불되지 않아요.</b> 청약철회를 하면 이미 쓴 크레딧과 지난 일수의 시트 이용료를 빼고 환불하고, 팀 구독은 종료돼요.</li>
        <li><b>시트를 줄이면 다음 결제일부터 적용되고, 이번 달 요금의 차액은 환불되지 않아요.</b></li>
        <li>해지해도 결제한 기간이 끝날 때까지 그대로 이용할 수 있어요.</li>
      </ul>
      <a class="small" href="#/refund">유료서비스·환불 정책 전문 보기</a>
    </div>
    <div class="panel mt24">
      <div class="h3">크레딧이 더 필요하면 · 크레딧 충전</div>
      <p class="small muted" style="margin:0 0 12px">구독 크레딧을 먼저 쓰고, 모자라면 충전해요. 1,000C 단위로 최대 1,000,000C까지 직접 정할 수 있어요. 1C = 1원 (VAT 별도) · <b>결제일부터 6개월 유효</b> · 카드 또는 뱅크페이 · 팀 구독 중에만 충전</p>
      <div class="scroll-x"><table class="tbl"><thead><tr><th>충전 크레딧</th><th>결제금액 (VAT 포함)</th><th class="r">공급가 + 부가세</th></tr></thead><tbody>${packRows}</tbody></table></div>
      <p class="tiny dim" style="margin:10px 0 0">표는 예시예요. 충전 화면에서 원하는 수량을 직접 정해요. 크레딧은 구독 크레딧 → 무상 크레딧 → 충전 크레딧 순으로 쓰이고, 같은 종류 안에서는 유효기간이 먼저 끝나는 것부터 쓰여요.</p>
    </div>
    <div class="mt24">${memo(`<b>요금-01 · 결정</b> 시트 범위를 2~30개로 고쳤어요. 1시트는 고를 수 없어요 (정책 제2조 ③).<br>
      <b>요금-02 · 결정</b> 큰 금액을 VAT 포함 ${won(seatPay)}으로 바꾸고 공급가를 옆에 적었어요 (정책 제2조 ④).<br>
      <b>요금-03 · 미결</b> 시트 요금 ${won(seatPay)} 중 시트 이용료와 구독 크레딧이 각각 얼마인지 게시해야 하는데 (정책 제2조 ②) 금액이 아직 정해지지 않았어요. 정해지면 가격 아래 줄에 넣어요.<br>
      <b>충전-01 · 02 · 결정</b> 충전을 크레딧 단위로 표시하고 결제수단을 카드 · 뱅크페이로 줄였어요 (정책 제6조 ②~④). 보너스 칸과 카드사별 한도 칸은 뺐어요.<br>
      <b>결제 전에 알아 두세요</b> 칸은 약관에서 굵게 표시한 중요 조항 세 가지(정책 제7조 ①, 제10조 ①, 제5조 ②)를 요금 페이지에도 미리 보여 주는 자리예요. 결제 화면 요약(결제-04)과 같은 문구를 써요.`)}</div>
  </section>`;
}

/* ───────── 0. 첫 화면 (실서비스 랜딩 히어로) ───────── */
function vHome() {
  return `<section class="hero">
    <div class="hero-top">
      <p class="hero-sub">AI를 향한 가장 작은 동작. Tab을 누르고, 새로운 것을 Tok 하세요.</p>
      <h1 class="hero-h"><span>탭으로 만들고.</span>
        <span class="l2"><span class="ind">톡으로 연결하다.</span><button class="hero-watch" type="button"><i>▶</i>쇼케이스 보기</button></span></h1>
    </div>
    <div class="hero-reel"><div class="au-note"><div class="fk"><b>검토용 · 가입 전에 오는 사람은 세 종류예요</b>
        <div class="fk-g">
          <div class="fk-c"><em>1</em><strong>팀을 살 사람</strong><p>어드민이 될 사람이에요. 요금제를 보고 가입한 뒤 팀을 만들고 결제해요.</p><small>워크스페이스 시작 → 요금제 → 가입 → 팀 만들기 → 결제</small><button data-go="pricing">이 길로 보기</button></div>
          <div class="fk-c"><em>2</em><strong>초대받은 구성원</strong><p>어드민이 보낸 초대 메일이나 참여 코드로 와요. 결제하지 않아요.</p><small>초대 메일 링크 → 계정 만들기 → 작업공간</small><button data-go="join">이 길로 보기</button></div>
          <div class="fk-c"><em>3</em><strong>이미 회원인 사람</strong><p>어드민·구성원·플랜 없는 회원이 다시 들어와요. 사람마다 도착하는 곳이 달라요.</p><small>로그인 → 작업공간</small><button data-go="login">이 길로 보기</button></div>
        </div></div>${memo('<b>진입-01 · 결정 (12/8)</b> 실서비스 첫 화면에는 요금제로 가는 길이 없어요. 상단 메뉴에 <b>요금제</b>를 추가하고, <b>워크스페이스 시작</b> 버튼은 가입 모달 대신 요금 페이지로 보내요. 로그인은 지금처럼 로그인 모달이에요. 그 밖의 첫 화면 구성은 기존 그대로예요.')}</div></div>
  </section>`;
}

/* ───────── 2. 회원가입 ───────── */
function vSignup() {
  const e = UI.errs;
  const p = plan();
  const show = `<aside class="au-show"><i class="g1"></i><i class="g2"></i><i class="g3"></i>
      <div class="au-chips"><span>창작의 자유</span><span>지능형 워크플로우</span></div>
      <div class="au-quote"><p class="ko">"AI 기반 비주얼 콘텐츠의 미래를 만드는 크리에이터와 스튜디오에 합류하세요."</p><b>TabTo</b><small>비주얼 AI 워크플로우 에디터</small></div>
    </aside>`;
  const biz = `<div class="au-biz"><span>(주)자이언트스텝 (GIANTSTEP)</span><span>·</span><span>사업자등록번호 211-88-13952</span><span>·</span><span>통신판매업 신고번호 2024-서울강남-06943</span><span>·</span><a href="#/terms">사업자 정보</a></div>`;
  const shell = (form, note) => `<div class="au-scene"><div class="au-overlay"><div class="au-stack">
      <div class="au-card"><div class="au-form">${form}</div>${show}<div class="au-lang">한국어 <i>▾</i></div></div>
      ${biz}</div>${note ? `<div class="au-note">${note}</div>` : ''}</div></div>`;
  if (UI.signupPhase === 'verify' && S.user) {
    return shell(`<div class="au-head"><h2 class="au-title ko">메일함을 확인해 주세요</h2>
        <p class="au-sub"><b>${esc(S.user.email)}</b>로 인증 링크를 보냈어요. 링크를 누르면 가입이 끝나요.</p></div>
      <button class="au-submit" data-act="verify">인증 링크 누르기 (시뮬레이션)</button>
      <button class="au-ghost" data-act="resend">인증 메일 다시 보내기</button>`);
  }
  return shell(`<div class="au-head"><h2 class="au-title ko">계정 만들기</h2>
      <p class="au-sub">${p ? `<b>${p.name}</b>을(를) 시작하려면 계정이 필요해요.` : '지능형 프로덕션을 위한 통합 AI 플랫폼 TabTo에 가입하세요.'}</p></div>
    <div class="au-field first"><label class="au-label" for="f-email">이메일</label><input class="au-input" id="f-email" type="email" placeholder="you@example.com" value="${esc(S.user?.email || '')}"><div class="au-err">${e.email || ''}</div></div>
    <div class="au-field"><label class="au-label" for="f-pw">비밀번호</label><input class="au-input" id="f-pw" type="password" placeholder="비밀번호를 만드세요"><div class="au-err">${e.pw || ''}</div></div>
    <div class="au-field"><label class="au-label" for="f-pw2">비밀번호 확인</label><input class="au-input" id="f-pw2" type="password" placeholder="비밀번호를 다시 입력하세요"><div class="au-err">${e.pw2 || ''}</div></div>
    <div class="au-field"><label class="au-label" for="f-name">이름(선택)</label><input class="au-input" id="f-name" placeholder="이름을 입력하세요"></div>
    <div class="au-consent consent">
      <div class="au-row all"><label><input type="checkbox" id="c-all" data-act="consent-all"> 전체 동의</label></div>
      <div class="au-div"></div>
      <div class="au-row"><label><input type="checkbox" class="c-req" id="c-terms"><span><em>[필수]</em> 서비스 이용약관에 동의합니다</span></label><a class="au-view" href="#/terms" target="_blank">보기</a></div>
      <div class="au-row"><label><input type="checkbox" class="c-req" id="c-age"><span><em>[필수]</em> 만 14세 이상입니다</span></label></div>
      <div class="au-row"><label><input type="checkbox" class="c-req" id="c-xfer"><span><em>[필수]</em> 개인정보 국외 이전에 동의합니다</span></label><button type="button" class="au-view" onclick="const m=document.getElementById('xfer-more');m.hidden=!m.hidden;this.textContent=m.hidden?'펼쳐보기':'접기'">펼쳐보기</button></div>
      <div class="au-more" id="xfer-more" hidden>
        <b>이전 항목</b> AI 모델 제공사: 프롬프트, 입력 파일, 작업 설정 / Google LLC: 이메일 주소, 이름 또는 닉네임, 발송 내용<br>
        <b>이전 목적</b> AI 모델 실행 및 결과물 생성 / 서비스 이메일 발송<br>
        <b>시기·방법</b> 생성 요청 또는 이메일 발송 시 암호화 통신으로 전송<br>
        <b>보유 기간</b> 처리 완료 후 각 업체의 보관 정책 및 계약 조건에 따름<br>
        <b>거부 방법·효과</b> 거부할 수 있으나 서비스 핵심 기능에 필요해 거부 시 이용이 제한됩니다. 철회는 admin@tabto.ai 또는 회원 탈퇴<br>
        <b>이전받는 자·국가·연락처</b> 처리방침 제10항 표를 그대로 표시
      </div>
      <div class="au-row"><label><input type="checkbox" id="c-mkt"><span><em class="o">[선택]</em> 마케팅 정보 수신에 동의합니다</span></label></div>
      <a class="au-guide" href="#/privacy" target="_blank">개인정보 처리방침 보기</a>
      <div class="au-err">${e.consent || ''}</div>
    </div>
    <button class="au-submit" data-act="signup">계정 만들기</button>
    <button class="au-ghost" data-act="signup-demo">예시 계정으로 넘어가기 (시뮬레이션)</button>
    <p class="au-foot">이미 계정이 있나요? <a href="#/login">로그인</a></p><p class="au-foot" style="margin-top:6px">팀에 초대받았나요? <a href="#/join">팀에 합류하기</a></p>`,
    memo('<b>가입-01 · 결정</b> 동의 항목을 처리방침 별첨 문구대로 바꿨어요. 실서비스의 “이용약관 동의 (사업자 전용 서비스)”와 “개인정보 수집·이용 동의”는 빠지고, <b>국외 이전 동의 [필수]</b>와 처리방침 안내 링크가 들어가요. 설명 문구의 VideoGenFlow는 TabTo로 바꿨어요. 화면 모양·폼·이메일 인증은 기존 기능 그대로예요.'));
}

/* ───────── 로그인 (실서비스 N_Login.tsx 그대로) — 가입-03 ───────── */
const LOGIN_WHO = [
  ['admin', '어드민', '작업공간 (어드민 보기)'],
  ['member', '구성원', '작업공간 (구성원 보기)'],
  ['none', '플랜 없는 회원', '작업공간 (구독 전 보기)'],
  ['orphan', '소속 팀 없음', '참여 코드 입력 화면'],
  ['unverified', '이메일 미인증', '로그인 안 됨 · 인증 메일 재전송'],
];
function vLogin() {
  const L = UI.login || (UI.login = { who: 'admin', err: '', resent: false });
  const seg = LOGIN_WHO.map(([v, t]) => `<button class="${L.who === v ? 'on' : ''}" data-act="login-who" data-v="${v}">${t}</button>`).join('');
  const dest = LOGIN_WHO.find((w) => w[0] === L.who)[2];
  const show = `<aside class="au-show"><i class="g1"></i><i class="g2"></i><i class="g3"></i>
      <div class="au-chips"><span>통합 AI 플랫폼</span><span>크리에이티브 인프라</span></div>
      <div class="au-quote"><p class="ko">"하나의 통합 플랫폼에서 AI 기반 콘텐츠 파이프라인과 프로덕션 워크플로우를 관리할 수 있습니다."</p><b>TabTo</b><small>지능형 프로덕션 파트너</small></div>
    </aside>`;
  const biz = `<div class="au-biz"><span>(주)자이언트스텝 (GIANTSTEP)</span><span>·</span><span>사업자등록번호 211-88-13952</span><span>·</span><span>통신판매업 신고번호 2024-서울강남-06943</span><span>·</span><a href="#/terms">사업자 정보</a></div>`;
  const form = `<div class="ws-ctl lg-ctl"><b>검토용 스위치</b><span>로그인하는 사람 <span class="ws-seg">${seg}</span></span><span class="lg-dest">→ ${dest}</span></div>
    <div class="au-head"><h2 class="au-title ko">로그인</h2>
      <p class="au-sub">워크플로우, 프로젝트, 렌더링 히스토리를 한곳에서 이어서 관리하세요.</p></div>
    <div class="au-field first"><label class="au-label" for="l-email">이메일</label><input class="au-input" id="l-email" type="email" placeholder="you@example.com"></div>
    <div class="au-field"><label class="au-label" for="l-pw">비밀번호</label><input class="au-input" id="l-pw" type="password" placeholder="비밀번호를 입력하세요"></div>
    <div class="lg-forgot"><button type="button" class="au-view" data-act="login-forgot">비밀번호를 잊으셨나요?</button></div>
    <div class="au-err">${L.err}</div>
    ${L.err && L.who === 'unverified' ? `<button class="au-ghost" data-act="login-resend">인증 메일 다시 보내기</button>${L.resent ? '<p class="lg-ok">인증 메일을 다시 보냈습니다.</p>' : ''}` : ''}
    <button class="au-submit" data-act="login-submit">로그인 (시뮬레이션)</button>
    <p class="au-foot">처음 오셨나요? <a href="#/pricing">계정 만들기</a></p>
    <p class="au-foot" style="margin-top:6px">팀에 초대받았나요? <a href="#/join">팀에 합류하기</a></p>`;
  const note = memo(`<b>가입-03 · 미결</b> 프로토타입에 로그인 화면이 없어서 헤더의 “로그인”이 가입 폼으로 갔어요. 실서비스 로그인 화면(N_Login)을 그대로 옮기고 헤더·가입 폼·합류 화면의 “로그인”을 여기로 이었어요. 화면 모양·문구·오류 메시지는 기존 그대로예요.<br>
    <b>로그인 뒤에 가는 곳</b> 실서비스는 모두 작업공간으로 보내고, 소속 조직이 없는 계정만 참여 코드 입력으로 보내요. 팀 시트를 팔면 같은 작업공간이라도 사람마다 보이는 것이 달라요: 어드민은 크레딧·결제 관리, 구성원은 크레딧 잔액만, 플랜 없는 회원은 요금제 안내. 위 스위치로 다섯 경우를 볼 수 있어요.<br>
    <b>바꾼 곳 한 군데</b> “처음 오셨나요? 계정 만들기”는 실서비스에서 가입 폼으로 가지만, 진입-01 결정(가입 전에 요금제를 먼저 본다)에 맞춰 요금 페이지로 보냈어요. “팀에 합류하기” 줄은 새로 넣었어요(합류-01).<br>
    <b>가입-04 · 결정(12/8)</b> 플랜 없이 가입한 회원도 <b>승인 대기 없이 바로 들여보내요</b>. 작업공간의 “구독 전” 보기로 가고, 크레딧이 없어 생성은 못 하며 “요금제 보기”만 보여요. 무료 크레딧은 주지 않아요. 실서비스는 가입 뒤 항상 관리자 승인 대기라서 이 단계를 없애는 개발이 필요해요.`);
  return `<div class="au-scene"><div class="au-overlay"><div class="au-stack">
      <div class="au-card"><div class="au-form">${form}</div>${show}<div class="au-lang">한국어 <i>▾</i></div></div>
      ${biz}</div><div class="au-note">${note}</div></div></div>`;
}

/* ───────── 3. 계정 활성화 ───────── */
function vActivate() {
  if (!S.user || !S.verified) { setTimeout(() => go('signup')); return ''; }
  const p = plan();
  const nextRoute = !p ? 'pricing' : p.id === 'free' ? 'credits' : isTeam() ? 'team' : 'checkout';
  /* UX-01: 팀은 활성화 안내를 팀 만들기 화면 위쪽에 합쳤다 */
  if (isTeam() && p) { S.active = S.act === 'a' ? true : !!(S.sub && !S.sub.trial); save(); setTimeout(() => go('team')); return ''; }
  /* 개인 유료 플랜도 활성화 화면 없이 바로 결제로 (12/8). 무료 체험·플랜 미선택만 이 화면에 남는다 */
  if (p && p.id !== 'free') { S.active = S.act === 'a' ? true : !!(S.sub && !S.sub.trial); save(); setTimeout(() => { toast('이메일 인증이 끝났어요'); go('checkout'); }); return ''; }
  if (S.act === 'a') {
    if (!S.active) S.active = true;
    if (p && p.id === 'free' && !S.sub) {
      const now = new Date();
      S.sub = { plan: 'free', start: now, next: addDays(now, 14), trial: true };
      S.grants.push({ id: 'g' + Date.now(), src: 'trial', label: '무료 체험 지급', amount: 5000, left: 5000, at: now, exp: addDays(now, 14) });
    }
    save();
    return `<div class="stage"><div class="paper">${prog('activate')}
      <span class="badge b-g" style="background:#dcfce7;color:#166534">활성화됨</span>
      <h2 class="mt16">계정이 활성화됐어요</h2>
      <p class="sub">이메일 인증만으로 바로 TabTo를 쓸 수 있어요.</p>
      <div class="kv"><span>계정</span><span>${esc(S.user.email)}</span></div>
      <div class="kv"><span>선택한 플랜</span><span>${p ? p.name + (p.seats ? ` · ${p.seats}시트` : '') : '아직 고르지 않음'}</span></div>
      ${p && p.id === 'free' ? `<div class="kv"><span>체험 크레딧</span><span>5,000C · ${ymd(addDays(new Date(), 14))}까지</span></div>` : ''}
      <button class="btn btn-grad btn-block mt24" data-go="${nextRoute}">${!p ? '플랜 고르기' : p.id === 'free' ? '크레딧 확인하기' : '다음'}</button>
      <div class="mt16">${memo('<b>가입-02 · 미결</b> 지금 코드는 가입 → 이메일 인증 → <b>승인 대기</b> → 운영자 승인이에요. 스스로 결제하려면 승인 대기를 없애야 하고, 그러면 무료 크레딧 악용을 무엇으로 막을지 정해야 해요. 이 화면은 “이메일 인증만으로 바로 사용”을 가정했어요.')}</div>
    </div></div>`;
  }
  S.active = !!(S.sub && !S.sub.trial);
  save();
  const freeBlocked = p && p.id === 'free';
  return `<div class="stage"><div class="paper">${prog('activate')}
    <span class="badge b-n">결제 대기</span>
    <h2 class="mt16">결제를 마치면 바로 쓸 수 있어요</h2>
    <p class="sub">이메일 인증이 끝났어요. 플랜 결제(카드 등록)를 완료하면 계정이 자동으로 활성화돼요.</p>
    <div class="kv"><span>계정</span><span>${esc(S.user.email)}</span></div>
    <div class="kv"><span>선택한 플랜</span><span>${p ? p.name : '아직 고르지 않음'}</span></div>
    ${freeBlocked ? '<div class="err mt8" style="font-size:13px">이 방식에서는 무료 체험을 제공하지 않아요. 유료 플랜을 골라 주세요.</div>' : ''}
    <button class="btn btn-grad btn-block mt24" data-go="${!p || freeBlocked ? 'pricing' : nextRoute}">${!p || freeBlocked ? '플랜 고르기' : '결제 진행하기'}</button>
    <div class="mt16">${memo('“결제해야 활성화” 방식은 AI 비용 악용을 막기 쉽지만, 사업계획서의 Free Trial과 함께 쓸 수 없어요.')}</div>
  </div></div>`;
}

/* ───────── 4. 팀 만들기 ───────── */
function vTeam() {
  const p = plan();
  if (!isTeam()) return `<div class="stage"><div class="paper"><h2>개인 플랜은 팀을 만들지 않아요</h2><p class="sub">개인 워크스페이스가 자동으로 만들어져요.</p><button class="btn btn-grad btn-block" data-go="checkout">결제로 이동</button></div></div>`;
  if (!p) { setTimeout(() => go('pricing')); return ''; }
  const e = UI.errs;
  return `<div class="stage"><div class="paper">${prog('team')}
    <div class="acct-ok">${S.act === 'a' ? '<span class="badge b-g">이메일 인증 완료</span>' : '<span class="badge b-n">결제 대기</span>'}<span>${esc(S.user?.email || '')} · ${S.act === 'a' ? '계정이 활성화됐어요' : '결제를 마치면 계정이 활성화돼요'}</span></div>
    <a class="back" href="#/pricing">← 요금제 다시 고르기</a>
    <h2>팀 만들기</h2>
    <p class="sub">${p.name} · ${p.seats}시트로 시작해요. 구성원은 결제한 뒤에 초대하고, 시트는 결제 후에도 늘리거나 줄일 수 있어요.</p>
    <div class="field"><label>팀 이름</label><input class="inp" id="f-team" placeholder="예: 스튜디오 모션랩" value="${esc(S.team?.name || '')}"><div class="err">${e.team || ''}</div></div>
    <div class="field"><label>어떤 팀인가요?</label>
      <select class="inp" id="f-kind">
        <option>회사 · 기관</option><option>프리랜서 · 크리에이터 그룹</option><option>교육기관 · 수업</option><option>기타</option>
      </select></div>
    <div class="kv"><span>어드민</span><span>${esc(S.user?.email || '')} (나)</span></div>
    <div class="kv"><span>시트</span><span>${p.seats}시트 (어드민 포함) · 결제 화면에서 고칠 수 있어요</span></div>
    <div class="kv"><span>구성원 초대</span><span>결제 후 초대 · 어드민이 가입 신청을 승인 (시트 수까지)</span></div>
    <div class="note-box mt16">
      <b>팀을 만든 사람이 어드민이 돼요.</b> 어드민은 구독 결제, 구성원 승인·교체, 시트 변경, 구독 해지와 환불 신청을 맡아요. 어드민은 구성원 전체의 프로젝트와 스토리지, 구성원별 크레딧 사용 내역을 볼 수 있어요.
    </div>
    <button class="btn btn-grad btn-block mt24" data-act="team">팀 만들고 계속</button>
    <button class="pg-demo" data-act="team-demo">예시 팀 이름으로 채우기 (시뮬레이션)</button>
    <div class="mt16">${memo('<b>UX-01 · 반영 (12/8)</b> “계정이 활성화됐어요” 화면을 없애고 위쪽 한 줄로 합쳤어요. 단계는 계정 · 팀 · 결제 세 개예요. 약관 제5조 ①의 가입 승낙을 알리는 자리는 이 줄이에요.<br><b>가입-02 · 미결</b> 지금 코드는 가입 → 이메일 인증 → <b>승인 대기</b> → 운영자 승인이에요. 이 화면은 “이메일 인증만으로 바로 사용”을 가정했어요.<br><b>코드-개발 필요</b> 지금은 운영자(super_admin)만 팀을 만들 수 있어요. 가입자가 직접 만드는 기능과 <b>시트 수만큼 인원 제한</b>은 새로 개발해야 해요.<br><b>어드민 안내 칸</b>은 약관 제2조(어드민 정의), 제6조 ⑤, 제12조 ①(프로젝트·스토리지 열람, 굵은 글씨 조항)을 팀 개설 시점에 알리는 자리예요. 구성원이 팀에 가입할 때도 같은 내용을 보여 줘야 해요.<br><b>어드민-01 · 미결</b> 복수 어드민 지정은 결제 후 팀 관리 화면에서 다뤄요.')}</div>
  </div></div>`;
}

/* ───────── 5. 요금제 확인과 결제 동의 ───────── */
function vCheckout() {
  const p = plan();
  if (!p || p.price === 0) { setTimeout(() => go('pricing')); return ''; }
  if (!S.user || !S.verified) { setTimeout(() => go('signup')); return ''; }
  if (isTeam() && !S.team) { setTimeout(() => go('team')); return ''; }
  const now = new Date();
  const day = now.getDate();
  const next = addMonths(now, 1);
  const lastDay = addDays(next, -1);
  const e = UI.errs;
  const seatPay = SEAT.supply * 1.1;
  const team = isTeam();
  const phone = UI.adultMode === 'phone';
  return `<div class="stage"><div class="paper co">${prog('checkout')}
    <div class="co-grid">
    <div class="co-main">
      <a class="back" href="#/${team ? 'team' : 'pricing'}">← ${team ? '팀 정보 고치기' : '플랜 다시 고르기'}</a>
      <h2>결제 내용을 확인해 주세요</h2>
      <p class="sub">카드를 등록하면 오늘 첫 결제가 되고, 이후 매월 ${day}일에 같은 카드로 자동 결제돼요.</p>
      <div class="kv"><span>상품</span><span><b>${p.name}</b>${team ? ` · ${esc(S.team.name)}` : ''}</span></div>
      ${team ? `<div class="kv"><span>시트</span><span class="row" style="gap:12px">${stepper(p.seats, 'seats')}<span class="small">× ${won(seatPay)} (VAT 포함)</span></span></div>
      ${p.seats >= SEAT.max ? `<div class="ent-hint light">31인 이상은 <a href="#/enterprise" data-act="go-ent">엔터프라이즈 문의</a>로 별도 계약을 맺어요.</div>` : ''}
      <div class="kv"><span>결제하는 어드민</span><span>${esc(S.user.email)} · 이 카드가 팀의 결제수단이 돼요</span></div>` : ''}
      <div class="kv"><span>구독 크레딧</span><span>${p.credits ? `<b>매월 ${fmt(p.credits)}C</b>${team ? ` (시트당 ${fmt(SEAT.credits)}C · 팀 공용)` : ''}<br><span class="small muted">${ymd(lastDay)}(다음 결제일 전날)까지 유효 · 이월 없음</span>` : '없음 · 충전은 별도'}</span></div>
      ${team ? `<div class="kv"><span>스토리지</span><span>${p.seats * SEAT.storageGb}GB (구성원마다 ${SEAT.storageGb}GB)</span></div>` : ''}
      <div class="kv"><span>결제일</span><span>매월 ${day}일 · 오늘 ${ymd(now)} 첫 결제, 다음 결제 ${ymd(next)}${day >= 29 ? '<br><span class="small muted">해당 날짜가 없는 달은 그 달의 말일에 결제해요</span>' : ''}</span></div>

      <div class="know mt16">
        <div class="know-t">결제 전에 꼭 확인해 주세요</div>
        <ul>
          <li><b>구독 크레딧은 다음 결제일 전날까지 쓸 수 있고, 남아도 다음 달로 넘어가지 않아요.</b></li>
          <li><b>결제일부터 7일 안에는 청약철회를 신청할 수 있고, 7일이 지나면 구독 요금은 환불되지 않아요.</b> 청약철회를 하면 이미 쓴 크레딧과 지난 일수의 시트 이용료를 빼고 환불하고, 팀 구독은 종료돼요.</li>
          <li><b>시트를 줄이면 다음 결제일부터 적용되고, 이번 달 요금의 차액은 환불되지 않아요.</b></li>
          <li>시트를 추가하면 남은 일수만큼의 요금을 추가하는 시점에 바로 결제하고, 다음 결제일부터 월 결제금액이 바뀌어요.</li>
          <li>해지는 설정 › 결제 관리 › 구독 해지에서 언제든 할 수 있고, 결제한 기간이 끝날 때까지 그대로 이용해요.</li>
        </ul>
      </div>
      <div class="mt16">${memo(`<b>UX-02 · 반영 (12/8)</b> 왼쪽은 주문 내용과 확인 사항, 오른쪽은 금액·성년 확인·동의·결제 버튼이에요. 오른쪽은 스크롤해도 따라와서 버튼이 항상 보여요. 좁은 화면에서는 한 줄로 쌓여요.<br>
        <b>결제-01 · 08 · 미결</b> 성년 확인의 기본을 <b>체크 한 줄("만 19세 이상이에요")</b>로 바꿨어요. 휴대폰 본인인증은 조사한 타사 8곳에 없는 단계라 결제 직전 이탈이 가장 클 곳이에요. 약관 제5조 ③은 지금 휴대폰 본인인증을 적고 있어서, 체크로 바꾸려면 조항을 고쳐야 해요(정책·법무). 위 검토 스위치로 두 방식을 비교할 수 있어요.<br>
        <b>결제-11 · 미결</b> 필수 동의를 3개에서 2개로 줄였어요. "자동 결제 동의"와 "매월 자동 갱신"을 한 문장으로 합쳤어요. 토스 이용계약(자동결제 약관 동의)과 전자상거래법상 따로 받아야 하는지 토스·법무 확인이 필요해요.<br>
        <b>확인 사항 5줄은 줄이지 않았어요.</b> 정책 제2조 ④가 금액 산정 기준, 시트 변경 과금 방식, 자동결제, 크레딧 유효기간, 청약철회·환불 규정을 결제 화면에서 확인할 수 있게 하라고 정해서예요. 굵은 3줄은 약관의 중요 조항이에요 (정책 제7조 ①, 제10조 ①, 제5조 ②).<br>
        <b>결제-02 · 05 · 06 · 07 · 09 · 반영</b> 해지 경로, 크레딧 유효 날짜, 말일 결제 안내(결제일 29~31일일 때), 시트 추가 즉시 결제 안내, 결제하는 어드민 줄은 그대로예요.<br>
        <b>결제-03 · 미결</b> 동의 항목은 「유료서비스·환불 정책」 한 문서 기준이에요.<br>
        <b>코드</b> 지금 결제 화면은 동의 항목 하나, 가격 한 줄(VAT 포함)이고 환불 정책 링크가 없어요.`)}</div>
    </div>

    <aside class="co-side">
      <div class="co-sum">
        <div class="co-sum-t">오늘 결제</div>
        <div class="co-line"><span>${p.name}${team ? ` ${p.seats}시트 × ${won(seatPay)}` : ''}</span><span>${won(p.price)}</span></div>
        ${team ? `<div class="co-line sm"><span>공급가 ${won(p.supply)} + 부가세 ${won(p.price - p.supply)}</span></div>` : ''}
        <div class="co-total"><span>합계 (VAT 포함)</span><b>${won(p.price)}</b></div>
        <p class="co-next">다음 결제 ${ymd(next)} · 매월 ${won(p.price)} 자동 결제</p>
      </div>

      <div class="co-switch"><b>검토 스위치</b> 성년 확인 <span class="sg"><button class="${phone ? '' : 'on'}" data-act="adult-mode" data-v="check">체크로 확인</button><button class="${phone ? 'on' : ''}" data-act="adult-mode" data-v="phone">휴대폰 본인인증</button></span></div>
      ${phone ? `<div class="co-step ${S.adult ? 'ok' : ''}">
        <div class="co-step-t"><i>1</i> 성년 확인</div>
        ${S.adult ? '<span class="badge b-g">휴대폰 본인인증 완료</span>' : `<button class="btn btn-dark btn-block" data-act="adult">휴대폰 본인인증 (시뮬레이션)</button><p class="small muted">결제는 만 19세 이상 어드민만 할 수 있어요.</p>`}
      </div>` : ''}

      <div class="co-step">
        <div class="co-step-t">${phone ? '<i>2</i> ' : ''}동의</div>
        <div class="consent">
          <label class="chk all"><input type="checkbox" id="c-all" data-act="consent-all"> 아래 내용에 모두 동의</label>
          ${phone ? '' : '<label class="chk"><input type="checkbox" class="c-req"><span><span class="req">[필수]</span> 만 19세 이상이에요</span></label>'}
          <label class="chk"><input type="checkbox" class="c-req"><span><span class="req">[필수]</span> 주문 내용과 확인 사항을 읽었고, 해지하기 전까지 매월 ${won(p.price)}(VAT 포함)이 등록 카드로 자동 결제되는 데 동의해요</span></label>
          <label class="chk"><input type="checkbox" class="c-req"><span><span class="req">[필수]</span> 유료서비스·환불 정책에 동의해요</span><a href="#/refund" target="_blank">보기</a></label>
        </div>
      </div>

      <div class="err co-err">${e.consent || ''}</div>
      <button class="btn btn-grad btn-block ${!phone || S.adult ? '' : 'wait'}" data-act="open-billing">카드 등록하고 ${won(p.price)} 결제</button>
      <p class="renew">결제하면 오늘 ${p.credits ? `${fmt(p.credits)}C가 바로 들어와요. ` : ''}결제 내용과 환불 규정은 결제 후 이메일로도 보내 드려요.</p>
    </aside>
    </div>
  </div></div>`;
}

/* ───────── 6. 카드 등록 (빌링 결제창, 모의) ───────── */
function mBilling() {
  const p = plan();
  const st = UI.modal.step;
  const e = UI.errs;
  let body = '';
  if (st === 1) {
    body = `<h3>카드 정보를<br>입력해 주세요</h3><p class="muted small">TabTo · ${p.name}${p.seats ? ` ${p.seats}시트` : ''} · 매월 ${won(p.price)} (VAT 포함)</p>
      <div class="row mt16 small"><label class="row" style="gap:6px"><input type="radio" name="ctype" value="p" checked data-act="ctype"> 개인 카드</label><label class="row" style="gap:6px"><input type="radio" name="ctype" value="c" data-act="ctype"> 법인 카드</label></div>
      <div class="field mt16"><label>카드 번호</label><div class="card4">${[1, 2, 3, 4].map((i) => `<input class="inp cn" inputmode="numeric" maxlength="4" placeholder="0000" ${i === 4 ? 'id="cn4"' : ''}>`).join('')}</div></div>
      <div class="field"><label>유효기간</label><input class="inp" id="exp" placeholder="MM/YY" maxlength="5" style="max-width:140px"></div>
      <div class="field"><label id="idlab">생년월일 6자리</label><input class="inp" id="idn" inputmode="numeric" maxlength="10" placeholder="YYMMDD"></div>
      <label class="chk small"><input type="checkbox" id="pg-agree"> [필수] 결제대행 서비스 이용약관 · 정기결제 동의</label>
      <div class="err">${e.card || ''}</div>
      <button class="pg-btn mt16" data-act="bill-1">다음</button>
      <button class="pg-demo" data-act="bill-demo" data-s="1">입력 없이 다음으로 (시뮬레이션)</button>`;
  } else if (st === 2) {
    body = `<h3>본인 정보를<br>입력해 주세요</h3><p class="muted small">카드 소유자 확인을 위해 필요해요.</p>
      <div class="field mt16"><label>이름</label><input class="inp" id="nm" value="${esc(S.user?.name || '')}"></div>
      <div class="field"><label>휴대폰 번호</label><div class="row"><input class="inp" id="ph" inputmode="numeric" placeholder="01012345678"><button class="pg-btn gray" style="width:140px;height:46px;font-size:14px" data-act="send-code">인증번호 받기</button></div></div>
      <div class="field"><label>인증번호</label><input class="inp" id="code" inputmode="numeric" maxlength="6" placeholder="6자리 (아무 숫자)"></div>
      <div class="err">${e.auth || ''}</div>
      <button class="pg-btn mt8" data-act="bill-2">카드 등록하고 결제하기</button>
      <button class="pg-demo" data-act="bill-demo" data-s="2">입력 없이 결제 완료로 (시뮬레이션)</button>`;
  } else if (st === 3) {
    body = `<h3>처리 중이에요</h3><p class="muted small">카드 등록 → 빌링키 발급 → 첫 결제</p><div class="spin"></div>`;
  } else {
    body = `<h3>카드가 등록됐어요</h3><p class="muted small">첫 결제 ${won(p.price)}가 완료됐어요. 다음 결제일은 ${ymd(addMonths(new Date(), 1))}이에요.</p>
      <button class="pg-btn mt24" data-act="bill-done">확인</button>`;
  }
  return `<div class="overlay"><div class="pg"><div class="pg-h"><b>토스페이먼츠 · 정기결제</b><button class="x" data-act="close-modal" aria-label="닫기">×</button></div>
    <div class="pg-b">${body}</div><div class="pg-mock">프로토타입용 모의 결제창 · 실제 결제가 일어나지 않으며, 실제 토스 화면과 다를 수 있어요</div></div></div>`;
}

function completeSub() {
  const p = plan();
  const now = new Date();
  const next = addMonths(now, 1);
  S.sub = { plan: p.id, start: now, periodStart: now, next, last4: UI.last4 || '1234', ctype: UI.ctype || 'p', cancel: false, seats: p.id === 'team' ? p.seats : null, pendingSeats: null };
  S.active = true;
  if (p.id === 'team' && !S.members.length) S.members = [{ email: S.user?.email || 'owner@studio.kr', role: '어드민 (나)' }];
  S.grants = S.grants.filter((g) => g.src !== 'trial');
  if (p.credits) S.grants.push({ id: 'g' + Date.now(), src: 'sub', label: p.id === 'team' ? `Team 월 지급 · ${p.seats}시트` : `${p.name} 월 지급`, amount: p.credits, left: p.credits, at: now, exp: next });
  S.orders.unshift({ at: now, kind: '구독', name: p.name, amount: p.price, method: `${UI.ctype === 'c' ? '법인' : '개인'}카드 ****${UI.last4 || '1234'} (빌링)`, mid: '빌링 MID' });
  save();
}

function vSubscribed() {
  const p = plan();
  if (!S.sub || S.sub.trial || !p) { setTimeout(() => go('pricing')); return ''; }
  const lastDay = addDays(S.sub.next, -1);
  const withdrawBy = addDays(S.sub.start, 7);
  return `<section class="sec narrow">
    <span class="badge b-g">결제 완료</span>
    <h1 class="h2 mt16">${p.name} 구독이 시작됐어요</h1>
    <p class="lead">${isTeam() ? `이번 달 구독 크레딧 ${fmt(p.credits)}C가 팀에 들어왔어요. 바로 제작을 시작하고 구성원을 초대하세요.` : '이번 달 크레딧이 들어왔어요. 바로 제작을 시작할 수 있어요.'}</p>
    <div class="panel mt24">
      <div class="kv"><span>상품</span><span>${p.name}${isTeam() ? ` · ${esc(S.team?.name || '')} · ${p.seats}시트` : ''}</span></div>
      <div class="kv"><span>결제 금액 (VAT 포함)</span><span><b>${won(p.price)}</b>${isTeam() ? ` <span class="small muted">(공급가 ${won(p.supply)} + 부가세 ${won(p.price - p.supply)})</span>` : ''}</span></div>
      <div class="kv"><span>결제 카드</span><span>${S.sub.ctype === 'c' ? '법인' : '개인'}카드 ****${esc(S.sub.last4)}</span></div>
      <div class="kv"><span>다음 결제일</span><span>${ymd(S.sub.next)} · ${won(p.price)}</span></div>
      <div class="kv"><span>구독 크레딧</span><span>${p.credits ? `<b>${fmt(p.credits)}C</b> · ${ymd(lastDay)}까지 유효 (이월 없음)` : '없음 (충전 필요)'}</span></div>
      <div class="kv"><span>청약철회</span><span>${ymd(withdrawBy)}까지 · 설정 › 결제 관리 › 결제 내역</span></div>
      <div class="kv"><span>구독 해지</span><span>설정 › 결제 관리 › 구독 해지</span></div>
    </div>
    <p class="small muted mt16">결제 내용과 환불 규정을 ${esc(S.user?.email || '가입 이메일')}로도 보냈어요.</p>
    <div class="row mt24" style="flex-wrap:wrap">
      ${isTeam() ? '<button class="btn btn-o" data-go="workspace">제작 시작하기</button><button class="btn btn-g" data-go="seats">구성원 초대 · 시트 관리</button>' : '<button class="btn btn-o" data-go="credits">제작 시작하기</button><button class="btn btn-g" data-go="charge">추가 충전</button>'}
    </div>
    <div class="mt24">${memo(`<b>결제-05 · 반영</b> 크레딧 유효 기한을 다음 결제일 전날 날짜로 적었어요.<br>
      <b>정책 제2조 ④</b> 결제 완료 후에도 과금 방식과 환불 규정을 이메일 등으로 알려야 해서 이메일 발송 문구를 넣었어요. 메일 본문은 따로 만들어야 해요.<br>
      <b>청약철회·해지 줄</b>은 정책 제9조 ①(결제일부터 7일), 제8조 ①, 제12조 ①의 경로를 결제 직후에 한 번 더 보여 주는 자리예요.<br>
      <b>코드</b> 카드 등록 → 빌링키 발급 → 첫 결제는 지금 코드 흐름을 거의 그대로 쓸 수 있어요. 구독 직후 충전 결제로 보내지 않고, 충전은 크레딧이 모자랄 때만 안내해요.`)}</div>
  </section>`;
}

/* ───────── 7. 크레딧 충전 (단건 결제창) ───────── */
function payCheck(amount) {
  const c = S.charge;
  let src, key, label, auth;
  /* 결제-10 가정: 구독에 등록한 카드(빌링키)로 충전을 바로 결제 — 카드사 선택·환금성 한도 확인 없음 */
  if (c.method === 'saved' && S.sub) return { ok: true, reason: '', auth: '추가 인증 없음', label: `등록 카드 ****${S.sub.last4}`, key: 'saved', used: 0, src: {} };
  if (c.method === 'card') { src = CARDS.find((x) => x.n === c.issuer); key = 'card:' + src.n; label = `${src.n}카드`; auth = src.auth(amount); }
  else if (c.method === 'easy') { src = EASY.find((x) => x.k === c.easy); key = 'easy:' + src.k; label = `${src.n} 머니`; auth = src.auth; }
  else { src = BANKS.find((x) => x.k === c.bank); key = 'bank:' + src.k; label = src.n; auth = src.auth; }
  const used = S.used[key] || 0;
  let ok = true, reason = '';
  if (src.per && amount > src.per) { ok = false; reason = `1회 한도 ${won(src.per)} 초과`; }
  else if (src.mon && used + amount > src.mon) { ok = false; reason = `누적 한도 ${won(src.mon)} 초과 (이번 달 사용 ${won(used)})`; }
  return { ok, reason, auth, label, key, used, src };
}

/* 팀 충전 금액: 프리셋 5개 + 직접 정하기(드래그바, 5만~100만 · 1만 원 단위). 보너스 미정 → 1원 = 1C */
const AMT = { min: 50000, max: 1000000, step: 10000, def: 100000 };
const QUICK_SUPPLY = Math.floor(BANKS.find((b) => b.k === 'quick').per / 1.1 / AMT.step) * AMT.step; // VAT 포함 30만 원 이하가 되는 가장 큰 공급가
function chargeItem() {
  if (isTeam()) {
    const s = Math.max(CH.min, Math.min(CH.max, Math.round((S.charge.amt || AMT.def) / CH.step) * CH.step)); // 정책 제6조: 1,000C 단위
    return { supply: s, pay: Math.round(s * 1.1), credits: s, bonus: null };
  }
  const packs = PACKS[S.persona];
  if (S.charge.pack >= packs.length) S.charge.pack = 0;
  return packs[S.charge.pack];
}
const cardsOkNow = (pay) => CARDS.filter((x) => (!x.per || pay <= x.per) && (!x.mon || (S.used['card:' + x.n] || 0) + pay <= x.mon)).length;
const pct = (v) => ((v - AMT.min) / (AMT.max - AMT.min)) * 100;

function chStatus(chk) {
  return chk.ok
    ? `<div class="check-line ok">✓ <span>${chk.label}로 결제할 수 있어요 · 인증: ${esc(chk.auth)}</span></div>`
    : `<div class="check-line no">✕ <span>${chk.label}로는 결제가 거절될 수 있어요 · ${chk.reason}</span></div>`;
}
function chLive(k) {
  const quickOk = k.pay <= BANKS.find((b) => b.k === 'quick').per;
  return `<div class="live-grid">
    <div><span>결제액 (VAT 포함)</span><b>${won(k.pay)}</b></div>
    <div><span>지급 크레딧</span><b>${fmt(k.credits)}C</b></div>
    <div><span>카드 결제 가능</span><b>${cardsOkNow(k.pay)} / ${CARDS.length}곳</b></div>
    <div><span>퀵계좌이체</span><b class="${quickOk ? '' : 'no'}">${quickOk ? '가능' : '불가 · 뱅크페이로'}</b></div>
  </div>
  <div class="tiny dim mt8">예상 생성량 · ${costed().map((m) => `${esc(m.n)} (${esc(m.unit)}) 최대 <b>${fmt(Math.floor(k.credits / m.c))}개</b>`).join(' · ')}${MODELS.length > costed().length ? ` · 그 밖의 11월 상위 모델 ${MODELS.length - costed().length}개는 단가 확인 중` : ''}<br>ⓘ 참고용 추정치예요. 실제 차감량은 모델 단가·환율·옵션에 따라 달라질 수 있어요.</div>
  ${k.supply >= AMT.max ? '<div class="ent-hint mt8">100만 원 넘게 필요하면 <a href="#/enterprise" data-act="go-ent">견적 문의</a>로 세금계산서 결제해요.</div>' : ''}`;
}
function chSummary(k, chk) {
  return `<div class="h3">결제 요약</div>
    <div class="kv"><span>지급 크레딧</span><span>${fmt(k.credits)}C${k.bonus ? ` (보너스 ${k.bonus}% 포함)` : k.bonus == null && isTeam() ? ' <span class="tiny dim">· 보너스 미정</span>' : ''}</span></div>
    <div class="kv"><span>공급가</span><span>${won(k.supply)}</span></div>
    <div class="kv"><span>부가세</span><span>${won(k.pay - k.supply)}</span></div>
    <div class="kv"><span>유효기간</span><span>${ymd(addMonths(new Date(), 6))}까지</span></div>
    <div class="kv"><span>결제 수단</span><span>${chk.label}</span></div>
    <div class="kv"><span>결제 금액</span><span class="total">${won(k.pay)}</span></div>`;
}
function chCards(k) {
  const rows = CARDS.map((x) => {
    const u = S.used['card:' + x.n] || 0;
    const ok = (!x.per || k.pay <= x.per) && (!x.mon || u + k.pay <= x.mon);
    return `<tr><td>${x.n}</td><td>${x.per ? won(x.per) : '–'}</td><td>${x.mon ? won(x.mon) : '–'}${x.note ? ` · ${x.note}` : ''}</td><td class="r">${u ? won(u) : '–'}</td><td class="r">${ok ? '<span class="badge b-g">가능</span>' : '<span class="badge b-r">불가</span>'}</td></tr>`;
  }).join('');
  return `<div class="between" style="flex-wrap:wrap"><div class="h3">카드사별 한도 (${won(k.pay)} 기준)</div><span class="badge b-n">${cardsOkNow(k.pay)} / 9곳 가능</span></div>
    <p class="small muted" style="margin:4px 0 12px">토스페이먼츠 안내 기준 · 실제 승인 여부는 카드사 운영 기준에 따라 달라질 수 있어요. 결제를 반복하면 누적 한도가 반영돼요.</p>
    <div class="scroll-x"><table class="tbl"><thead><tr><th>카드사</th><th>건당 한도</th><th>월 누적 한도</th><th class="r">이번 달 사용</th><th class="r">결제</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
/* 드래그 중에는 화면 전체를 다시 그리지 않고 값이 바뀌는 곳만 고친다 (그래야 드래그가 끊기지 않음) */
function updateChargeLive() {
  const k = chargeItem(), chk = payCheck(k.pay);
  const set = (id, html) => { const el = document.getElementById(id); if (el) el.innerHTML = html; };
  set('amt-val', won(k.supply));
  set('amt-live', chLive(k));
  set('ch-status', chStatus(chk));
  set('ch-sum', chSummary(k, chk));
  set('ch-cards', chCards(k));
  const btn = document.querySelector('[data-act="open-pay"]'); if (btn) btn.textContent = `${won(k.pay)} 결제하기`;
  document.querySelectorAll('[data-act="amt"]').forEach((b) => b.classList.toggle('on', +b.dataset.v === k.supply));
  const r = document.getElementById('amt-range'); if (r) r.style.setProperty('--p', pct(k.supply) + '%');
}

function vChargeOld() {
  if (!S.user) { setTimeout(() => go('signup')); return ''; }
  const p = plan();
  if (S.sub?.trial || p?.id === 'free') return `<section class="sec narrow"><h1 class="h2">체험 중에는 충전할 수 없어요</h1><p class="lead">Free Trial은 별도 충전을 허용하지 않아요. Basic 또는 Plus를 구독하면 충전할 수 있어요.</p><button class="btn btn-o mt24" data-go="pricing">플랜 보기</button></section>`;
  if (!S.sub) return `<section class="sec narrow"><h1 class="h2">구독 중에만 충전할 수 있어요</h1><p class="lead">${isTeam() ? '팀 플랜을 먼저 구독해 주세요.' : 'Basic 또는 Plus를 먼저 구독해 주세요.'}</p><button class="btn btn-o mt24" data-go="pricing">플랜 보기</button></section>`;

  const c = S.charge;
  const k = chargeItem();
  const chk = payCheck(k.pay);

  let amountBlock;
  if (isTeam()) {
    const presets = PACKS.t.map((x) => x.supply);
    amountBlock = `<div class="chips presets">${presets.map((v) => `<button class="chip ${v === k.supply ? 'on' : ''}" data-act="amt" data-v="${v}">${fmt(v / 10000)}만 원</button>`).join('')}</div>
      <div class="amt-slider mt16">
        <div class="between"><span class="small muted">직접 정하기 · 1만 원 단위</span><b id="amt-val" class="amt-val">${won(k.supply)}</b></div>
        <div class="range-wrap">
          <div class="marks"><div class="quick-zone" style="left:${pct(QUICK_SUPPLY + AMT.step)}%"><span>여기부터 퀵계좌이체 불가</span></div></div>
          <input type="range" id="amt-range" min="${AMT.min}" max="${AMT.max}" step="${AMT.step}" value="${k.supply}" style="--p:${pct(k.supply)}%" aria-label="충전 금액">
          <div class="ticks">${presets.map((v) => `<i style="left:${pct(v)}%"><b></b>${fmt(v / 10000)}만</i>`).join('')}</div>
        </div>
        <div id="amt-live" class="mt16">${chLive(k)}</div>
      </div>`;
  } else {
    const packs = PACKS[S.persona];
    amountBlock = `<div class="opts">${packs.map((x, i) => `<button class="opt ${i === c.pack ? 'on' : ''}" data-act="pack" data-i="${i}">
      <span><b>${fmt(x.credits)}C</b>${x.bonus ? ` <span class="badge b-os">+${x.bonus}%</span>` : ''}<div class="s">공급가 ${won(x.supply)} + VAT</div></span><span>${won(x.pay)}</span></button>`).join('')}</div>
      <div class="tiny mt8" style="color:var(--amber)">개인 충전 금액은 예시예요. 최소 금액과 단위는 미정이에요.</div>`;
  }

  const methods = [['card', '신용 · 체크카드', '수수료 3.4% · 카드사별 한도'], ['easy', '간편결제', '토스페이 · 카카오페이 · 네이버페이 · 페이코'], ['bank', '계좌이체', '퀵계좌이체 · 뱅크페이 · 수수료 1.8%']];
  const mOpts = methods.map(([v, n, s]) => `<button class="opt ${c.method === v ? 'on' : ''}" data-act="method" data-v="${v}"><span>${n}<div class="s">${s}</div></span></button>`).join('')
    + '<button class="opt off" disabled><span>가상계좌<div class="s">환금성 상품은 사용할 수 없어요</div></span></button>';

  let sub = '';
  if (c.method === 'card') sub = `<div class="chips">${CARDS.map((x) => `<button class="chip ${c.issuer === x.n ? 'on' : ''}" data-act="issuer" data-v="${x.n}">${x.n}</button>`).join('')}</div>
      <div class="tiny dim mt8">법인카드·사업비 전용 카드도 같은 한도가 적용돼요.</div>`;
  else if (c.method === 'easy') sub = `<div class="chips">${EASY.map((x) => `<button class="chip ${c.easy === x.k ? 'on' : ''}" data-act="easy" data-v="${x.k}">${x.n}</button>`).join('')}</div>
      <div class="tiny dim mt8">${chk.src.lim} · 간편결제에 등록한 카드로 결제하면 해당 카드사 한도가 똑같이 적용돼요.</div>`;
  else sub = `<div class="chips">${BANKS.map((x) => `<button class="chip ${c.bank === x.k ? 'on' : ''}" data-act="bank" data-v="${x.k}">${x.n}</button>`).join('')}</div>
      <div class="tiny dim mt8">${chk.src.lim}</div>`;

  return `<section class="sec wrap">
    <div class="eyebrow">CREDITS</div>
    <h1 class="h2 mt8">${isTeam() ? `${esc(S.team?.name || '팀')} 크레딧 충전` : '크레딧 추가 충전'}</h1>
    <p class="lead">충전한 크레딧은 6개월 동안 쓸 수 있어요. 현재 잔액 ${fmt(balance())}C${isTeam() ? ' · 매월 포함 크레딧이 먼저 차감돼요' : ''}</p>
    <p class="tiny" style="color:var(--amber);margin:4px 0 0">유효기간 6개월은 경영관리본부 승인 전 검토안이에요 (사업계획 1-7).</p>
    <div class="grid mt32" style="grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr));align-items:start">
      <div class="grid" style="gap:28px">
        <div><div class="small muted" style="margin-bottom:10px">1. 충전 금액</div>${amountBlock}</div>
        <div><div class="small muted" style="margin-bottom:10px">2. 결제 수단</div><div class="opts">${mOpts}</div></div>
        <div><div class="small muted" style="margin-bottom:10px">3. ${c.method === 'card' ? '카드사' : c.method === 'easy' ? '간편결제' : '이체 방식'}</div>${sub}<div class="mt16" id="ch-status">${chStatus(chk)}</div></div>
      </div>
      <div class="panel" style="position:sticky;top:84px">
        <div id="ch-sum">${chSummary(k, chk)}</div>
        <label class="row small mt16" style="align-items:flex-start;gap:8px;cursor:pointer"><input type="checkbox" id="ch-agree" style="accent-color:var(--orange);margin-top:4px"> <span class="muted">[필수] 충전 크레딧의 유효기간(6개월)과 <a href="#/refund" target="_blank">환불 정책</a>을 확인했어요</span></label>
        <div class="err" id="ch-err"></div>
        <button class="btn btn-o btn-block mt8" data-act="open-pay">${won(k.pay)} 결제하기</button>
      </div>
    </div>
    <div class="panel mt32" id="ch-cards">${chCards(k)}</div>
    <div class="mt16">${memo(`${isTeam() ? '<b>11/30 직접 정하기 추가</b> — 프리셋 5개(5만·10만·30만·50만·100만 원) + 드래그바(5만~100만 원, 1만 원 단위). 보너스 미정이라 1원 = 1C. 금액을 움직이면 결제 가능한 카드 수 · 퀵계좌이체 가능 여부 · 대략 생성량이 바로 바뀌어요. 토스 단건 결제는 금액을 자유롭게 보낼 수 있어서 결제 쪽 제약은 없어요.<br>' : ''}환금성 MID · 단건 결제 · M+4 월 정산 · 정산 한도 월 5,000만 원. <b>지금 코드</b>는 크레딧 팩을 등록 카드(빌링키)로 결제해요. 토스 조건상 충전은 이 단건 결제창으로 옮겨야 하고, 토스 키도 MID별로 두 벌이 필요해요.<br>사업계획 1-7: 6개월은 고객 혜택으로 제안하되 <b>경영관리·회계·법무·PG 검토 전에는 확정 정책으로 외부 공지하지 않아요.</b>`)}</div>
  </section>`;
}

function mPay() {
  const k = chargeItem();
  const chk = payCheck(k.pay);
  const st = UI.modal.step;
  let body;
  if (st === 1) {
    body = chk.ok
      ? `<h3>${chk.label}<br>인증을 진행해요</h3><p class="muted small">${won(k.pay)} · TabTo 크레딧 ${fmt(k.credits)}C</p>
         <div class="mt16" style="background:#f9fafb;border-radius:12px;padding:14px;font-size:14px"><b>필요한 인증</b><div class="muted" style="margin-top:4px">${esc(chk.auth)}</div></div>
         <button class="pg-btn mt24" data-act="pay-auth">인증 완료 (시뮬레이션)</button>`
      : `<h3>결제가<br>거절됐어요</h3><p class="muted small">${chk.label} · ${won(k.pay)}</p>
         <div class="mt16" style="background:#fff1f2;color:#be123c;border-radius:12px;padding:14px;font-size:14px">카드사 환금성 한도: ${chk.reason}</div>
         <p class="muted small mt16">다른 결제수단을 고르거나, 금액을 줄여 주세요.</p>
         <button class="pg-btn mt8" data-act="close-modal">다른 결제수단 선택</button>`;
  } else if (st === 2) {
    body = `<h3>결제 중이에요</h3><p class="muted small">승인 요청 → 결제 승인(confirm) → 크레딧 지급</p><div class="spin"></div>`;
  }
  return `<div class="overlay"><div class="pg"><div class="pg-h"><b>토스페이먼츠 · 결제</b><button class="x" data-act="close-modal" aria-label="닫기">×</button></div>
    <div class="pg-b">${body}</div><div class="pg-mock">프로토타입용 모의 결제창 · 실제 결제가 일어나지 않아요</div></div></div>`;
}

function completePay() {
  const k = chargeItem();
  const chk = payCheck(k.pay);
  const now = new Date();
  S.used[chk.key] = (S.used[chk.key] || 0) + k.pay;
  const gid = 'g' + Date.now();
  S.grants.push({ id: gid, src: 'topup', label: '크레딧 충전', amount: k.credits, left: k.credits, at: now, exp: addMonths(now, 6) });
  S.orders.unshift({ at: now, kind: '충전', name: `크레딧 ${fmt(k.credits)}C`, amount: k.pay, method: chk.label, mid: '환금성 MID', gid });
  UI.lastPay = { ...k, label: chk.label, at: now };
  save();
}

function vPaid() {
  const l = UI.lastPay;
  if (!l) { setTimeout(() => go('charge')); return ''; }
  return `<section class="sec narrow">
    <span class="badge b-g">충전 완료</span>
    <h1 class="h2 mt16">${fmt(l.credits)}C가 충전됐어요</h1>
    <p class="lead">지금 잔액은 ${fmt(balance())}C예요.</p>
    <div class="panel mt24">
      <div class="kv"><span>결제 금액</span><span>${won(l.pay)}</span></div>
      <div class="kv"><span>결제 수단</span><span>${esc(l.label)}</span></div>
      <div class="kv"><span>지급 크레딧</span><span>${fmt(l.credits)}C</span></div>
      <div class="kv"><span>유효기간</span><span>${ymd(addMonths(l.at, 6))}까지</span></div>
    </div>
    <div class="row mt24" style="flex-wrap:wrap"><button class="btn btn-o" data-go="credits">크레딧 쓰러 가기</button><button class="btn btn-g" data-go="charge">더 충전하기</button></div>
    <div class="mt24">${memo('토스 충전 심사 캡처 ⑦⑧: 결제 과정과 <b>결제 후 크레딧이 쓰이는 곳</b>까지 필요해요.')}</div>
  </section>`;
}

/* ───────── 8. 크레딧 반영과 사용처 ───────── */
/* 미정: fal·BytePlus·Higgsfield 등 외부 모델 원가를 탭토 크레딧으로 얼마에 차감할지(모델별 차감 크레딧)는 아직 정해지지 않았어요.
   그래서 에디터에서 생성 전에 정확한 차감량을 보여 줄 수 있는지도 미정 → 화면 안내에서 그 문장은 뺐어요.
   예상 생성량 — 탭토 11/1~11/30 사용량 상위 모델 (관리자 화면 기준, 많이 쓴 순)
   1회 차감 = 원가(USD) × 1,500원/USD × 마진 배율 1.3 (12/1 확정). 원가를 모르는 모델은 usd: null → 화면에 "단가 확인 필요"로 표시.
   씨댄스 2.5 720p 5초 $1.155는 탭토 실측(11/16~24). 나머지 모델 단가는 관리자 차감 설정값으로 채워야 해요. */
const MODELS = [
  { id: 'dreamina-seedance-2-5-260628', n: '씨댄스 2.5', vendor: 'BytePlus · v2v', unit: '720p · 5초', usd: 1.155 },
  { id: 'higgsfield/genjutsu/object-swap/v1.0', n: 'Genjutsu Object Swap', vendor: 'Higgsfield · v2v', unit: null, usd: null },
  { id: 'higgsfield/genjutsu/motion-transfer/v1.0', n: 'Genjutsu Motion Transfer', vendor: 'Higgsfield · v2v', unit: null, usd: null },
  { id: 'alibaba/wan-3.0-prime/reference-to-video', n: 'Wan 3.0 Prime · Reference to Video', vendor: 'fal · v2v', unit: null, usd: null },
  { id: 'higgsfield/cinema-studio/4.0', n: 'Cinema Studio 4.0', vendor: 'Higgsfield · v2v', unit: null, usd: null },
  { id: 'bytedance/seedance-2.5/reference-to-video', n: '씨댄스 2.5 · Reference to Video', vendor: 'fal · v2v', unit: null, usd: null },
  { id: 'kling/v4/video-to-video/edit', n: 'Kling V4 · Video to Video Edit', vendor: 'fal · v2v', unit: null, usd: null },
].map((m) => ({ ...m, c: m.usd == null ? null : Math.round(m.usd * 1500 * MARGIN) }));
const costed = () => MODELS.filter((m) => m.c);
const EST_NOTE = '예상 생성량은 참고용 추정치예요. 실제 차감 크레딧은 모델 단가 변동, 환율, 해상도·길이·입력 영상 길이 같은 옵션에 따라 달라질 수 있어요.';


function estimateList(credits, run) {
  return `<div class="est-list">${MODELS.map((m, i) => `<div class="est-row">
      <span class="est-rank">${i + 1}</span>
      <span class="est-name"><b>${esc(m.n)}</b><span class="tiny dim">${esc(m.vendor)}${m.unit ? ` · ${esc(m.unit)} 기준` : ''}</span></span>
      ${m.c ? `<span class="est-cost tiny dim">1회 ${fmt(m.c)}C</span><span class="est-max">최대 <b>${fmt(Math.floor(credits / m.c))}</b>개</span>`
        : '<span class="est-cost tiny dim">—</span><span class="est-max"><span class="badge b-a">단가 확인 필요</span></span>'}
      ${run ? `<button class="btn btn-g btn-sm" data-act="run" data-i="${i}" ${m.c ? '' : 'disabled'}>실행해 보기</button>` : ''}
    </div>`).join('')}</div>`;
}

function spend(cost, name) {
  if (balance() < cost) return false;
  let need = cost;
  /* 정책 제7조: 구독 → 무상 → 충전 순, 같은 종류는 만료가 빠른 것부터 */
  const rank = (g) => (g.src === 'topup' || g.src === 'contract' ? 2 : g.src === 'bonus' ? 1 : 0);
  const live = S.grants.filter((g) => g.left > 0 && !g.hold && new Date(g.exp) > new Date()).sort((a, b) => rank(a) - rank(b) || new Date(a.exp) - new Date(b.exp));
  const from = [];
  for (const g of live) { if (!need) break; const take = Math.min(g.left, need); g.left -= take; need -= take; from.push(`${g.src === 'topup' ? '충전' : g.src === 'contract' ? '계약' : g.src === 'trial' ? '체험' : g.src === 'seat' ? '시트 추가' : '구독'} ${fmt(take)}C`); }
  S.usage.unshift({ at: new Date(), name, cost, from: from.join(' + ') });
  save();
  return true;
}

function vCreditsOld() {
  if (!S.user) { setTimeout(() => go('signup')); return ''; }
  const p = plan();
  const bal = balance();
  const live = S.grants.filter((g) => new Date(g.exp) > new Date());
  const prepaid = (g) => g.src === 'topup' || g.src === 'contract';
  const subLeft = live.filter((g) => !prepaid(g)).reduce((a, g) => a + g.left, 0);
  const topLeft = live.filter(prepaid).reduce((a, g) => a + g.left, 0);
  const total = Math.max(1, subLeft + topLeft);
  const grantRows = S.grants.length ? S.grants.slice().sort((a, b) => new Date(a.exp) - new Date(b.exp)).map((g) => `<tr>
      <td>${g.src === 'topup' ? '<span class="badge b-os">충전</span>' : g.src === 'contract' ? '<span class="badge b-os">계약</span>' : g.src === 'trial' ? '<span class="badge b-a">체험</span>' : '<span class="badge b-g">포함</span>'} ${esc(g.label)}</td>
      <td>${ymd(g.at)}</td><td class="r">${fmt(g.left)} / ${fmt(g.amount)}C</td><td class="r">${ymd(g.exp)}</td></tr>`).join('')
    : '<tr><td colspan="4" class="muted">아직 크레딧이 없어요</td></tr>';
  const useRows = S.usage.length ? S.usage.map((u) => `<tr><td>${esc(u.name)}</td><td class="r">−${fmt(u.cost)}C</td><td class="muted small">${esc(u.from)}</td></tr>`).join('') : '<tr><td colspan="3" class="muted">아직 사용 내역이 없어요</td></tr>';
  const orderRows = S.orders.length ? S.orders.map((o) => `<tr><td>${ymd(o.at)}</td><td>${esc(o.kind)} · ${esc(o.name)}</td><td>${esc(o.method)}<div class="tiny dim">${o.mid}</div></td><td class="r">${won(o.amount)}</td></tr>`).join('') : '<tr><td colspan="4" class="muted">결제 내역이 없어요</td></tr>';

  return `<section class="sec wrap">
    <div class="eyebrow">${isEnt() ? esc(S.ent?.company || 'ENTERPRISE') + ' · WORKSPACE' : isTeam() ? esc(S.team?.name || 'TEAM') + ' · WORKSPACE' : 'MY WORKSPACE'}</div>
    <h1 class="h2 mt8">크레딧</h1>
    <div class="grid g3 mt24">
      <div class="panel"><div class="small muted">사용 가능</div><div class="price mt8">${fmt(bal)}<small>C</small></div>
        <div class="meter mt16"><i style="width:${(subLeft / total) * 100}%;background:var(--green)"></i><i style="width:${(topLeft / total) * 100}%;background:var(--orange)"></i></div>
        <div class="row tiny muted mt8" style="gap:16px"><span>● <span style="color:var(--green)">구독 포함·체험</span> ${fmt(subLeft)}C</span><span>● <span style="color:var(--orange-2)">충전·계약</span> ${fmt(topLeft)}C</span></div></div>
      ${isEnt() ? `<div class="panel"><div class="small muted">계약</div><div class="h3 mt8">Enterprise</div>
        <div class="small muted">${S.ent?.paid ? `선납 계약 · 세금계산서 ${esc(S.ent.taxEmail)}` : '계약 전'}</div></div>
      <div class="panel" style="display:flex;flex-direction:column;gap:8px"><div class="small muted">크레딧이 모자라면</div>
        <button class="btn btn-o" data-act="ent-again">추가 견적 요청</button>
        <div class="tiny dim">추가 구매도 견적 → 세금계산서 → 계좌이체로 진행해요</div></div>` : `
      <div class="panel"><div class="small muted">플랜</div><div class="h3 mt8">${p ? p.name : '없음'}${p?.id === 'team' && S.sub ? ` · ${p.seats}시트` : ''}</div>
        <div class="small muted">${S.sub ? (S.sub.trial ? `체험 종료 ${ymd(S.sub.next)}` : S.sub.cancel ? `${ymd(S.sub.next)}에 해지 예정` : `다음 결제 ${ymd(S.sub.next)} · ${p.id === 'team' ? `${won(seatPrice(nextSeats()).supply)} (VAT 포함 ${won(seatPrice(nextSeats()).price)})` : won(p.price)}${S.sub.pendingSeats ? ` · ${S.sub.pendingSeats}명` : ''}`) : '구독 없음'}</div>
        <div class="row mt16" style="flex-wrap:wrap;gap:8px">
        ${p?.id === 'team' && S.sub ? '<button class="btn btn-g btn-sm" data-go="seats">시트 관리</button>' : ''}
        ${S.sub && !S.sub.trial ? `<button class="btn btn-g btn-sm" data-act="cancel">${S.sub.cancel ? '해지 취소' : '구독 해지 예약'}</button>` : ''}</div></div>
      <div class="panel" style="display:flex;flex-direction:column;gap:8px"><div class="small muted">크레딧이 모자라면</div>
        <button class="btn btn-o" data-go="charge" ${S.sub?.trial ? 'disabled' : ''}>크레딧 충전</button>
        ${S.sub?.trial ? '<div class="tiny dim">체험 중에는 충전할 수 없어요</div>' : ''}</div>`}
    </div>

    ${lowBalance()}
    <div class="panel mt24">
      <div class="between" style="flex-wrap:wrap;gap:8px"><div class="h3">예상 생성량</div><span class="tiny dim">지금 잔액 ${fmt(bal)}C 기준 · 탭토 11월 사용량 상위 모델 순</span></div>
      <p class="small muted" style="margin:4px 0 12px">모델 하나만 쓴다고 했을 때 만들 수 있는 최대 개수예요. 해상도·길이를 높이면 더 많이 차감돼요. 실행하면 만료일이 빠른 크레딧부터 써요.</p>
      ${estimateList(bal, true)}
      <div class="est-note">ⓘ ${EST_NOTE}</div>
    </div>

    <div class="grid g2 mt24" style="align-items:start">
      <div class="panel"><div class="h3">보유 크레딧</div><div class="scroll-x"><table class="tbl mt8"><thead><tr><th>종류</th><th>지급일</th><th class="r">남음 / 지급</th><th class="r">만료일</th></tr></thead><tbody>${grantRows}</tbody></table></div></div>
      <div class="panel"><div class="h3">사용 내역</div><div class="scroll-x"><table class="tbl mt8"><thead><tr><th>작업</th><th class="r">크레딧</th><th>차감된 곳</th></tr></thead><tbody>${useRows}</tbody></table></div></div>
    </div>
    <div class="panel mt24"><div class="h3">결제 내역 · 영수증</div><div class="scroll-x"><table class="tbl mt8"><thead><tr><th>날짜</th><th>내용</th><th>결제 수단</th><th class="r">금액</th></tr></thead><tbody>${orderRows}</tbody></table></div></div>
    ${isEnt() ? '' : `<div class="panel mt24 bz">
      <div class="between" style="flex-wrap:wrap;gap:8px"><div class="h3">사업자 지출증빙 <span class="badge b-n">선택</span></div><span class="tiny dim">개인으로 쓰면 비워 두세요</span></div>
      <p class="small muted" style="margin:4px 0 14px">회사 비용으로 처리하려면 사업자 정보를 등록하세요. 등록한 뒤의 결제부터 적용돼요.</p>
      ${S.biz ? `<div class="kv"><span>상호</span><span>${esc(S.biz.name)}</span></div>
        <div class="kv"><span>사업자등록번호</span><span>${esc(S.biz.no)}</span></div>
        <div class="kv"><span>증빙 받을 이메일</span><span>${esc(S.biz.email)}</span></div>
        <div class="row mt16" style="gap:8px"><button class="btn btn-g btn-sm" data-act="biz-clear">등록 해제</button></div>`
      : `<div class="bz-g">
        <label><span>상호(법인명)</span><input class="inp" id="bz-name" placeholder="예: (주)스튜디오모션"></label>
        <label><span>사업자등록번호</span><input class="inp" id="bz-no" placeholder="000-00-00000" maxlength="12"></label>
        <label><span>증빙 받을 이메일</span><input class="inp" id="bz-email" type="email" placeholder="tax@example.com"></label>
      </div>
      <div class="err">${UI.errs.biz || ''}</div>
      <div class="row mt16" style="gap:8px"><button class="btn btn-o btn-sm" data-act="biz-save">등록</button><button class="btn btn-g btn-sm" data-act="biz-demo">예시로 채우기 (시뮬레이션)</button></div>`}
      <table class="tbl mt16"><thead><tr><th>결제수단</th><th>받는 증빙</th><th>사업자 정보를 등록하면</th></tr></thead><tbody>
        <tr><td>신용 · 체크카드</td><td>카드 매출전표</td><td>바뀌지 않아요. 카드 전표가 증빙이라 세금계산서를 따로 발행하지 않아요</td></tr>
        <tr><td>뱅크페이 (계좌이체)</td><td>현금영수증</td><td>사업자등록번호로 지출증빙용 현금영수증을 발행해요</td></tr>
      </tbody></table>
    </div>`}
    <div class="mt16">${memo(`<b>가입-05 · 결정(12/8)</b> 팀 플랜은 개인(프리랜서 모임 등)도 살 수 있어서 가입·결제에서 사업자 정보를 묻지 않아요. 필요한 팀만 여기서 <b>선택</b>으로 등록해요. 카드는 전표가 증빙이라 세금계산서를 따로 내지 않고, 뱅크페이는 사업자등록번호로 지출증빙 현금영수증을 내요. 이 세무 처리는 재무·토스 확인이 필요해요. <b>간편결제(카카오페이·네이버페이 등)</b>는 이전 화면에 있었지만 최종 정책(제6조)이 카드·뱅크페이만 적고 있어 뺀 상태예요. <b>약관-05 · 미결</b> 간편결제를 받으려면 정책 제6조 문구를 고쳐야 해서, 약관 문서 재수정 요청에 함께 넣어요. 문구가 바뀌면 충전·결제 화면에 다시 넣어요. 그때 카드 연결 결제는 카드 전표, 머니·포인트 결제는 현금영수증이 증빙이에요.<br>구독(포함) 크레딧은 다음 결제일에 소멸, 충전 크레딧은 6개월 유지. 차감은 <b>만료일이 빠른 크레딧부터</b> → 보통 포함 크레딧이 먼저 쓰여요. <b>지금 코드</b>는 구독 크레딧도 6개월 유지라 바꿔야 해요.<br>예시 차감량은 탭토 실측 원가 × 1,500원/USD × <b>${MARGIN}</b>이에요. 마진 배율 1.3은 12/1 확정이고, <b>지금 운영 설정은 1,500원 × 1.2</b>라서 관리자 차감 설정을 1.3으로 바꿔야 해요.<br><b>미정</b>: fal 등 외부에서 가져오는 모델의 원가를 탭토 크레딧 몇 C로 차감할지 아직 정하지 않았어요. 정해지기 전에는 생성 전에 정확한 차감량을 안내할 수 없어서, 화면에는 "참고용 추정치"로만 보여 줘요.`)}</div>
  </section>`;
}

/* 크레딧 부족 안내 — 팀 구독 중 잔액이 한 달 포함량의 20% 아래면 충전을 권한다 */
function lowBalance() {
  if (!isTeam() || !S.sub || S.sub.trial) return '';
  const monthly = curSeats() * SEAT.credits;
  const bal = balance();
  if (bal >= monthly * 0.2) return '';
  const sug = Math.max(AMT.min, Math.min(AMT.max, Math.ceil(monthly / AMT.step) * AMT.step)); // 한 달 포함량만큼
  return `<div class="panel mt24 warn-panel"><div class="between" style="flex-wrap:wrap;gap:12px">
    <div><div class="h3">크레딧이 ${Math.round((bal / monthly) * 100)}% 남았어요</div>
    <div class="small muted">남은 ${fmt(bal)}C · 다음 지급은 ${ymd(S.sub.next)} (${fmt(monthly)}C). 그 전에 모자라면 충전하거나 시트를 늘려요. 추천 금액은 한 달 포함량만큼이에요.</div></div>
    <div class="row" style="gap:8px"><button class="btn btn-o btn-sm" data-act="charge-suggest" data-v="${sug}">${fmt(sug / 10000)}만 원 충전 (추천)</button><button class="btn btn-g btn-sm" data-go="seats">시트 추가</button></div></div></div>`;
}

/* ───────── 9. 시트 관리 (팀원 초대 · 시트 추가/감소) ─────────
   추가: 남은 기간만큼 일할 결제(등록 카드 빌링키) + 크레딧도 일할 지급(다음 결제일 소멸)
   감소: 다음 결제일부터 적용, 이번 기간 환불 없음 · 현재 팀원 수 아래로는 못 줄임 */
function seatCalc(target) {
  const n = curSeats();
  const ps = new Date(S.sub.periodStart || S.sub.start), nx = new Date(S.sub.next);
  const now = addDays(ps, UI.elapsed || 0);
  const total = Math.round((nx - ps) / 864e5);
  const left = Math.max(0, Math.round((nx - now) / 864e5));
  const ratio = total ? left / total : 0;
  const add = Math.max(0, target - n);
  const addSupply = Math.round((add * SEAT.supply * ratio) / 10) * 10;
  const vat = Math.round(addSupply / 10);
  return { n, add, left, total, now, addSupply, vat, amount: addSupply + vat, credits: Math.round((add * SEAT.credits * ratio) / 100) * 100 };
}
/* 금액 표기: 공급가를 크게, VAT 포함 금액을 옆에 작게 (상품 페이지와 같은 기준) */
const supplyVat = (supply) => `${won(supply * 1.1)} <span class="tiny dim">(VAT 포함 · 공급가 ${won(supply)})</span>`; // 요금-02: VAT 포함 금액을 먼저
function seatCompare(n, target) {
  const a = seatPrice(n), b = seatPrice(target);
  const d = b.supply - a.supply;
  return `<div class="cmp-row">
      <div><span>현재</span><b>월 ${won(a.price)}</b><i>${n}시트 × ${won(SEAT.supply * 1.1)} (VAT 포함) · 공급가 ${won(a.supply)} · 매월 ${fmt(a.credits)}C</i></div>
      <div class="cmp-arrow">→</div>
      <div><span>변경 후</span><b>월 ${won(b.price)}</b><i>${target}시트 × ${won(SEAT.supply * 1.1)} (VAT 포함) · 공급가 ${won(b.supply)} · 매월 ${fmt(b.credits)}C</i></div>
    </div>
    <div class="cmp-diff ${d > 0 ? 'up' : 'down'}">월 ${won(Math.abs(d) * 1.1)} ${d > 0 ? '늘어요' : '줄어요'} <span class="tiny">(VAT 포함 · 공급가 ${won(Math.abs(d))} · 크레딧 매월 ${d > 0 ? '+' : '−'}${fmt(Math.abs(b.credits - a.credits))}C)</span></div>`;
}

function vSeats() {
  if (!isTeam() || !S.sub || S.sub.trial) { setTimeout(() => go('pricing')); return ''; }
  const n = curSeats();
  const inv = S.invites || [], reqs = S.requests || [], jc = S.joinCode || null;
  const usedSeats = S.members.length + inv.length;
  const minSeats = Math.max(SEAT.min, usedSeats);
  const target = Math.max(minSeats, Math.min(SEAT.max, UI.seatTarget ?? n));
  const c = seatCalc(target);
  const full = usedSeats >= n;
  const freeSeats = Math.max(0, n - usedSeats);
  const e = UI.errs;
  const canAdd = n < SEAT.max, c1 = seatCalc(n + 1); // 시트가 찼을 때 초대 자리에서 바로 1시트 추가

  let change = '';
  if (target > n) {
    change = `<div class="change-box">
      ${seatCompare(n, target)}
      <div class="kv"><span>오늘 추가 결제 (일할)</span><span><b>${won(c.amount)}</b> <span class="tiny dim">VAT 포함</span></span></div>
      <div class="calc-line">${c.add}명 × ${won(SEAT.supply)} × 남은 ${c.left}일/${c.total}일 = 공급가 ${won(c.addSupply)} + VAT ${won(c.vat)}</div>
      <div class="kv"><span>오늘 지급 크레딧 (일할)</span><span><b>${fmt(c.credits)}C</b></span></div>
      <div class="calc-line">${c.add}명 × ${fmt(SEAT.credits)}C × ${c.left}/${c.total} · ${ymd(S.sub.next)}에 소멸</div>
      <div class="kv"><span>변경 후 월 결제액</span><span>${supplyVat(seatPrice(target).supply)}</span></div>
      <div class="calc-line">다음 결제일 ${ymd(S.sub.next)}부터</div>
      <button class="btn btn-o btn-block mt16" data-act="seat-add">등록 카드 ****${esc(S.sub.last4)}로 ${won(c.amount)} 결제하고 ${c.add}명 추가</button>
    </div>`;
  } else if (target < n) {
    change = `<div class="change-box">
      ${seatCompare(n, target)}
      <div class="kv"><span>오늘 결제</span><span><b>없음</b></span></div>
      <div class="kv"><span>적용일</span><span>다음 결제일 ${ymd(S.sub.next)}부터</span></div>
      <div class="kv"><span>변경 후 월 결제액</span><span>${supplyVat(seatPrice(target).supply)}</span></div>
      <div class="tiny dim">이번 결제 기간(~${ymd(S.sub.next)})은 ${n}명 그대로 쓰고, 차액 환불은 없어요.</div>
      <button class="btn btn-g btn-block mt16" data-act="seat-reduce">다음 결제일부터 ${target}명으로 줄이기</button>
    </div>`;
  }

  const DEMO_USE = [12400, 8300, 15200, 2100, 6700];
  const memberRows = S.members.map((m, i) => `<tr><td>${esc(m.email)}</td><td>${i ? '구성원' : '어드민 (나)'}</td><td class="r">${fmt(i ? DEMO_USE[i % DEMO_USE.length] : S.usage.reduce((x, u) => x + u.cost, 0))}C</td><td class="r">${i ? `<button class="btn btn-g btn-sm" data-act="member-remove" data-i="${i}">내보내기</button>` : ''}</td></tr>`).join('');
  const inviteRows = inv.map((v, i) => `<div class="iv-row"><div><b>${esc(v.email)}</b><div class="tiny dim">시트 1개를 잡아 뒀어요 · ${ymd(v.at)} 보냄 · ${ymd(addDays(new Date(v.at), 7))} 만료</div></div><div class="iv-act"><button class="btn btn-g btn-sm" data-act="invite-resend" data-i="${i}">다시 보내기</button><button class="btn btn-g btn-sm" data-act="invite-cancel" data-i="${i}">취소</button><button class="btn btn-g btn-sm sim-b" data-act="invite-accept" data-i="${i}">수락함 (시뮬레이션)</button></div></div>`).join('');
  const reqRows = reqs.map((v, i) => `<tr><td>${esc(v.email)}</td><td>${ymd(v.at)}</td><td class="r" style="white-space:nowrap"><button class="btn btn-o btn-sm" data-act="req-approve" data-i="${i}">승인</button> <button class="btn btn-g btn-sm" data-act="req-reject" data-i="${i}">거절</button></td></tr>`).join('');
  const pct = (x) => (x / n) * 100;

  return `<section class="sec wrap">
    <div class="eyebrow">${esc(S.team?.name || 'TEAM')} · WORKSPACE</div>
    <h1 class="h2 mt8">구성원 · 시트 관리</h1>
    <div class="panel mt16 st-sum">
      <div class="between" style="flex-wrap:wrap;gap:8px"><div><span class="small muted">시트</span> <b class="st-n">${n}개</b></div><div class="small">구성원 <b>${S.members.length}</b> · 대기 중인 초대 <b>${inv.length}</b> · 남은 시트 <b>${freeSeats}</b></div></div>
      <div class="st-bar mt8"><i class="m" style="width:${pct(S.members.length)}%"></i><i class="v" style="width:${pct(inv.length)}%"></i></div>
      <div class="row tiny muted mt8" style="gap:16px;flex-wrap:wrap"><span><i class="dot m"></i>구성원</span><span><i class="dot v"></i>대기 중인 초대 (시트를 잡아 둠 · 7일 뒤 자동 만료)</span><span><i class="dot f"></i>남은 시트</span></div>
    </div>
    <p class="lead">매월 ${fmt(n * SEAT.credits)}C · 다음 결제 ${ymd(S.sub.next)} ${won(seatPrice(nextSeats()).price)} <span class="small muted">(VAT 포함 · 공급가 ${won(seatPrice(nextSeats()).supply)})</span></p>
    ${S.sub.pendingSeats ? `<div class="panel mt16 warn-panel"><div class="between" style="flex-wrap:wrap;gap:8px"><span class="small">다음 결제일 ${ymd(S.sub.next)}부터 <b>${S.sub.pendingSeats}시트</b>로 줄어들어요.</span><button class="btn btn-g btn-sm" data-act="seat-reduce-cancel">감소 취소</button></div></div>` : ''}
    <div class="grid g2 mt24" style="align-items:start">
      <div class="panel">
        <div class="h3">시트 변경</div>
        <div class="between mt16"><span class="small muted">변경할 시트 수</span>${stepper(target, 'seat-target')}</div>
        ${target >= SEAT.max ? '<div class="ent-hint mt8">31명 이상이면 <a href="#/enterprise" data-act="go-ent">엔터프라이즈 문의</a>로 옮겨요.</div>' : ''}
        ${minSeats > SEAT.min && target === minSeats ? `<div class="tiny dim mt8">구성원 ${S.members.length}명과 대기 중인 초대 ${inv.length}건이 있어 ${minSeats}시트 아래로는 줄일 수 없어요. 먼저 구성원을 내보내거나 초대를 취소해 주세요.</div>` : ''}
        ${change || '<div class="tiny dim mt16">+ 를 누르면 오늘 결제할 일할 금액, − 를 누르면 다음 결제일부터의 금액을 보여 줘요.</div>'}
        <div class="sim-days"><span class="tiny dim">시뮬레이션 · 이번 결제 기간이</span>${[0, 10, 20].map((d) => `<button class="${(UI.elapsed || 0) === d ? 'on' : ''}" data-act="seat-elapsed" data-v="${d}">${d}일 지남</button>`).join('')}</div>
      </div>
      <div class="panel">
        <div class="between"><div class="h3">이메일로 초대</div><span class="badge b-g">기본</span></div>
        <p class="small muted" style="margin:4px 0 12px">초대를 보내면 그 사람 몫으로 시트 하나를 잡아 둬요. 초대받은 사람은 메일의 링크로 계정을 만들면 바로 합류해요.</p>
        <div class="row" style="gap:8px"><input class="inp" id="m-email" type="email" placeholder="teammate@company.com" ${full && !canAdd ? 'disabled' : ''} style="flex:1"><button class="btn btn-o btn-sm" data-act="member-invite" ${full ? 'disabled' : ''}>초대 보내기</button></div>
        <div class="err">${e.member || ''}</div>
        ${full && canAdd ? `<div class="change-box iv-add">
          <div class="small"><b>시트가 모두 찼어요.</b> 시트 1개를 추가하면서 바로 초대할 수 있어요.</div>
          <div class="kv"><span>오늘 추가 결제 (남은 ${c1.left}/${c1.total}일)</span><span><b>${won(c1.amount)}</b> <span class="tiny dim">VAT 포함</span></span></div>
          <div class="kv"><span>오늘 지급 크레딧</span><span><b>${fmt(c1.credits)}C</b> <span class="tiny dim">${ymd(addDays(S.sub.next, -1))}까지</span></span></div>
          <div class="kv"><span>${ymd(S.sub.next)}부터 월 결제액</span><span>${supplyVat(seatPrice(n + 1).supply)}</span></div>
          <label class="row small" style="align-items:flex-start;gap:8px;cursor:pointer"><input type="checkbox" id="iv-agree" style="accent-color:var(--orange);margin-top:4px"> <span>[필수] 위 금액이 등록 카드 ****${esc(S.sub.last4)}로 바로 결제되는 데 동의해요</span></label>
          <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn btn-o btn-sm" data-act="invite-add-seat">1시트 추가하고 초대 보내기</button><button class="btn btn-g btn-sm sim-b" data-act="invite-add-seat" data-demo="1">예시 이메일로 (시뮬레이션)</button></div>
          <div class="tiny dim">대기 중인 초대를 취소해도 시트가 비어요.</div>
        </div>` : full ? `<div class="tiny mt8" style="color:var(--amber)">시트가 ${SEAT.max}개로 가득 찼어요. 더 늘리려면 엔터프라이즈 문의가 필요해요.</div>` :`<div class="row mt8" style="gap:8px;align-items:center"><span class="tiny dim">남은 시트 ${freeSeats}개</span><button class="btn btn-g btn-sm sim-b" data-act="invite-demo">예시 이메일로 초대 (시뮬레이션)</button></div>`}
        <div class="h4 mt24">대기 중인 초대 ${inv.length}건</div>
        ${inv.length ? `<div class="iv-list mt8">${inviteRows}</div>` : '<div class="tiny dim mt8">아직 보낸 초대가 없어요</div>'}
      </div>
    </div>
    <div class="panel mt24">
      <div class="between" style="flex-wrap:wrap;gap:8px"><div class="h3">구성원 ${S.members.length}명</div><span class="tiny dim">사용 크레딧은 이번 결제 기간 기준 · 어드민만 볼 수 있어요 (약관 제6조 ④)</span></div>
      <div class="scroll-x"><table class="tbl mt8"><thead><tr><th>이메일</th><th>권한</th><th class="r">사용 크레딧</th><th></th></tr></thead><tbody>${memberRows}</tbody></table></div>
      <div class="tiny dim mt8">내보낸 구성원은 그때부터 팀 크레딧과 스토리지를 쓸 수 없어요(약관 제6조 ⑥). 내보내면 시트는 비지만 결제 금액은 그대로예요. 금액을 줄이려면 위에서 시트 수를 줄여 주세요.</div>
    </div>
    <div class="panel mt24">
      <div class="between"><div class="h3">참여 코드</div><span class="badge b-n">보조</span></div>
      <p class="small muted" style="margin:4px 0 12px">이메일을 하나씩 넣기 어려울 때 코드를 공유하세요. 코드로 들어온 사람은 어드민이 승인해야 합류해요. 코드는 시트를 잡아 두지 않아요.</p>
      ${jc ? `<div class="jc-box"><code>${esc(jc.code)}</code><span class="tiny dim">${ymd(addDays(new Date(jc.at), jc.days))}까지 · 사용 ${jc.used}회</span><button class="btn btn-g btn-sm" data-act="jc-copy">복사</button><button class="btn btn-g btn-sm" data-act="jc-new">다시 발급</button><button class="btn btn-g btn-sm" data-act="jc-off">끄기</button></div>
        <div class="tiny dim mt8">다시 발급하면 이전 코드는 바로 못 쓰게 돼요.</div>`
      : `<div class="row" style="gap:8px;align-items:center;flex-wrap:wrap"><span class="small muted">유효 기간</span><span class="sg">${[7, 30].map((d) => `<button class="${(UI.jcDays || 30) === d ? 'on' : ''}" data-act="jc-days" data-v="${d}">${d}일</button>`).join('')}</span><button class="btn btn-o btn-sm" data-act="jc-new">참여 코드 발급</button></div>`}
      <div class="between mt24" style="flex-wrap:wrap;gap:8px"><div class="h4">가입 신청 ${reqs.length}건</div>${jc ? '<button class="btn btn-g btn-sm sim-b" data-act="req-demo">코드로 신청이 들어옴 (시뮬레이션)</button>' : ''}</div>
      ${reqs.length ? `<div class="scroll-x"><table class="tbl mt8"><thead><tr><th>이메일</th><th>신청일</th><th></th></tr></thead><tbody>${reqRows}</tbody></table></div>` : '<div class="tiny dim mt8">승인을 기다리는 신청이 없어요</div>'}
      <div class="err">${e.req || ''}</div>
    </div>
    <div class="mt24">${memo(`<b>합류-01 · 05 결정(12/8) 반영</b> 초대 메일이 기본이고 참여 코드는 보조예요. 초대는 시트를 잡아 두고 7일 뒤 자동 만료, 취소하면 바로 돌아와요. 그래서 “사용 중인 시트”는 구성원 + 대기 중인 초대예요. 참여 코드로 온 사람은 가입 신청 목록에서 승인·거절해요(약관 제6조 ②). 화면 구성은 실서비스 설정 › 조직의 Members · New Users(참여 코드, 유효 기간 기본 30일)를 따랐어요.<br>
      <b>12/8 UX 수정</b> 시트가 찼을 때 초대 칸에서 바로 "1시트 추가하고 초대"를 할 수 있게 했어요. 일할 요금·지급 크레딧·다음 달 결제액을 보여 주고 체크 동의를 받아요(정책 제4조). 금액은 VAT 포함을 먼저 적어요(요금-02).<br>
      <b>시트-03 · 미결</b> 시트를 줄일 때 구성원 + 대기 초대 수보다 적게는 못 줄이게 막았어요. 정책 제5조에는 이 경우가 없어요. Runway는 막지 않고 가장 늦게 들어온 사람부터 자동으로 뷰어로 내려요.<br>
      <b>시트-04 · 미결</b> 구성원을 내보내면 그 사람이 만든 프로젝트와 파일이 팀에 남는지, 누가 이어받는지 정해야 해요(약관 제6조 ⑥은 이용 불가만 적고 있어요).<br>
      <b>구성원별 사용 크레딧</b>은 약관 제6조 ④에 따라 어드민에게 보여 줘요. 숫자는 예시예요. 구성원별 한도는 두지 않았어요(크레딧-02 미결).<br>
      <b>시트 추가</b>: 남은 기간만큼 일할 결제하고 크레딧도 같은 비율로 지급해요 (다음 결제일 소멸). 등록 카드(빌링키)로 금액을 바꿔 바로 결제해야 해서 <b>토스 빌링에서 가능한지 확인</b>이 필요해요.<br><b>시트 감소</b>: 다음 결제일부터 적용, 이번 기간 환불 없음. 현재 팀원 수 아래로는 줄일 수 없어요. 두 규칙 모두 약관·환불 정책에 넣어야 해요 (법무 검토).`)}</div>
  </section>`;
}

function completeSeatAdd() {
  const target = Math.max(Math.max(SEAT.min, S.members.length), Math.min(SEAT.max, UI.seatTarget ?? curSeats()));
  const c = seatCalc(target);
  if (!c.add) return;
  const now = new Date();
  S.sub.seats = target;
  if (S.sub.pendingSeats && S.sub.pendingSeats <= target) S.sub.pendingSeats = null;
  if (c.credits) S.grants.push({ id: 'g' + Date.now(), src: 'seat', label: `시트 추가 ${c.add}명 · 일할 ${c.left}/${c.total}일`, amount: c.credits, left: c.credits, at: now, exp: S.sub.next });
  S.orders.unshift({ at: now, kind: '시트 추가', name: `${c.add}시트 (남은 ${c.left}/${c.total}일)`, amount: c.amount, method: `${S.sub.ctype === 'c' ? '법인' : '개인'}카드 ****${S.sub.last4} (빌링키)`, mid: '빌링 MID' });
  UI.seatTarget = null;
  save();
  toast(`${c.add}시트를 추가했어요 · ${fmt(c.credits)}C 지급`);
}

/* ───────── 엔터프라이즈 (PG 밖 · 현행 기업용 약관) ───────── */
function entProg(at) {
  const steps = ['enterprise', 'ent-quote', 'ent-invoice'];
  const i = steps.indexOf(at);
  return `<div class="prog">${steps.map((_, k) => `<i class="${k <= i ? 'on' : ''}"></i>`).join('')}</div>`;
}
const entQuote = (supply) => ({ supply, vat: supply / 10, pay: supply * 1.1, credits: Math.round(supply * (1 + ENT_BONUS / 100)) });

function vEntPricing() {
  const steps = [
    ['도입 문의', '회사 정보와 예상 사용량을 남겨요'],
    ['견적 확정', '금액 · 크레딧 · 유효기간 · VAT를 견적서로 확정'],
    ['청구서 · 세금계산서', '견적 확정 후 발행'],
    ['계좌이체', '발행일로부터 30일 이내 입금'],
    ['크레딧 지급', '입금 확인 후 2영업일 이내 · 6개월 사용'],
  ];
  return `
  <section class="sec wrap">
    <div class="eyebrow">PRICING</div>
    <h1 class="h1">Scale visual production<br>without limits.</h1>
    <p class="lead">전용 모델, 대규모 처리량, 맞춤 계약이 필요한 조직을 위한 계약형 상품이에요. 카드 결제 없이 견적서와 세금계산서로 진행해요.</p>
    <div class="mt24">${personaSeg()}</div>
    <div class="grid g2 mt32" style="align-items:start">
      <div class="plan hot">
        <span class="badge b-o top">계약형</span>
        <div><div class="h3">Enterprise</div><div class="small muted">선불 크레딧 · 구독 · 전용 모델 · 기술지원</div></div>
        <div class="price">별도 견적</div>
        <div class="tiny dim">예: 300만 원 선납 시 330만 크레딧 · 6개월 (현행 계약 조건 · 신규 보너스율은 협의)</div>
        <ul class="feat">
          <li>대량 크레딧 선납 (100만 원 초과)</li>
          <li>팀 · 프로젝트 · 멤버별 크레딧 한도</li>
          <li>전용 모델 · 전용 인프라 (협의)</li>
          <li>견적서 · 세금계산서 · 계좌이체</li>
          <li>사용량 내역과 7영업일 이의제기</li>
        </ul>
        <button class="btn btn-o btn-block" data-go="enterprise">도입 문의하기</button>
      </div>
      <div class="panel">
        <div class="h3">진행 순서</div>
        ${steps.map(([a, b], i) => `<div class="kv"><span>${i + 1}. ${a}</span><span class="small">${b}</span></div>`).join('')}
        <div class="h3 mt24">셀프 충전과 비교</div>
        <div class="scroll-x"><table class="tbl mt8"><thead><tr><th></th><th>팀 셀프 충전</th><th>엔터프라이즈</th></tr></thead><tbody>
          <tr><td class="muted">금액</td><td>5.5만 ~ 110만 원 (5단계)</td><td>100만 원 초과</td></tr>
          <tr><td class="muted">결제</td><td>카드 · 간편결제 · 계좌이체 (PG)</td><td>계좌이체 (세금계산서)</td></tr>
          <tr><td class="muted">보너스</td><td>미정 (협의 필요)</td><td>협의 (현행 계약 10%)</td></tr>
          <tr><td class="muted">결제 수수료</td><td>3.4% / 1.8%</td><td>없음</td></tr>
          <tr><td class="muted">카드사 한도</td><td>적용</td><td>해당 없음</td></tr>
          <tr><td class="muted">유효기간</td><td>6개월 (검토안)</td><td>6개월 (계약으로 조정 가능)</td></tr>
        </tbody></table></div>
      </div>
    </div>
    <div class="mt24">${memo(`엔터프라이즈는 <b>토스 PG를 거치지 않아요.</b> 현행 기업용 약관(견적 → 세금계산서 → 계좌이체 선납)을 그대로 써요. 300만 원을 PG로 받으면 카드 9곳 중 3곳만 가능하고 수수료 10.2만 원(카드)이 들어서 계약 경로가 유리해요.<br>사업계획 ${PLAN_VER}: 100만 원 초과 대량 구매의 <b>최종 보너스율은 미결정</b>이고, 손익은 팀 충전 전액 <b>5%</b>로 계산했어요. 현행 계약 10%를 그대로 쓰면 2027년 이익률(2.8%)이 계획보다 낮아져요.`)}</div>
  </section>`;
}

function vEnterprise() {
  const e = S.ent || {};
  const er = UI.errs;
  return `<div class="stage"><div class="paper wide">${entProg('enterprise')}
    <h2>엔터프라이즈 도입 문의</h2>
    <p class="sub">영업일 기준 1~2일 안에 담당자가 연락드리고, 견적서를 보내드려요.</p>
    <div class="grid g2" style="gap:0 16px">
      <div class="field"><label>회사명</label><input class="inp" id="e-company" placeholder="(주)스튜디오모션" value="${esc(e.company || '')}"><div class="err">${er.company || ''}</div></div>
      <div class="field"><label>사업자등록번호</label><input class="inp" id="e-biz" inputmode="numeric" placeholder="000-00-00000" value="${esc(e.biz || '')}"><div class="err">${er.biz || ''}</div></div>
      <div class="field"><label>담당자 이름</label><input class="inp" id="e-name" placeholder="홍길동" value="${esc(e.name || '')}"><div class="err">${er.name || ''}</div></div>
      <div class="field"><label>업무 이메일</label><input class="inp" id="e-email" type="email" placeholder="name@company.com" value="${esc(e.email || '')}"><div class="err">${er.email || ''}</div></div>
      <div class="field"><label>연락처</label><input class="inp" id="e-phone" placeholder="02-000-0000" value="${esc(e.phone || '')}"></div>
      <div class="field"><label>사용 인원</label><select class="inp" id="e-seats">${['31~50명', '51~100명', '100명 이상', '30명 이하 (맞춤 계약 필요)'].map((o) => `<option ${e.seats === o ? 'selected' : ''}>${o}</option>`).join('')}</select></div>
    </div>
    <div class="field"><label>예상 선납 금액 (공급가)</label>
      <div class="chips" style="margin-top:2px">${ENT_AMOUNTS.map((a, i) => `<button class="chip ${((e.amount ?? 0) === i) ? 'on' : ''}" style="background:${(e.amount ?? 0) === i ? 'var(--orange)' : '#fff'};color:${(e.amount ?? 0) === i ? '#fff' : 'var(--ink)'};border-color:var(--ink-line)" data-act="ent-amount" data-i="${i}">${a.label}</button>`).join('')}</div></div>
    <div class="field"><label>필요한 것</label><input class="inp" id="e-msg" placeholder="예: 광고 영상 제작 파이프라인, 전용 모델 검토" value="${esc(e.msg || '')}"></div>
    <div class="consent">
      <label class="chk"><input type="checkbox" class="c-req"><span><span class="req">[필수]</span> 문의 처리를 위한 개인정보 수집 및 이용</span><a href="https://tabto.ai/privacy" target="_blank" rel="noopener">보기</a></label>
      <div class="err">${er.consent || ''}</div>
    </div>
    <button class="btn btn-grad btn-block" data-act="ent-submit">문의 보내기</button>
    <button class="pg-demo" data-act="ent-demo" data-s="1">예시로 채우기 (시뮬레이션)</button>
    <div class="mt16">${memo('<b>지금 사이트</b>에도 기업 서비스 문의 페이지(tabto.ai/contact)가 있어요. 이 단계는 그 페이지를 그대로 써도 돼요.')}</div>
  </div></div>`;
}

function vEntQuote() {
  const e = S.ent;
  if (!e) { setTimeout(() => go('enterprise')); return ''; }
  const q = entQuote(ENT_AMOUNTS[e.amount ?? 0].supply);
  const er = UI.errs;
  return `<div class="stage"><div class="paper wide">${entProg('ent-quote')}
    <span class="badge b-n">담당자가 보낸 견적서</span>
    <h2 class="mt16">견적서를 확인해 주세요</h2>
    <p class="sub">${esc(e.company)} · ${esc(e.name)} 님 · 견적 유효기간 ${ymd(addDays(new Date(), 14))}까지</p>
    <div class="kv"><span>상품</span><span>TabTo Enterprise 선불 크레딧</span></div>
    <div class="kv"><span>공급가</span><span>${won(q.supply)}</span></div>
    <div class="kv"><span>부가세 (10%)</span><span>${won(q.vat)}</span></div>
    <div class="kv"><span>지급 크레딧</span><span>${fmt(q.credits)}C (보너스 ${ENT_BONUS}%)</span></div>
    <div class="kv"><span>유효기간</span><span>지급일로부터 6개월</span></div>
    <div class="kv"><span>결제 방식</span><span>계좌이체 선납 (청구서 발행일로부터 30일 이내)</span></div>
    <div class="kv"><span>청구 금액 (VAT 포함)</span><span class="total">${won(q.pay)}</span></div>
    <div class="h3 mt24" style="color:var(--ink)">세금계산서 정보</div>
    <div class="grid g2" style="gap:0 16px;margin-top:8px">
      <div class="field"><label>업태 · 종목</label><input class="inp" id="q-type" placeholder="서비스 · 영상제작" value="${esc(e.bizType || '')}"><div class="err">${er.type || ''}</div></div>
      <div class="field"><label>세금계산서 수신 이메일</label><input class="inp" id="q-tax" type="email" placeholder="tax@company.com" value="${esc(e.taxEmail || e.email || '')}"><div class="err">${er.tax || ''}</div></div>
      <div class="field"><label>관리자 계정 이메일</label><input class="inp" id="q-admin" type="email" placeholder="워크스페이스 관리자" value="${esc(e.adminEmail || e.email || '')}"><div class="err">${er.admin || ''}</div></div>
      <div class="field"><label>사업장 주소</label><input class="inp" id="q-addr" placeholder="서울시 ..." value="${esc(e.addr || '')}"></div>
    </div>
    <div class="consent">
      <label class="chk all"><input type="checkbox" id="c-all" data-act="consent-all"> 아래 내용에 모두 동의</label>
      <label class="chk"><input type="checkbox" class="c-req"><span><span class="req">[필수]</span> 기업용 서비스 이용약관</span><a href="https://tabto.ai/terms" target="_blank" rel="noopener">보기</a></label>
      <label class="chk"><input type="checkbox" class="c-req"><span><span class="req">[필수]</span> 기업용 유료서비스 및 정산 기준</span><a href="https://tabto.ai/paid-service-terms" target="_blank" rel="noopener">보기</a></label>
      <label class="chk"><input type="checkbox" class="c-req"><span><span class="req">[필수]</span> 기업용 환불 및 취소 정책</span><a href="https://tabto.ai/refund-policy" target="_blank" rel="noopener">보기</a></label>
      <div class="err">${er.consent || ''}</div>
    </div>
    <button class="btn btn-grad btn-block" data-act="ent-confirm">견적 확정하고 청구서 받기</button>
    <button class="pg-demo" data-act="ent-demo" data-s="2">예시로 채우기 (시뮬레이션)</button>
    <div class="mt16">${memo(`${e.amount ? '500만 · 1,000만 원 견적은 300만 원 조건(+10%)을 그대로 적용한 <b>예시</b>예요. ' : ''}현행 조건 “300만 원 → 330만 C”의 <b>300만 원이 공급가인지 VAT 포함인지</b> 확인이 필요해요. 여기서는 공급가로 계산했어요. 동의 항목은 지금 tabto.ai에 있는 기업용 약관 3종이에요.`)}</div>
  </div></div>`;
}

function vEntInvoice() {
  const e = S.ent;
  if (!e || !e.quoted) { setTimeout(() => go(e ? 'ent-quote' : 'enterprise')); return ''; }
  const q = entQuote(ENT_AMOUNTS[e.amount ?? 0].supply);
  const issued = new Date(e.quoted);
  if (e.paid) {
    return `<section class="sec narrow">
      <span class="badge b-g">크레딧 지급 완료</span>
      <h1 class="h2 mt16">${fmt(q.credits)}C가 지급됐어요</h1>
      <p class="lead">${esc(e.company)} 워크스페이스가 만들어졌고, 관리자 초대 메일을 ${esc(e.adminEmail)}로 보냈어요.</p>
      <div class="panel mt24">
        <div class="kv"><span>입금액</span><span>${won(q.pay)}</span></div>
        <div class="kv"><span>지급 크레딧</span><span>${fmt(q.credits)}C</span></div>
        <div class="kv"><span>유효기간</span><span>${ymd(addMonths(new Date(e.paid), 6))}까지</span></div>
        <div class="kv"><span>세금계산서</span><span>${esc(e.taxEmail)}로 발행 완료</span></div>
      </div>
      <div class="row mt24" style="flex-wrap:wrap"><button class="btn btn-o" data-go="credits">워크스페이스로</button></div>
      <div class="mt24">${memo('<b>지금 코드</b>: 최고관리자가 워크스페이스를 만들고 크레딧을 수동 지급(admin_grant)해요. 팀원 초대는 참여 코드를 써요. 이 경로는 코드 변경이 거의 필요 없어요.')}</div>
    </section>`;
  }
  return `<div class="stage"><div class="paper wide">${entProg('ent-invoice')}
    <span class="badge b-n">청구서 발행됨</span>
    <h2 class="mt16">아래 계좌로 입금해 주세요</h2>
    <p class="sub">청구서와 전자세금계산서를 ${esc(e.taxEmail)}로 보냈어요. 입금이 확인되면 2영업일 안에 크레딧이 지급돼요.</p>
    <div class="kv"><span>청구 금액</span><span class="total">${won(q.pay)}</span></div>
    <div class="kv"><span>입금 계좌</span><span>○○은행 000-000000-00-000 · (주)자이언트스텝</span></div>
    <div class="kv"><span>입금자명</span><span>${esc(e.company)}</span></div>
    <div class="kv"><span>입금 기한</span><span>${ymd(addDays(issued, 30))} (발행일로부터 30일)</span></div>
    <div class="kv"><span>지급 예정 크레딧</span><span>${fmt(q.credits)}C · 6개월</span></div>
    <button class="btn btn-grad btn-block mt24" data-act="ent-paid">입금 확인 처리 (시뮬레이션)</button>
    <p class="small muted" style="text-align:center;margin:12px 0 0">기한 안에 입금이 없으면 견적과 청구는 효력을 잃어요.</p>
    <div class="mt16">${memo('입금 계좌는 가상의 값이에요. 송금 수수료는 고객 부담 (현행 기업용 정산 기준 제6조).')}</div>
  </div></div>`;
}

function completeEnt() {
  const e = S.ent;
  const q = entQuote(ENT_AMOUNTS[e.amount ?? 0].supply);
  const now = new Date();
  e.paid = now;
  S.user = { email: e.adminEmail || e.email, name: e.name };
  S.verified = true; S.active = true;
  S.grants.push({ id: 'g' + Date.now(), src: 'contract', label: '엔터프라이즈 계약 지급', amount: q.credits, left: q.credits, at: now, exp: addMonths(now, 6) });
  S.orders.unshift({ at: now, kind: '계약', name: `선불 크레딧 ${fmt(q.credits)}C`, amount: q.pay, method: '계좌이체 (세금계산서)', mid: 'PG 미사용' });
  save();
}

/* ───────── 구성원 합류 (초대받은 사람의 첫 가입) — 합류-01~05 ───────── */
function vJoin() {
  const j = UI.join || (UI.join = { via: 'mail', st: 'form' });
  const team = S.team?.name || '스튜디오 모션랩';
  const admin = (S.sub && S.user?.email) || 'lead@studio.kr';
  const seats = (S.sub && plan()?.seats) || SEAT.def;
  const mail = j.via === 'mail';
  const seg = (act, cur, items) => `<span class="ws-seg">${items.map(([v, t]) => `<button class="${cur === v ? 'on' : ''}" data-act="${act}" data-v="${v}">${t}</button>`).join('')}</span>`;
  const ctl = `<div class="ws-ctl jn-ctl"><b>검토용 스위치</b>
      <span>들어온 길 ${seg('join-via', j.via, [['mail', '초대 메일'], ['code', '참여 코드']])}</span>
      <span>상태 ${seg('join-st', j.st, [['form', '합류 전'], ['pending', '승인 대기'], ['done', '합류 완료'], ['full', '시트가 참'], ['bad', '만료·오류']])}</span></div>`;
  const prog2 = (i) => `<ol class="prog2">${['계정', '합류'].map((g, k) => `<li class="${k < i ? 'done' : k === i ? 'on' : ''}"><i>${k < i ? '✓' : k + 1}</i>${g}</li>`).join('')}</ol>`;
  const memoBox = memo(`<b>합류-01 · 결정(12/8)</b> <b>초대 메일이 기본, 참여 코드는 보조</b>예요. 초대 메일은 어드민이 이메일을 직접 넣었으니 그 자체를 승인으로 보고 바로 합류하고, 참여 코드는 누구나 넣을 수 있으니 어드민 승인을 기다려요. 타사도 같아요: Runway·Higgsfield·Krea는 이메일 초대, Slack·Notion·잔디·채널톡은 이메일 초대에 링크를 보조로, 네이버웍스는 링크 가입에 관리자 승인을 붙일 수 있어요. 남은 일: 약관 제6조 ②에는 “가입 신청을 승인”만 있고 “초대”라는 말이 없어서 문구를 보태야 해요. 실서비스 참여 코드는 지금 승인 없이 바로 들어와서 승인 단계 개발이 필요해요.<br>
      <b>합류-02 · 결정(12/8)</b> 초대 메일의 링크로 온 사람은 메일 인증을 다시 하지 않아요(링크를 연 것이 인증). 참여 코드로 온 사람은 메일 인증을 해요.<br>
      <b>합류-03 · 미결</b> 어드민이 내 프로젝트·스토리지를 볼 수 있다는 것은 약관의 굵은 조항(제12조 ①)인데, 지금까지는 팀을 만드는 어드민에게만 보여 줬어요. 열람당하는 구성원에게 합류 전에 알리고 확인을 받는 자리가 여기예요.<br>
      <b>합류-04 · 미결</b> 실서비스는 한 계정이 한 조직에만 속해요. 이미 다른 팀에 있는 계정이 초대를 받으면 어떻게 할지 정해야 해요.<br>
      <b>합류-05 · 결정(12/8)</b> <b>초대를 보내면 그 사람 몫으로 시트 하나를 잡아 둬요.</b> 그래서 초대 메일로 온 사람은 “시트가 모두 찼어요”를 보지 않아요. 초대는 7일 뒤 자동으로 만료되고, 만료되거나 어드민이 취소하면 시트가 바로 돌아와요. 시트를 미리 사는 곳(Claude Team, GitHub Team, ElevenLabs)이 모두 이 방식이에요. 시트는 이미 결제한 것이라 초대가 자리를 잡아도 추가 요금은 없어요. “시트가 모두 찼어요”는 참여 코드로 온 사람만 봐요. 7일은 GitHub을 따른 가정이라 정책에서 확정해야 해요.<br>
      <b>구성원은 결제하지 않아요.</b> 결제·충전·시트 변경·해지는 어드민만 해요(약관 제6조 ⑤). 그래서 성년 확인(본인인증)도 구성원에게는 묻지 않아요. 가입 조건은 만 14세 이상이에요(제5조 ②).`);
  const shell = (i, body) => `<div class="stage"><div class="paper jn">${ctl}${prog2(i)}${body}<div class="mt16">${memoBox}</div></div></div>`;

  if (j.st === 'pending') return shell(1, `
    <span class="badge b-n">승인 대기</span>
    <h2 class="mt16">어드민의 승인을 기다리고 있어요</h2>
    <p class="sub">${esc(team)} 팀에 가입을 신청했어요. 어드민이 승인하면 메일로 알려 드리고, 그때부터 팀 작업공간을 쓸 수 있어요.</p>
    <div class="kv"><span>신청한 팀</span><span>${esc(team)}</span></div>
    <div class="kv"><span>어드민</span><span>${esc(admin)}</span></div>
    <div class="kv"><span>신청일</span><span>${ymd(new Date())}</span></div>
    <button class="btn btn-g btn-block mt24" data-act="join-st" data-v="form">신청 취소</button>`);
  if (j.st === 'done') return shell(2, `
    <span class="badge b-g" style="background:#dcfce7;color:#166534">합류 완료</span>
    <h2 class="mt16">${esc(team)} 팀에 합류했어요</h2>
    <p class="sub">팀 크레딧을 함께 쓰고, 내 스토리지 ${SEAT.storageGb}GB를 쓸 수 있어요. 결제와 충전은 어드민이 맡아요.</p>
    <div class="kv"><span>팀</span><span>${esc(team)} · ${seats}시트</span></div>
    <div class="kv"><span>내 권한</span><span>구성원</span></div>
    <div class="kv"><span>팀 크레딧</span><span>${fmt(seats * SEAT.credits)}C · 구성원이 함께 써요</span></div>
    <button class="btn btn-grad btn-block mt24" data-act="join-go">작업공간으로 가기</button>`);
  if (j.st === 'full') return shell(1, `
    <span class="badge b-n">합류 대기</span>
    <h2 class="mt16">시트가 모두 찼어요</h2>
    <p class="sub">${esc(team)} 팀은 ${seats}시트를 모두 쓰고 있어요(보낸 초대 포함). 어드민이 시트를 늘리면 바로 합류할 수 있어요. 어드민에게 알림을 보냈어요.</p>
    ${mail ? '<div class="note-box mt16"><b>초대 메일로 온 사람은 이 화면을 보지 않아요.</b> 초대할 때 시트를 잡아 두기 때문이에요. 참여 코드로 온 사람만 봐요.</div>' : ''}
    <div class="kv"><span>팀</span><span>${esc(team)}</span></div>
    <div class="kv"><span>어드민</span><span>${esc(admin)}</span></div>
    <div class="note-box mt16">계정은 만들어졌어요. 시트가 생기면 메일로 알려 드려요. 시트 추가는 어드민만 할 수 있어요.</div>`);
  if (j.st === 'bad') return shell(0, `
    <span class="badge b-n">확인 필요</span>
    <h2 class="mt16">${mail ? '초대가 만료됐어요' : '참여 코드를 확인해 주세요'}</h2>
    <p class="sub">${mail ? '초대 링크는 보낸 날부터 7일 동안 쓸 수 있어요. 기간이 지나 잡아 둔 시트는 팀으로 돌아갔어요. 어드민에게 다시 초대해 달라고 요청해 주세요.' : '코드가 맞지 않거나, 기한이 지났거나, 쓸 수 있는 횟수를 넘었어요. 어드민에게 새 코드를 받아 주세요.'}</p>
    <button class="btn btn-g btn-block mt24" data-act="join-st" data-v="form">다시 시도</button>`);

  return shell(0, `
    <span class="badge b-g" style="background:#ffedd5;color:#9a3412">${mail ? '초대' : '참여 코드'}</span>
    <h2 class="mt16">${esc(team)} 팀에 합류해요</h2>
    <p class="sub">${mail ? `${esc(admin)} 님이 초대했어요. 계정을 만들면 바로 팀 작업공간을 쓸 수 있어요.` : '어드민에게 받은 참여 코드로 가입을 신청해요. 어드민이 승인하면 팀 작업공간을 쓸 수 있어요.'}</p>
    <div class="kv"><span>팀</span><span>${esc(team)}</span></div>
    <div class="kv"><span>어드민</span><span>${esc(admin)}</span></div>
    <div class="kv"><span>내 시트</span><span>${mail ? `1시트 · 초대와 함께 잡아 뒀어요 (${ymd(addDays(new Date(), 7))}까지)` : '1시트 · 승인되면 배정돼요'}</span></div>
    <div class="kv"><span>요금</span><span>어드민이 결제해요 (내 결제 없음)</span></div>
    <div class="kv"><span>크레딧 · 스토리지</span><span>팀 크레딧을 함께 쓰고, 스토리지는 내 몫 ${SEAT.storageGb}GB</span></div>
    <div class="jn-know mt16">
      <div class="know-t">합류하기 전에 꼭 확인해 주세요</div>
      <ul>
        <li><b>어드민은 내가 팀에서 만든 프로젝트와 스토리지의 파일을 볼 수 있어요.</b></li>
        <li>어드민은 내가 쓴 크레딧 내역을 볼 수 있어요.</li>
        <li>어드민이 나를 팀에서 제외하면 그때부터 팀의 크레딧과 스토리지를 쓸 수 없어요.</li>
      </ul>
    </div>
    <div class="field mt16"><label>이메일</label><input class="inp" type="email" ${mail ? 'value="teammate@studio.kr" readonly' : 'placeholder="you@example.com"'}>${mail ? '<div class="hint">초대받은 이메일이에요. 바꿀 수 없어요.</div>' : ''}</div>
    ${mail ? '' : '<div class="field"><label>참여 코드</label><input class="inp" placeholder="어드민에게 받은 코드"></div>'}
    <div class="field"><label>비밀번호</label><input class="inp" type="password" placeholder="비밀번호를 만드세요"></div>
    <div class="field"><label>이름(선택)</label><input class="inp" placeholder="이름을 입력하세요"></div>
    <div class="consent mt16">
      <label class="chk all"><input type="checkbox" data-act="consent-all"> 전체 동의</label>
      <label class="chk"><input type="checkbox" class="c-req"><span><span class="req">[필수]</span> 서비스 이용약관에 동의합니다</span><a href="#/terms" target="_blank">보기</a></label>
      <label class="chk"><input type="checkbox" class="c-req"><span><span class="req">[필수]</span> 만 14세 이상입니다</span></label>
      <label class="chk"><input type="checkbox" class="c-req"><span><span class="req">[필수]</span> 개인정보 국외 이전에 동의합니다</span><a href="#/privacy" target="_blank">보기</a></label>
      <label class="chk"><input type="checkbox" class="c-req"><span><span class="req">[필수]</span> 어드민이 내 프로젝트·스토리지·크레딧 사용 내역을 볼 수 있다는 점을 확인했습니다</span></label>
      <label class="chk"><input type="checkbox"><span><span class="opt-l">[선택]</span> 마케팅 정보 수신에 동의합니다</span></label>
    </div>
    <button class="btn btn-grad btn-block" data-act="join-submit">${mail ? '계정 만들고 합류하기' : '계정 만들고 가입 신청하기'} (시뮬레이션)</button>
    <p class="renew" style="text-align:center">이미 계정이 있나요? <a href="#/login">로그인하고 합류하기</a></p>`);
}

/* ───────── 대시보드 (작업공간) — 로그인한 사람의 요금·결제 진입점 (진입-02) ───────── */
const WS_ICON = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  files: '<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  projects: '<path d="m12 2 10 5-10 5L2 7Z"/><path d="m2 12 10 5 10-5"/><path d="m2 17 10 5 10-5"/>',
  star: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1Z"/>',
  assets: '<path d="M21 8 12 3 3 8v8l9 5 9-5Z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  apps: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  gallery: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
  chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  card: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>',
};
const wsIcon = (k, s = 17) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${WS_ICON[k]}</svg>`;
function vWorkspace() {
  const d = UI.dash || (UI.dash = { who: S.sub && !S.sub.trial ? 'admin' : 'none', opt: 'all', menu: true });
  const email = S.user?.email || 'lead@studio.kr';
  const name = (S.user?.name || email.split('@')[0]);
  const real = S.sub && !S.sub.trial;
  const seats = plan()?.seats || SEAT.def;
  const credits = real ? balance() : seats * SEAT.credits;
  const total = seats * SEAT.credits;
  const next = real ? new Date(S.sub.next) : addMonths(new Date(), 1);
  const team = S.team?.name || '스튜디오 모션랩';
  const sub = d.who !== 'none';
  const admin = d.who === 'admin' || d.who === 'fail';
  const fail = d.who === 'fail';
  const on = (k) => k !== 'c';
  const pct = Math.max(0, Math.min(100, Math.round((credits / total) * 100)));
  const seg = (act, cur, items) => `<span class="ws-seg">${items.map(([v, t]) => `<button class="${cur === v ? 'on' : ''}" data-act="${act}" data-v="${v}">${t}</button>`).join('')}</span>`;
  const tag = () => '';
  const nav = (icon, label, extra = '', active = false) => `<button class="ws-nav ${active ? 'on' : ''}">${wsIcon(icon)}<span class="ws-nav-b"><span>${label}</span>${extra}</span></button>`;

  const banner = !sub
    ? `<div class="ws-banner"><div><b>팀 플랜으로 시작해 보세요</b><span>시트당 월 55,000원(VAT 포함) · 시트마다 매월 40,000C · 2시트부터</span></div><button class="ws-btn dark" data-go="pricing">요금제 보기</button></div>`
    : fail
      ? `<div class="ws-banner warn"><div><b>구독 결제에 실패했어요</b><span>${ymd(addDays(new Date(), 7))}까지 다시 결제를 시도해요. 그동안 AI 생성은 멈추고, 결과물과 스토리지는 그대로 볼 수 있어요.</span></div><button class="ws-btn dark" data-go="credits">결제수단 바꾸기</button></div>`
      : '';

  const menu = d.menu ? `<div class="ws-menu" role="menu">
      <div class="ws-menu-h"><span class="ws-av dark">${esc(name.charAt(0).toUpperCase())}</span><span>${esc(email)}</span></div>
      <div class="ws-menu-div"></div>
      <div class="ws-menu-row"><span>소속</span><span>${sub ? `${esc(team)}<small>팀 · ${seats}시트</small>` : '개인<small>팀 없음</small>'}</span></div>
      ${sub ? `<div class="ws-menu-row"><span>크레딧</span><span><em><small>잔액</small><b>${fmt(credits)}C</b></em><em><small>이번 달 사용</small><b>${fmt(total - credits)}C</b></em>
        ${on('a') && admin ? `<button class="ws-menu-link" data-go="charge">충전하기</button>` : ''}</span></div>
      <div class="ws-menu-row"><span>권한</span><span>${admin ? '어드민' : '구성원'}</span></div>` : ''}
      <div class="ws-menu-div"></div>
      ${on('a') ? (sub ? (admin ? `<button class="ws-menu-item new" data-go="credits">결제 관리 ${tag('A')}<small>구독 · 결제 내역 · 해지</small></button><button class="ws-menu-item new" data-go="seats">구성원 · 시트 관리 ${tag('A')}</button>` : `<div class="ws-menu-note">${tag('A')} 충전·시트 변경·해지는 어드민만 할 수 있어요.</div>`) : `<button class="ws-menu-item new" data-go="pricing">요금제 보기 ${tag('A')}</button>`) : ''}
      <button class="ws-menu-item">대시보드</button>
      <button class="ws-menu-item" data-act="logout">로그아웃</button>
    </div>` : '';

  return `<div class="ws">
    <nav class="ws-top">
      <a href="#/workspace" class="ws-logo"><img src="tabto-wordmark-black.png" alt="TabTo"></a>
      <div class="ws-top-r">
        <label class="ws-search">${wsIcon('search', 16)}<input type="text" placeholder="워크플로우 검색"></label>
        <span class="ws-links"><a>릴리즈 노트</a><a>튜토리얼</a></span>
        <span class="ws-lang">KO ▾</span>
        ${on('c') && sub ? `<button class="ws-chip ${fail ? 'warn' : ''}" data-go="${admin ? 'credits' : 'workspace'}" title="팀 크레딧">${fmt(credits)}C ${tag('C')}</button>` : ''}
        <span class="ws-user"><button class="ws-trigger" data-act="dash-menu"><span class="ws-av">${esc(name.charAt(0).toUpperCase())}</span><span>${esc(name)}</span><i>▾</i></button>${menu}</span>
      </div>
    </nav>
    <div class="ws-shell">
      <aside class="ws-side">
        <button class="ws-create">${wsIcon('plus', 15)} 새로 만들기</button>
        <div class="ws-sec">작업공간</div>
        ${nav('files', '내 파일', '', true)}${nav('projects', '프로젝트')}${nav('star', '즐겨찾기')}
        ${nav('assets', '에셋', `<span class="ws-prog"><small>2.1GB / ${sub ? seats * SEAT.storageGb : 20}GB</small><i><b style="width:${sub ? 5 : 10}%"></b></i></span>`)}
        ${nav('apps', '앱')}
        <div class="ws-sec">크리에이터</div>
        ${nav('gallery', '갤러리')}
        <div class="ws-sec">커뮤니티</div>
        ${nav('chat', '디스코드')}
        ${on('b') ? (sub ? `<div class="ws-credit ${fail ? 'warn' : ''}">
          <div class="ws-credit-h"><span>팀 크레딧 ${tag('B')}</span><b>${fmt(credits)}C</b></div>
          <i><b style="width:${pct}%"></b></i>
          <small>${fail ? '결제 실패 · 생성 일시 중지' : `구독 ${fmt(total)}C 중 · ${ymd(addDays(next, -1))}까지`}</small>
          ${admin ? `<div class="ws-credit-a"><button class="ws-btn dark sm" data-go="charge">충전</button><button class="ws-btn sm" data-go="credits">결제 관리</button></div>` : `<small class="ws-credit-n">충전은 어드민에게 요청하세요</small>`}
        </div>` : `<div class="ws-credit"><div class="ws-credit-h"><span>플랜 ${tag('B')}</span><b>없음</b></div><small>팀 플랜을 시작하면 매월 크레딧이 들어와요.</small><div class="ws-credit-a"><button class="ws-btn dark sm" data-go="pricing">요금제 보기</button></div></div>`) : ''}
      </aside>
      <main class="ws-main">
        <div class="ws-ctl">
          <b>검토용 스위치</b>
          <span>보는 사람 ${seg('dash-who', d.who, [['none', '구독 전'], ['admin', '어드민'], ['member', '구성원'], ['fail', '결제 실패']])}</span>
        </div>
        ${banner}
        <div class="ws-head"><h1>작업공간</h1><p>워크플로우와 에셋을 관리하세요</p></div>
        <div class="ws-h2">TabTo AI 튜토리얼</div>
        <div class="ws-tut">${['TabTo AI 시작하기', '멀티뷰 및 3D 메쉬', '객체 제거', '사운드 생성', '영상 업스케일'].map((t, i) => `<div class="ws-tut-c t${i}"><span>${t}</span></div>`).join('')}</div>
        <div class="ws-h2">내 파일 <span class="ws-filter">전체 워크플로우 ▾</span></div>
        <div class="ws-files">${['브랜드 필름 컷 구성', '제품 360 턴테이블', '인트로 모션 v3'].map((t, i) => `<div class="ws-file"><div class="ws-thumb f${i}"></div><b>${t}</b><small>${['2시간 전', '어제', '3일 전'][i]}</small></div>`).join('')}</div>
        <div class="mt24">${memo(`<b>진입-02 · 결정 (12/8)</b> 로그인한 사람이 요금·결제로 가는 길은 두 곳이에요.<br><b>사이드바 카드</b> 왼쪽 아래에 팀 크레딧 잔액·유효 날짜와 “충전”, “결제 관리”를 늘 보여 줘요. 에셋 항목의 용량 막대와 같은 모양이에요.<br><b>사용자 메뉴</b> 크레딧 줄 옆에 “충전하기”, 아래에 “결제 관리”, “구성원 · 시트 관리”를 넣어요. 실서비스 CSS에 이 자리용 링크 스타일(l02-user-menu-link)이 이미 있어요.<br>상단 바에 잔액만 두는 안은 사이드바 카드와 역할이 겹쳐서 뺐어요.<br><b>누가 무엇을 보나</b> 결제·충전·시트 변경·해지는 어드민만 할 수 있어서(약관 제6조 ⑤) 구성원에게는 잔액만 보이고 버튼은 없어요. 구독 전에는 “요금제 보기”만 보여요.<br><b>결제 실패</b> 정책 제3조 ③의 7일 유예기간 안내를 화면 위 띠로 넣었어요. 유예기간에는 AI 생성이 멈추고 결과물·스토리지 조회는 돼요.<br><b>코드</b> 지금 실서비스 대시보드에는 요금·결제로 가는 길이 없어요. 결제 페이지(/billing/workspace/…)는 운영자가 복사해 주는 주소로만 들어가요. 본문(튜토리얼·내 파일)은 자리만 흉내 낸 것이고 상단 바·사이드바·사용자 메뉴는 실서비스 값을 따랐어요.`)}</div>
      </main>
    </div>
  </div>`;
}

/* ───────── 약관 · 정책 (최종안 본문은 legal.js) ───────── */
const LG_TABS = [['terms', '서비스 이용약관'], ['refund', '유료서비스·환불 정책'], ['privacy', '개인정보 처리방침'], ['providers', 'AI 모델사 이용약관 안내'], ['legal-checks', '게시 전 확인 항목']];
const LG_NOTE = {
  terms: ['제17조 2항만 번호를 손으로 적었고 "이용자", "본 약관"처럼 다른 조항과 말투가 달라요. 붙여 넣은 문장으로 보여 정책 담당 확인이 필요해요.', '제1조의 판매 법인 상호, 부칙의 시행일(2027년 1월 OO일)은 게시 전에 채워야 해요.'],
  refund: ['결제 화면 요약(결제-09)은 여기서 굵게 표시된 조항을 그대로 옮긴 거예요: 제3조 1항, 제5조 2항, 제7조 1·2항, 제10조 1항.', '노란 표시 5곳(제6조 5항, 제7조 1항, 제10조 1항·2항, 부칙 시행일)은 게시 전 확인이 끝나야 해요.', '토스페이먼츠 심사에 내는 "취소·환불 정책" 링크가 이 페이지예요.'],
  privacy: ['실서비스 tabto.ai/privacy 는 아직 옛 방침이에요. 이 페이지가 바뀔 내용이에요.', '시행일(2026년 ○월 ○일), 본인인증기관 업체명, 제8항의 대괄호 문장은 아직 비어 있어요.', '맨 아래 별첨이 가입 화면 동의 문구예요. 프로토타입 가입 화면이 이 문구를 따라요.'],
  providers: ['이용약관 제13조가 가리키는 페이지예요. 실서비스에는 아직 없어서 새로 만들어야 해요.', '모델사가 늘거나 바뀌면 처리방침 제10항의 "이전받는 자" 목록과 같이 고쳐야 해요.'],
};
const lgRuns = (rs) => rs.map(([t, f]) => {
  let x = esc(t).replace(/(https?:\/\/[^\s)]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
  if (f & 1) x = `<b>${x}</b>`;
  if (f & 2) x = `<mark>${x}</mark>`;
  return x;
}).join('');
function lgBody(doc) {
  let h = '', open = false;
  const close = () => { if (open) { h += '</ol>'; open = false; } };
  doc.blocks.forEach((b) => {
    if (b.t === 'li') { if (!open) { h += '<ol>'; open = true; } h += `<li value="${b.n}">${lgRuns(b.r)}</li>`; return; }
    close();
    if (b.t === 'ch') h += `<h2>${esc(b.x)}</h2>`;
    else if (b.t === 'art') h += `<h3 id="lg-${b.id}">${esc(b.x)}</h3>`;
    else if (b.t === 'p') h += `<p>${lgRuns(b.r)}</p>`;
    else if (b.t === 'tbl') h += `<table class="lg-tbl"><thead><tr>${b.rows[0].map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${b.rows.slice(1).map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  });
  close();
  return h;
}
function vLegal(key) {
  const doc = window.LEGAL?.docs?.[key];
  if (!doc) return `<section class="sec mid lg"><div class="lg-card"><p>약관 본문 파일(legal.js)을 불러오지 못했어요.</p></div></section>`;
  const arts = doc.blocks.filter((b) => b.t === 'art');
  const checks = key === 'legal-checks' || key === 'checks';
  const marks = doc.blocks.reduce((n, b) => n + ((b.r || []).some((r) => r[1] & 2) ? 1 : 0), 0);
  return `<section class="sec lg">
    <div class="lg-top">
      <div class="eyebrow">LEGAL · 최종안 2026-12-03</div>
      <h1>${esc(doc.title)}</h1>
      <nav class="lg-tabs">${LG_TABS.map(([r, t]) => `<a href="#/${r}" class="${(r === 'legal-checks' ? 'checks' : r) === key ? 'on' : ''}">${t}</a>`).join('')}</nav>
    </div>
    <div class="lg-card">
      ${checks ? `<p class="lg-lead">최종안 문서 맨 뒤에 붙은 표예요. 사용자에게 보이는 페이지가 아니고, 게시 전에 누가 무엇을 확정해야 하는지 모아 둔 목록이에요.</p>`
        : `<div class="lg-legend"><span><b>굵은 글씨</b> 중요 조항 — 결제 화면에도 요약해 보여 줘요</span>${marks ? `<span><mark>노란 표시</mark> 게시 전 확인이 필요한 곳 ${marks}군데</span>` : ''}</div>`}
      ${arts.length > 3 ? `<div class="lg-toc">${arts.map((b) => `<button data-act="lg-jump" data-id="lg-${b.id}">${esc(b.x.replace(/ \(.*$/, '').replace(/^(\d+)\. /, '$1. '))}<i>${esc((b.x.match(/\((.*)\)$/) || [])[1] || '')}</i></button>`).join('')}</div>` : ''}
      <article class="lg-doc">${lgBody(doc)}</article>
    </div>
    ${LG_NOTE[key] ? memo(`<ul>${LG_NOTE[key].map((x) => `<li>${x}</li>`).join('')}</ul><span class="tiny">본문은 최종안 docx(2026-12-03)에서 그대로 뽑았어요. 문구를 고치려면 docx를 고친 뒤 다시 만들어요.</span>`) : ''}
  </section>`;
}
function vTerms() { return vLegal('terms'); }
function vRefund() { return vLegal('refund'); }
function vPrivacy() { return vLegal('privacy'); }
function vProviders() { return vLegal('providers'); }
function vLegalChecks() { return vLegal('checks'); }

/* ───────── 라우팅 · 공통 렌더 ───────── */
const ROUTES = {
  home: [vHome, 0], pricing: [vPricing, 1], signup: [vSignup, 2], activate: [vActivate, 3], team: [vTeam, 4], checkout: [vCheckout, 5],
  subscribed: [vSubscribed, 6], charge: [vCharge, 7], paid: [vPaid, 7], credits: [vCredits, 8], seats: [vSeats, 9], workspace: [vWorkspace, 0], join: [vJoin, 0], login: [vLogin, 0], terms: [vTerms, 0], refund: [vRefund, 0], privacy: [vPrivacy, 0], providers: [vProviders, 0], 'legal-checks': [vLegalChecks, 0],
  enterprise: [vEnterprise, 2], 'ent-quote': [vEntQuote, 3], 'ent-invoice': [vEntInvoice, 4],
};
let lastRoute = null;
function route() { const r = location.hash.replace(/^#\//, '') || 'home'; return ROUTES[r] ? r : 'home'; }

function render() {
  const r = route();
  const [view, step] = ROUTES[r];
  UI.step = UI.modal?.type === 'billing' ? 6 : step;
  if (isEnt()) UI.step = r === 'credits' ? 5 : r === 'ent-invoice' && S.ent?.paid ? 5 : step;
  $('#app').innerHTML = view();
  $('#modal').innerHTML = UI.modal ? (UI.modal.type === 'billing' ? mBilling() : mPay()) : '';
  renderHeader();
  document.querySelectorAll('.nav a[data-r]').forEach((a) => a.classList.toggle('on', a.dataset.r === r));
  document.body.dataset.route = r;
  renderSim();
  if (r !== lastRoute) { window.scrollTo(0, 0); lastRoute = r; }
}
function renderHeader() {
  $('#hdr-r').innerHTML = S.user && S.verified
    ? `<a class="tt-link" href="#/workspace">작업공간</a><span class="muted small" style="max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(S.user.email)}</span><button class="btn btn-w btn-sm" data-go="credits">${fmt(balance())}C</button>`
    : `<a class="tt-link" href="#/login">로그인</a><button class="tt-cta" data-go="pricing">워크스페이스 시작</button>`;
}
function renderSim() {
  const names = isEnt() ? ['상품', '도입 문의', '견적 확인', '청구·입금', '크레딧'] : ['상품', '가입', '활성화', '팀', '결제 동의', '카드 등록', '충전', '크레딧', ...(isTeam() ? ['시트'] : [])];
  $('#sim').innerHTML = `<span class="tag">프로토타입 · 실제 결제 없음</span>
    <span class="lab">구매자</span><span class="sg"><button class="${S.persona === 't' ? 'on' : ''}" data-act="sim-persona" data-v="t">팀</button><button class="${S.persona === 'e' ? 'on' : ''}" data-act="sim-persona" data-v="e">엔터프라이즈</button></span>
    ${isEnt() ? '' : `<span class="lab">가입 후</span><span class="sg"><button class="${S.act === 'a' ? 'on' : ''}" data-act="sim-act" data-v="a">바로 활성화</button><button class="${S.act === 'b' ? 'on' : ''}" data-act="sim-act" data-v="b">결제 후 활성화</button></span>`}
    ${isEnt()
    ? `<span class="steps">${names.map((n, i) => `<button class="${UI.step === i + 1 ? 'on' : ''}" data-act="jump" data-n="${i + 1}" title="${i + 1}. ${n}">${i + 1}</button>`).join('')}</span>`
    /* 구매(1~6)와 구독 뒤 관리 화면을 나눠 보여 준다. 충전은 구매 순서가 아니라 필요할 때만 가는 화면이다 */
    : `<span class="sim-grp"><span class="lab">구매</span><span class="steps">${names.slice(0, 6).map((n, i) => `<button class="${UI.step === i + 1 ? 'on' : ''} ${(i === 3 && S.persona === 'p') || i === 2 ? 'na' : ''}" data-act="jump" data-n="${i + 1}" title="${i + 1}. ${n}">${i + 1}</button>`).join('')}</span></span>
    <span class="sim-grp"><span class="lab">구독 후</span><span class="steps">${[...(isTeam() ? [[9, '구성원·시트']] : []), [8, '결제 관리'], [7, '충전']].map(([k, n]) => `<button class="txt ${UI.step === k ? 'on' : ''}" data-act="jump" data-n="${k}" title="필요할 때 들어가는 화면">${n}</button>`).join('')}</span></span>`}
    <button class="reset" data-act="reset">처음부터</button>`;
}

/* 시뮬레이션 단계 바로가기: 그 단계를 볼 수 있도록 앞 단계 상태를 채운다 */
function jump(n) {
  UI.modal = null; UI.errs = {};
  if (isEnt()) {
    if (n >= 3 && !S.ent) S.ent = { company: '(주)스튜디오모션', biz: '123-45-67890', name: '홍길동', email: 'lead@studiomotion.kr', phone: '02-000-0000', amount: 0, msg: '' };
    if (n >= 4 && !S.ent.quoted) Object.assign(S.ent, { bizType: '서비스 · 영상제작', taxEmail: 'tax@studiomotion.kr', adminEmail: S.ent.email, quoted: new Date() });
    if (n <= 4 && S.ent?.paid) { S.ent.paid = null; S.grants = S.grants.filter((g) => g.src !== 'contract'); S.orders = S.orders.filter((o) => o.kind !== '계약'); }
    if (n >= 5 && !S.ent.paid) completeEnt();
    save();
    go(['pricing', 'enterprise', 'ent-quote', 'ent-invoice', 'credits'][n - 1]);
    return;
  }
  const defPlan = isTeam() ? 'team' : 'basic';
  if (n >= 2 && (!plan() || PLANS[S.plan].who !== S.persona || (n >= 4 && S.plan === 'free'))) S.plan = defPlan;
  if (n >= 3 && !S.user) { S.user = { email: isTeam() ? 'lead@studio.kr' : 'creator@example.com', name: '홍길동' }; }
  if (n >= 3) S.verified = true;
  if (n >= 5 && isTeam() && !S.team) S.team = { name: '스튜디오 모션랩', kind: '회사 · 기관' };
  if (n >= 7 && (!S.sub || S.sub.trial)) { UI.last4 = '4321'; completeSub(); }
  save();
  if (n === 1) go('pricing');
  else if (n === 2) { UI.signupPhase = 'form'; go('signup'); }
  else if (n === 3) { if (isTeam()) { toast('팀 흐름에서는 활성화 화면을 팀 만들기에 합쳤어요'); go('team'); } else { toast('활성화 화면을 없애고 바로 결제로 보내요'); go('checkout'); } }
  else if (n === 4) { if (!isTeam()) toast('개인 플랜에는 팀 만들기 단계가 없어요'); else go('team'); }
  else if (n === 5) go('checkout');
  else if (n === 6) { if (S.sub && !S.sub.trial) { S.sub = null; S.grants = S.grants.filter((g) => g.src !== 'sub'); save(); } UI.modal = { type: 'billing', step: 1 }; go('checkout'); }
  else if (n === 7) go('charge');
  else if (n === 9) go('seats');
  else go('credits');
}

/* ───────── 이벤트 ───────── */
const ACT = {
  'join-via'(el) { UI.join.via = el.dataset.v; UI.join.st = 'form'; render(); },
  'join-st'(el) { UI.join.st = el.dataset.v; render(); window.scrollTo(0, 0); },
  'join-submit'() { UI.join.st = UI.join.via === 'mail' ? 'done' : 'pending'; render(); window.scrollTo(0, 0); },
  'login-who'(el) { UI.login = { who: el.dataset.v, err: '', resent: false }; render(); },
  'login-forgot'() { toast('비밀번호 재설정은 기존 기능 그대로예요'); },
  'login-resend'() { UI.login.resent = true; render(); },
  'login-submit'() {
    const w = UI.login.who;
    if (w === 'unverified') { UI.login.err = '로그인 전에 이메일을 인증해 주세요.'; render(); return; }
    if (w === 'orphan') { UI.join = { via: 'code', st: 'form' }; go('join'); return; }
    if (w === 'admin') {
      S.persona = 't'; S.plan = 'team'; S.user = { email: 'lead@studio.kr', name: '홍길동' }; S.verified = true; S.active = true;
      if (!S.team) S.team = { name: '스튜디오 모션랩', kind: '회사 · 기관' };
      if (!S.sub || S.sub.trial) { UI.last4 = '4321'; completeSub(); }
    } else if (w === 'none') {
      const keep = { persona: S.persona, act: S.act }; S = { ...DEF(), ...keep, user: { email: 'visitor@example.com', name: '방문자' }, verified: true, active: true };
    }
    save(); UI.dash = { who: w, opt: 'all', menu: true }; go('workspace');
  },
  'join-go'() { UI.dash = { who: 'member', opt: 'all', menu: true }; go('workspace'); },
  'dash-who'(el) { UI.dash.who = el.dataset.v; render(); },
  'dash-opt'(el) { UI.dash.opt = el.dataset.v; render(); },
  'dash-menu'() { UI.dash.menu = !UI.dash.menu; render(); },
  'lg-jump'(el) { document.getElementById(el.dataset.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
  persona(el) { if (S.persona === el.dataset.v) return; resetPurchase(el.dataset.v); render(); },
  pick(el) {
    S.plan = el.dataset.id; save();
    if (!S.user || !S.verified) { UI.signupPhase = 'form'; go('signup'); } else go(afterVerify());
  },
  'signup-demo'() { S.user = { email: isTeam() ? 'lead@studio.kr' : 'creator@example.com', name: '홍길동' }; S.verified = false; save(); UI.errs = {}; UI.signupPhase = 'verify'; render(); },
  'consent-all'(el) { document.querySelectorAll('.consent input[type=checkbox]').forEach((c) => { c.checked = el.checked; }); },
  signup() {
    const email = $('#f-email').value.trim(), pw = $('#f-pw').value, pw2 = $('#f-pw2').value, name = $('#f-name').value.trim();
    const errs = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errs.email = '이메일 형식을 확인해 주세요';
    if (pw.length < 8) errs.pw = '비밀번호는 8자 이상이에요';
    if (pw !== pw2) errs.pw2 = '비밀번호가 서로 달라요';
    if ([...document.querySelectorAll('.c-req')].some((c) => !c.checked)) errs.consent = '필수 항목에 모두 동의해 주세요';
    UI.errs = errs;
    if (Object.keys(errs).length) { render(); return; }
    S.user = { email, name }; S.verified = false; save();
    UI.signupPhase = 'verify'; render();
  },
  resend() { toast('인증 메일을 다시 보냈어요'); },
  verify() { S.verified = true; save(); UI.signupPhase = 'form'; go(afterVerify()); },
  'team-demo'() { const i = $('#f-team'); if (i && !i.value.trim()) i.value = '스튜디오 모션랩'; },
  team() {
    const name = $('#f-team').value.trim();
    if (!name) { UI.errs = { team: '팀 이름을 입력해 주세요' }; render(); return; }
    UI.errs = {};
    S.team = { name, kind: $('#f-kind').value }; save(); go('checkout');
  },
  seats(el) { if (+el.dataset.d < 0 && (S.seats || SEAT.def) <= SEAT.min) { toast(`팀 플랜은 ${SEAT.min}시트부터예요`); return; } S.seats = clampSeats((S.seats || SEAT.def) + +el.dataset.d); save(); render(); },
  'seat-target'(el) {
    const min = Math.max(SEAT.min, S.members.length);
    UI.seatTarget = Math.max(min, Math.min(SEAT.max, (UI.seatTarget ?? curSeats()) + +el.dataset.d)); render();
  },
  'seat-elapsed'(el) { UI.elapsed = +el.dataset.v; render(); },
  'seat-add'() { completeSeatAdd(); render(); },
  'seat-reduce'() { S.sub.pendingSeats = UI.seatTarget; UI.seatTarget = null; save(); toast(`다음 결제일부터 ${S.sub.pendingSeats}시트로 줄어들어요`); render(); },
  'seat-reduce-cancel'() { S.sub.pendingSeats = null; save(); toast('시트 감소를 취소했어요'); render(); },
  'member-invite'() { ACT._invite($('#m-email').value.trim()); },
  'invite-demo'() { const pool = ['teammate@studio.kr', 'editor@studio.kr', 'motion@studio.kr', 'producer@studio.kr', 'sound@studio.kr']; ACT._invite(pool.find((x) => !S.members.some((m) => m.email === x) && !(S.invites || []).some((m) => m.email === x)) || ('member' + Date.now() % 1000 + '@studio.kr')); },
  _invite(email) {
    S.invites = S.invites || [];
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { UI.errs = { member: '이메일 형식을 확인해 주세요' }; render(); return; }
    if (S.members.some((m) => m.email === email)) { UI.errs = { member: '이미 구성원이에요' }; render(); return; }
    if (S.invites.some((m) => m.email === email)) { UI.errs = { member: '이미 초대한 이메일이에요' }; render(); return; }
    if (S.members.length + S.invites.length >= curSeats()) { UI.errs = { member: '시트가 모두 찼어요' }; render(); return; }
    UI.errs = {}; S.invites.push({ email, at: new Date() }); save(); toast(`${email}에 초대 메일을 보냈어요 · 시트 1개를 잡아 뒀어요`); render();
  },
  'invite-add-seat'(el) {
    const pool = ['teammate@studio.kr', 'editor@studio.kr', 'motion@studio.kr', 'producer@studio.kr', 'sound@studio.kr'];
    const taken = (x) => S.members.some((m) => m.email === x) || (S.invites || []).some((m) => m.email === x);
    const email = el.dataset.demo ? (pool.find((x) => !taken(x)) || ('member' + (Date.now() % 1000) + '@studio.kr')) : $('#m-email').value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { UI.errs = { member: '초대할 이메일을 먼저 넣어 주세요' }; render(); return; }
    if (taken(email)) { UI.errs = { member: '이미 구성원이거나 초대한 이메일이에요' }; render(); return; }
    if (!$('#iv-agree').checked) { UI.errs = { member: '추가 결제에 동의해 주세요' }; render(); return; }
    UI.seatTarget = curSeats() + 1; completeSeatAdd(); ACT._invite(email);
  },
  'invite-resend'(el) { const v = S.invites[+el.dataset.i]; v.at = new Date(); save(); toast(`${v.email}에 다시 보냈어요 · 만료일이 7일 뒤로 바뀌었어요`); render(); },
  'invite-cancel'(el) { const [v] = S.invites.splice(+el.dataset.i, 1); UI.errs = {}; save(); toast(`${v.email} 초대를 취소했어요 · 시트가 돌아왔어요`); render(); },
  'invite-accept'(el) { const [v] = S.invites.splice(+el.dataset.i, 1); S.members.push({ email: v.email, role: '구성원' }); save(); toast(`${v.email} 님이 합류했어요`); render(); },
  'jc-days'(el) { UI.jcDays = +el.dataset.v; render(); },
  'jc-new'() { const had = !!S.joinCode; S.joinCode = { code: 'JOIN-' + Math.random().toString(36).slice(2, 12).toUpperCase().padEnd(10, 'X'), at: new Date(), days: UI.jcDays || S.joinCode?.days || 30, used: 0 }; save(); toast(had ? '새 코드를 발급했어요 · 이전 코드는 못 써요' : '참여 코드를 발급했어요'); render(); },
  'jc-copy'() { toast('참여 코드를 복사했어요 (시뮬레이션)'); },
  'jc-off'() { S.joinCode = null; save(); toast('참여 코드를 껐어요'); render(); },
  'req-demo'() { S.requests = S.requests || []; const email = ['freelancer@example.com', 'intern@example.com', 'partner@example.com'][S.requests.length % 3]; if (S.requests.some((r) => r.email === email) || S.members.some((m) => m.email === email)) { toast('예시 신청이 이미 있어요'); return; } S.requests.push({ email, at: new Date() }); S.joinCode.used += 1; UI.errs = {}; save(); render(); },
  'req-approve'(el) {
    if (S.members.length + (S.invites || []).length >= curSeats()) { UI.errs = { req: '시트가 모두 찼어요. 시트를 늘리거나 대기 중인 초대를 취소한 뒤 승인해 주세요.' }; render(); return; }
    const [v] = S.requests.splice(+el.dataset.i, 1); S.members.push({ email: v.email, role: '구성원' }); UI.errs = {}; save(); toast(`${v.email} 님을 승인했어요`); render();
  },
  'req-reject'(el) { const [v] = S.requests.splice(+el.dataset.i, 1); UI.errs = {}; save(); toast(`${v.email} 님의 신청을 거절했어요`); render(); },
  'member-remove'(el) { const [v] = S.members.splice(+el.dataset.i, 1); save(); toast(`${v.email} 님을 내보냈어요 · 시트 1개가 비었어요`); render(); },
  'adult-mode'(el) { UI.adultMode = el.dataset.v; UI.errs = {}; render(); },
  adult() { S.adult = true; save(); toast('본인인증이 끝났어요 (시뮬레이션)'); render(); },
  'open-billing'() {
    if (UI.adultMode === 'phone' && !S.adult) { UI.errs = { consent: '성년 확인(휴대폰 본인인증)을 먼저 해 주세요' }; render(); return; }
    if ([...document.querySelectorAll('.c-req')].some((c) => !c.checked)) { UI.errs = { consent: '필수 항목에 모두 동의해 주세요' }; render(); return; }
    UI.errs = {}; UI.modal = { type: 'billing', step: 1 }; render();
  },
  ctype(el) { UI.ctype = el.value; const lab = $('#idlab'), inp = $('#idn'); if (el.value === 'c') { lab.textContent = '사업자등록번호 10자리'; inp.placeholder = '0000000000'; } else { lab.textContent = '생년월일 6자리'; inp.placeholder = 'YYMMDD'; } },
  'bill-1'() {
    const cn = [...document.querySelectorAll('.cn')].map((i) => i.value.trim()).join('');
    const exp = $('#exp').value.trim(), idn = $('#idn').value.trim();
    const corp = document.querySelector('input[name=ctype]:checked').value === 'c';
    UI.ctype = corp ? 'c' : 'p';
    let err = '';
    if (!/^\d{16}$/.test(cn)) err = '카드 번호 16자리를 입력해 주세요';
    else if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(exp)) err = '유효기간을 MM/YY 형식으로 입력해 주세요';
    else if (corp ? !/^\d{10}$/.test(idn) : !/^\d{6}$/.test(idn)) err = corp ? '사업자등록번호 10자리를 입력해 주세요' : '생년월일 6자리를 입력해 주세요';
    else if (!$('#pg-agree').checked) err = '필수 약관에 동의해 주세요';
    UI.errs = err ? { card: err } : {};
    if (err) { render(); return; }
    UI.last4 = cn.slice(-4);
    UI.modal.step = 2; render();
  },
  /* 검토하는 사람이 카드 번호를 넣지 않고도 끝까지 볼 수 있게 한다 */
  'bill-demo'(el) {
    UI.errs = {};
    if (el.dataset.s === '1') { const c = document.querySelector('input[name=ctype]:checked'); UI.ctype = c && c.value === 'c' ? 'c' : 'p'; UI.last4 = '4321'; UI.modal.step = 2; render(); return; }
    UI.modal.step = 3; render();
    setTimeout(() => { if (UI.modal?.type === 'billing') { UI.modal.step = 4; render(); } }, 1300);
  },
  'send-code'() { toast('인증번호를 보냈어요 (아무 6자리나 입력)'); },
  'bill-2'() {
    const nm = $('#nm').value.trim(), ph = $('#ph').value.replace(/\D/g, ''), code = $('#code').value.trim();
    let err = '';
    if (!nm) err = '이름을 입력해 주세요';
    else if (!/^01\d{8,9}$/.test(ph)) err = '휴대폰 번호를 확인해 주세요';
    else if (!/^\d{6}$/.test(code)) err = '인증번호 6자리를 입력해 주세요';
    UI.errs = err ? { auth: err } : {};
    if (err) { render(); return; }
    UI.modal.step = 3; render();
    setTimeout(() => { if (UI.modal?.type === 'billing') { UI.modal.step = 4; render(); } }, 1300);
  },
  'bill-done'() { completeSub(); UI.modal = null; go('subscribed'); },
  'close-modal'() { UI.modal = null; UI.errs = {}; render(); },
  pack(el) { S.charge.pack = +el.dataset.i; save(); render(); },
  amt(el) { S.charge.amt = +el.dataset.v; save(); render(); },
  'charge-suggest'(el) { S.charge.amt = +el.dataset.v; save(); go('charge'); },
  method(el) { S.charge.method = el.dataset.v; save(); render(); },
  issuer(el) { S.charge.issuer = el.dataset.v; save(); render(); },
  easy(el) { S.charge.easy = el.dataset.v; save(); render(); },
  bank(el) { S.charge.bank = el.dataset.v; save(); render(); },
  'open-pay'() {
    if (!$('#ch-agree').checked) { $('#ch-err').textContent = '필수 항목에 동의해 주세요'; return; }
    UI.modal = { type: 'pay', step: 1 }; render();
  },
  'pay-auth'() {
    UI.modal.step = 2; render();
    setTimeout(() => { if (UI.modal?.type === 'pay') { completePay(); UI.modal = null; if (isTeam()) { BL().flash = `${fmt(UI.lastPay.credits)}C를 충전했어요. ${ymd(addMonths(UI.lastPay.at, 6))}까지 쓸 수 있어요.`; go('credits'); } else go('paid'); } }, 1300);
  },
  run(el) {
    const t = MODELS[+el.dataset.i]; if (!t?.c) return;
    if (!spend(t.c, `${t.n}${t.unit ? ' · ' + t.unit : ''}`)) { toast(`크레딧이 모자라요 (필요 ${fmt(t.c)}C)`); return; }
    toast(`${fmt(t.c)}C 차감됐어요`); render();
  },
  'go-ent'(el, e) { e.preventDefault(); if (!isEnt()) resetPurchase('e'); go('pricing'); },
  'ent-amount'(el) { S.ent = { ...(S.ent || {}), ...readEntForm(), amount: +el.dataset.i }; save(); render(); },
  /* 검토용: 예시 값으로 입력칸을 채운다. 이미 적은 칸은 건드리지 않는다 */
  'ent-demo'(el) {
    const fill = (id, v) => { const i = $(id); if (i && !i.value.trim()) i.value = v; };
    if (el.dataset.s === '1') { fill('#e-company', '(주)스튜디오모션'); fill('#e-biz', '123-45-67890'); fill('#e-name', '홍길동'); fill('#e-email', 'lead@studiomotion.kr'); fill('#e-phone', '02-000-0000'); }
    else { fill('#q-type', '서비스 · 영상제작'); fill('#q-tax', 'tax@studiomotion.kr'); fill('#q-admin', 'lead@studiomotion.kr'); fill('#q-addr', '서울시 강남구'); }
  },
  logout() { const keep = { persona: S.persona, act: S.act }; S = { ...DEF(), ...keep }; save(); UI.modal = null; UI.errs = {}; UI.signupPhase = 'form'; toast('로그아웃했어요'); go('home'); },
  'ent-submit'() {
    const f = readEntForm();
    const errs = {};
    if (!f.company) errs.company = '회사명을 입력해 주세요';
    if (!/^\d{3}-?\d{2}-?\d{5}$/.test(f.biz)) errs.biz = '사업자등록번호 10자리를 확인해 주세요';
    if (!f.name) errs.name = '담당자 이름을 입력해 주세요';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) errs.email = '이메일 형식을 확인해 주세요';
    if ([...document.querySelectorAll('.c-req')].some((c) => !c.checked)) errs.consent = '필수 항목에 동의해 주세요';
    UI.errs = errs;
    S.ent = { ...(S.ent || {}), ...f, amount: S.ent?.amount ?? 0 }; save();
    if (Object.keys(errs).length) { render(); return; }
    toast('문의가 접수됐어요 · 담당자가 견적서를 보내드려요');
    go('ent-quote');
  },
  'ent-confirm'() {
    const type = $('#q-type').value.trim(), tax = $('#q-tax').value.trim(), admin = $('#q-admin').value.trim(), addr = $('#q-addr').value.trim();
    const errs = {};
    if (!type) errs.type = '업태 · 종목을 입력해 주세요';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(tax)) errs.tax = '이메일 형식을 확인해 주세요';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(admin)) errs.admin = '이메일 형식을 확인해 주세요';
    if ([...document.querySelectorAll('.c-req')].some((c) => !c.checked)) errs.consent = '필수 항목에 모두 동의해 주세요';
    UI.errs = errs;
    Object.assign(S.ent, { bizType: type, taxEmail: tax, adminEmail: admin, addr }); save();
    if (Object.keys(errs).length) { render(); return; }
    S.ent.quoted = new Date(); save(); go('ent-invoice');
  },
  'ent-paid'() { completeEnt(); render(); },
  'ent-again'() { S.ent = { ...S.ent, quoted: null, paid: null }; save(); go('enterprise'); },
  'biz-demo'() { S.biz = { name: '(주)스튜디오모션', no: '123-45-67890', email: 'tax@studiomotion.kr' }; UI.errs = {}; save(); toast('사업자 정보를 등록했어요'); render(); },
  'biz-save'() {
    const v = (id) => ($(id) ? $(id).value.trim() : '');
    const b = { name: v('#bz-name'), no: v('#bz-no'), email: v('#bz-email') };
    if (!b.name || !/^\d{3}-?\d{2}-?\d{5}$/.test(b.no) || !/^\S+@\S+\.\S+$/.test(b.email)) { UI.errs = { biz: '상호, 사업자등록번호 10자리, 이메일을 확인해 주세요.' }; render(); return; }
    S.biz = b; UI.errs = {}; save(); toast('사업자 정보를 등록했어요'); render();
  },
  'biz-clear'() { S.biz = null; save(); toast('등록을 해제했어요'); render(); },
  cancel() { S.sub.cancel = !S.sub.cancel; save(); toast(S.sub.cancel ? '다음 결제일에 해지돼요' : '해지 예약을 취소했어요'); render(); },
  'sim-persona'(el) { if (S.persona === el.dataset.v) return; resetPurchase(el.dataset.v); go('pricing'); },
  'sim-act'(el) { S.act = el.dataset.v; save(); render(); },
  jump(el) { jump(+el.dataset.n); },
  reset() { const keep = { persona: S.persona, act: S.act }; S = { ...DEF(), ...keep }; save(); UI.modal = null; UI.errs = {}; UI.signupPhase = 'form'; UI.lastPay = null; go('home'); },
};
Object.assign(ACT, BL_ACT);
function readEntForm() {
  const v = (id) => ($(id) ? $(id).value.trim() : '');
  return { company: v('#e-company'), biz: v('#e-biz'), name: v('#e-name'), email: v('#e-email'), phone: v('#e-phone'), seats: v('#e-seats'), msg: v('#e-msg') };
}
function resetPurchase(persona) {
  const keep = { persona, act: S.act, user: S.user, verified: S.verified };
  S = { ...DEF(), ...keep }; save(); UI.modal = null; UI.errs = {};
}

document.addEventListener('click', (e) => {
  const g = e.target.closest('[data-go]');
  if (g && !g.disabled) { e.preventDefault(); UI.errs = {}; go(g.dataset.go); return; }
  const a = e.target.closest('[data-act]');
  if (a && ACT[a.dataset.act]) {
    if (a.tagName === 'INPUT' && a.type !== 'checkbox' && a.type !== 'radio') return;
    ACT[a.dataset.act](a, e);
  }
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'amt-range') { S.charge.amt = +e.target.value; save(); updateChargeLive(); return; }
  if (e.target.classList.contains('cn') && e.target.value.length === 4) { const n = e.target.nextElementSibling; if (n) n.focus(); }
  if (e.target.id === 'exp') { const v = e.target.value.replace(/\D/g, '').slice(0, 4); e.target.value = v.length > 2 ? v.slice(0, 2) + '/' + v.slice(2) : v; }
});
window.addEventListener('hashchange', () => { UI.errs = {}; if (route() !== 'checkout') UI.modal = null; render(); });
render();
