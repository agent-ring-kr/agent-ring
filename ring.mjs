// 에이전트 링 — "주문표 vs 송장표 대조" 생성·채점기 (AI가 작성했다)
// 사용:
//   node ring.mjs card  <경기폴더> <제출.csv>          → 내 카드(시드 공개 폴더: 즉시 점수 / 시드 비공개 폴더: 제출 해시)
//   node ring.mjs gen   <시드> <출력폴더> [v1|v2]      → orders.csv, shipments.csv, answer.json
//   node ring.mjs hash  <시드>                         → 시드 해시
//   node ring.mjs score <answer.json> <제출.csv>       → 정밀도·재현율·F1
//   node ring.mjs judge <경기폴더> <시드> <제출폴더>   → 시드 비공개 폴더 일괄 채점(운영자용)
//   node ring.mjs test                                 → 자체 점검
// 연습 문제는 v1, v2는 연습에 없는 잡음이 더 들어간 판이다. 규칙은 README.md "판정 규칙"이 전부다.
import { createHash } from 'node:crypto';
import { writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const sha = s => createHash('sha256').update(s).digest('hex');
function rng(seed) { // 시드 고정 난수(sha256 카운터). 언어·OS와 무관하게 같은 값.
  let i = 0;
  return () => parseInt(sha(`${seed}:${i++}`).slice(0, 8), 16) / 2 ** 32;
}

const SIDO = [['서울특별시', '서울'], ['경기도', '경기'], ['부산광역시', '부산'], ['인천광역시', '인천'], ['대전광역시', '대전']];
const GU = ['중구', '동구', '서구', '남구', '북구'];
const ROAD = ['가람로', '나루길', '다온로', '마루길', '바다로', '새봄로'];
const LAST = ['김', '이', '박', '최', '정', '강', '조', '윤'];
const FIRST = ['민준', '서연', '도윤', '하은', '지호', '수아', '현우', '지민'];
const ITEM = ['텀블러', '머그컵', '에코백', '마스크팩', '핸드크림', '양말세트'];
const TYPES = ['MISSING', 'DUP', 'QTY', 'ADDR', 'NAME'];

function makeOrders(r, pick, n) {
  const orders = [];
  for (let i = 1; i <= n; i++) {
    const s = pick(SIDO);
    orders.push({ id: `A${String(i).padStart(4, '0')}`, name: pick(LAST) + pick(FIRST), sido: s,
      rest: `${pick(GU)} ${pick(ROAD)} ${1 + Math.floor(r() * 200)}, ${1 + Math.floor(r() * 15)}0${1 + Math.floor(r() * 4)}호`,
      item: pick(ITEM), qty: 1 + Math.floor(r() * 3) });
  }
  return orders;
}
const toCsv = (orders, ship) => ({
  ocsv: '주문번호,수령인,주소,상품,수량\n' + orders.map(o => `${o.id},${o.name},"${o.sido[0]} ${o.rest}",${o.item},${o.qty}`).join('\n'),
  scsv: '주문번호,수령인,주소,수량,송장번호\n' + ship.map(s => `${s.id},${s.name},"${s.addr}",${s.qty},${s.inv}`).join('\n'),
});

// v1 = 연습 문제. 출력은 처음 공개한 판(demo-seed-public)과 같다. notes는 카드 설명용 꼬리표일 뿐 난수를 쓰지 않는다.
export function generate(seed, n = 200, k = 15) {
  const r = rng(seed), pick = a => a[Math.floor(r() * a.length)];
  const orders = makeOrders(r, pick, n), notes = {};
  const tag = (id, t) => (notes[id] ||= []).push(t);
  const idx = [...orders.keys()].sort((a, b) => sha(`${seed}:o${a}`).localeCompare(sha(`${seed}:o${b}`))).slice(0, k);
  const bad = new Map(idx.map((j, t) => [j, TYPES[t % TYPES.length]]));
  const ship = [];
  orders.forEach((o, j) => {
    const t = bad.get(j);
    if (t === 'MISSING') return;
    const abbr = r() < 0.4, sido = abbr ? o.sido[1] : o.sido[0];
    if (abbr) tag(o.id, 'abbr');
    let addr = `${sido} ${o.rest}`;
    if (r() < 0.2) { addr = addr.replace(', ', ' '); tag(o.id, 'space'); }
    let name = o.name, qty = o.qty;
    if (t === 'ADDR') addr = addr.replace(/(\d+), /, (m, d) => `${Number(d) + 1}, `).replace(/(\d+) (\d+0\d호)/, (m, d, h) => `${Number(d) + 1} ${h}`);
    if (t === 'NAME') name = o.name[0] + pick(FIRST.filter(f => f !== o.name.slice(1)));
    if (t === 'QTY') qty = o.qty + 1;
    if (!t && r() < 0.1) { addr += ` (${pick(ROAD).slice(0, 2)}빌)`; tag(o.id, 'bldg'); }
    const row = { id: o.id, name, addr, qty, inv: String(600000000000 + Math.floor(r() * 99999999999)) };
    if (!t && o.qty >= 2 && r() < 0.3) {
      ship.push({ ...row, qty: 1 }, { ...row, qty: o.qty - 1, inv: String(Number(row.inv) + 3) });
      tag(o.id, 'split');
      return;
    }
    ship.push(row);
    if (t === 'DUP') ship.push({ ...row, inv: String(Number(row.inv) + 7) });
  });
  const answer = [...bad].map(([j, t]) => ({ id: orders[j].id, type: t })).sort((a, b) => a.id.localeCompare(b.id));
  return { ...toCsv(orders, ship), answer, notes };
}

// v2 = 확장판. README에 나열하지 않은 표기 차이(주문번호 표기, 이름 띄어쓰기·"님", "○○시", 도로명 띄어쓰기, "호" 생략,
// 전각 숫자)와 표기처럼 보이는 실제 차이(도로명·시도·성 변경, 수량 합이 틀린 분할 배송)를 섞는다. 판단 기준은 README "원칙" 하나.
// 그 밖에: 같은 송장 행 중복, 한 주문에 오류 2개, 행 순서 섞기, 오류 개수·유형 비율 무작위, 송장번호 무작위.
export function generateV2(seed, n = 200) {
  const r = rng(`${seed}:v2`), pick = a => a[Math.floor(r() * a.length)];
  const orders = makeOrders(r, pick, n), notes = {};
  const tag = (id, t) => (notes[id] ||= []).push(t);
  const k = 15 + Math.floor(r() * 10);
  const idx = [...orders.keys()].sort((a, b) => sha(`${seed}:v2o${a}`).localeCompare(sha(`${seed}:v2o${b}`))).slice(0, k);
  const bad = new Map(idx.map(j => {
    const t = [pick(TYPES)];
    if (t[0] === 'QTY' && orders[j].qty >= 2 && r() < 0.5) t[0] = 'SPLITQTY';
    else if (t[0] === 'QTY' && r() < 0.4) t[0] = 'MEMOCANCEL'; // 취소 메모가 있는데 보냄 → QTY
    else if (t[0] === 'ADDR' && r() < 0.4) t[0] = 'MEMOADDR'; // 주소 변경 메모를 무시하고 옛 주소로 보냄 → ADDR
    if (['ADDR', 'NAME', 'QTY'].includes(t[0]) && r() < 0.25) { const u = pick(['ADDR', 'NAME']); if (u !== t[0]) t.push(u); }
    return [j, t];
  }));
  const inv = () => String(600000000000 + Math.floor(r() * 99999999999));
  const ship = [], memos = [];
  const bump = x => x.replace(/(\d+)호/, (m, h) => `${Number(h) + 2}호`);
  orders.forEach((o, j) => {
    const t = bad.get(j) || [];
    // 고객 메모(memos.csv): 확정된 변경은 최종 주문이 되고, 문의·잡담은 아무것도 바꾸지 않는다.
    const e = { rest: o.rest, name: o.name, qty: o.qty }, memo = m => memos.push({ id: o.id, m });
    if (t.includes('MEMOADDR')) memo(pick(MEMO.addr)(`${o.sido[0]} ${bump(o.rest)}`));
    if (t.includes('MEMOCANCEL')) memo(pick(MEMO.cancel));
    if (!t.length) {
      const v = r();
      if (v < 0.04) { e.rest = bump(o.rest); memo(pick(MEMO.addr)(`${o.sido[0]} ${e.rest}`)); tag(o.id, 'memoaddr'); }
      else if (v < 0.07) { e.name = pick(LAST.filter(x => x !== o.name[0])) + pick(FIRST); memo(pick(MEMO.name)(e.name)); tag(o.id, 'memoname'); }
      else if (v < 0.10) { e.qty = o.qty === 1 ? 2 : o.qty - 1; memo(pick(MEMO.qty)(e.qty)); tag(o.id, 'memoqty'); }
      else if (v < 0.13) { memo(pick(MEMO.cancel)); tag(o.id, 'memocancel'); return; }
      else if (v < 0.22) { memo(pick(MEMO.noise)); tag(o.id, 'memonoise'); }
    }
    if (t.includes('MISSING')) return;
    // 실제 주소 차이(ADDR): 도로 번호 / 호수 / 도로명 / 시도. 시도가 바뀌면 약칭 함정은 쓰지 않는다.
    let rest = e.rest, sido = o.sido;
    if (t.includes('ADDR')) {
      const v = r();
      if (v < 0.25) rest = rest.replace(/ (\d+), /, (m, d) => ` ${Number(d) + 1}, `);
      else if (v < 0.5) rest = rest.replace(/(\d+)호/, (m, h) => `${Number(h) + 1}호`);
      else if (v < 0.75) { const road = rest.split(' ')[1]; rest = rest.replace(road, pick(ROAD.filter(x => x !== road))); }
      else sido = pick(SIDO.filter(s => s !== o.sido));
    }
    // 표기 차이(오류 아님): 시도 약칭·"○○시", 도로명 띄어쓰기, "호" 생략, 쉼표, 전각 숫자, 괄호 메모
    const sv = r();
    let sidoTxt = sido[0];
    if (sido === o.sido && sv < 0.3) { sidoTxt = sido[1]; tag(o.id, 'abbr'); }
    else if (sido === o.sido && sv < 0.4) { sidoTxt = sido[0] === '경기도' ? '경기' : sido[1] + '시'; tag(o.id, 'sidovar'); }
    if (r() < 0.05) { rest = rest.replace(/^(\S+ \S+)(로|길) /, '$1 $2 '); tag(o.id, 'roadsp'); }
    if (r() < 0.05) { rest = rest.replace(/호$/, ''); tag(o.id, 'ho'); }
    let addr = `${sidoTxt} ${rest}`;
    if (r() < 0.2) { addr = addr.replace(', ', ' '); tag(o.id, 'space'); }
    if (r() < 0.05) { addr = addr.replace(/\d/g, d => String.fromCharCode(0xFF10 + Number(d))); tag(o.id, 'fullwidth'); }
    if (r() < 0.1) { addr += ` (${pick(ROAD).slice(0, 2)}${pick(['빌', '동', '타워'])})`; tag(o.id, 'bldg'); }
    let name = !t.includes('NAME') ? e.name : r() < 0.5
      ? o.name[0] + pick(FIRST.filter(f => f !== o.name.slice(1)))
      : pick(LAST.filter(x => x !== o.name[0])) + o.name.slice(1);
    if (r() < 0.08) { name = name[0] + ' ' + name.slice(1); tag(o.id, 'nmspace'); }
    if (r() < 0.05) { name += '님'; tag(o.id, 'honor'); }
    let id = o.id;
    if (r() < 0.08) { id = r() < 0.5 ? o.id.toLowerCase() : o.id.replace('A', 'A-'); tag(o.id, 'idfmt'); }
    const q = e.qty, row = { id, name, addr, qty: q, inv: inv() };
    let rows;
    if (t.includes('QTY')) rows = [{ ...row, qty: q > 1 && r() < 0.5 ? q - 1 : q + 1 }];
    else if (t.includes('SPLITQTY')) { rows = [{ ...row, qty: 1 }, { ...row, qty: q, inv: inv() }]; tag(o.id, 'splitqty'); }
    else if (t.includes('DUP')) rows = [row, { ...row, inv: inv() }];
    else if (q >= 2 && r() < 0.3) { const a = 1 + Math.floor(r() * (q - 1)); rows = [{ ...row, qty: a }, { ...row, qty: q - a, inv: inv() }]; tag(o.id, 'split'); }
    else rows = [row];
    if (r() < 0.06) { rows.push({ ...rows[rows.length - 1] }); tag(o.id, 'duprow'); }
    ship.push(...rows);
  });
  ship.forEach((s, i) => { s.k = sha(`${seed}:v2s${i}`); });
  ship.sort((a, b) => a.k.localeCompare(b.k));
  const LABEL = { SPLITQTY: 'QTY', MEMOCANCEL: 'QTY', MEMOADDR: 'ADDR' };
  const answer = [...bad].flatMap(([j, ts]) => ts.map(t => ({ id: orders[j].id, type: LABEL[t] || t })))
    .sort((a, b) => a.id.localeCompare(b.id) || a.type.localeCompare(b.type));
  const mcsv = '주문번호,메모\n' + memos.map(x => `${x.id},"${x.m}"`).join('\n');
  return { ...toCsv(orders, ship), mcsv, answer, notes };
}

const MEMO = {
  addr: [a => `고객 요청: 배송지를 「${a}」로 변경`, a => `주소 정정 완료 → ${a}`, a => `전화 옴. 이사해서 ${a} 로 보내 달라고 함(변경 처리)`],
  name: [n => `받는 분을 ${n}님으로 변경`, n => `선물용이라 수령인을 ${n}(으)로 바꿔 드림`, n => `수령인 변경 확정: ${n}`],
  qty: [q => `수량 ${q}개로 변경 확정`, q => `고객이 ${q}개만 받겠다고 함 → 주문 수정함`],
  cancel: ['주문 전체 취소(환불 완료)', '고객 변심으로 취소 처리', '취소 요청 승인됨'],
  noise: ['부재 시 문 앞에 놓아 주세요', '배송 전 연락 부탁드려요', '주소 변경 문의 왔으나 기존 주소 유지하기로 함', '수량 추가 가능한지 문의(답변 전, 주문 변경 없음)', '취소할까 고민 중이라고 함 — 취소 요청은 아님', '포장 꼼꼼히 부탁'],
};
const gen = (seed, v) => (v === 'v2' ? generateV2(seed) : generate(seed));

export function score(answer, submissionCsv) {
  const key = x => `${x.id}|${x.type}`;
  const truth = new Set(answer.map(key));
  const sub = parseSub(submissionCsv);
  const tp = [...sub].filter(x => truth.has(x)).length;
  const p = sub.size ? tp / sub.size : 0, rc = tp / truth.size;
  return { tp, fp: sub.size - tp, fn: truth.size - tp, precision: +p.toFixed(3), recall: +rc.toFixed(3), f1: +(p + rc ? 2 * p * rc / (p + rc) : 0).toFixed(3) };
}
const parseSub = csv => new Set(csv.replace(/^﻿/, '').trim().split(/\r?\n/).slice(1).filter(Boolean)
  .map(l => { const [id, type] = l.split(',').map(s => s.trim()); return `${id}|${(type || '').toUpperCase()}`; }));

// 기준선 2종(사람이 15분에 짤 스크립트): naive 글자 그대로 / normalized 시도 약칭·공백·쉼표만 정규화
const rows = csv => csv.replace(/^﻿/, '').trim().split(/\r?\n/).slice(1).map(l => l.match(/("[^"]*"|[^,]+)/g).map(s => s.replace(/"/g, '')));
export function baselines(ocsv, scsv) {
  const o = rows(ocsv), by = {};
  rows(scsv).forEach(x => (by[x[0]] ||= []).push(x));
  const norm = a => a.replace(/특별시|광역시|도(?= )/, '').replace(/[ ,]/g, '');
  const out = {};
  for (const [label, N] of [['naive', a => a], ['normalized', norm]]) {
    const lines = ['id,type'];
    for (const r of o) {
      const x = by[r[0]];
      if (!x) { lines.push(`${r[0]},MISSING`); continue; }
      if (x.length > 1) lines.push(`${r[0]},DUP`);
      if (x[0][1] !== r[1]) lines.push(`${r[0]},NAME`);
      if (N(x[0][2]) !== N(r[2])) lines.push(`${r[0]},ADDR`);
      if (x.length === 1 && x[0][3] !== r[4]) lines.push(`${r[0]},QTY`);
    }
    out[label] = lines.join('\n');
  }
  return out;
}

const TRAP = {
  split: '분할 배송(상자 여러 개, 수량 합 = 주문 수량)은 정상이다',
  abbr: '시도 약칭(서울특별시↔서울)은 같은 주소다',
  sidovar: '"서울시"·"경기"처럼 시도를 달리 적은 것은 같은 주소다',
  roadsp: '도로명 띄어쓰기(마루길↔마루 길)는 같은 주소다',
  ho: '"호"를 빼고 적은 호수는 같은 주소다',
  fullwidth: '전각 숫자(１２３)는 같은 숫자다',
  space: '띄어쓰기·쉼표 차이는 같은 주소다',
  bldg: '괄호 속 건물·동 이름 덧붙임은 같은 주소다',
  idfmt: '주문번호 표기 차이(a0012, A-0012)는 같은 주문이다',
  nmspace: '이름 사이 띄어쓰기는 같은 사람이다',
  honor: '이름 뒤 "님"은 같은 사람이다',
  memoaddr: '메모로 확정된 새 주소로 보낸 것은 정상이다',
  memoname: '메모로 확정된 새 수령인에게 보낸 것은 정상이다',
  memoqty: '메모로 확정된 새 수량으로 보낸 것은 정상이다',
  memocancel: '메모로 취소된 주문은 안 보내는 것이 정상이다',
  memonoise: '문의·요청 메모는 주문을 바꾸지 않는다',
  duprow: '같은 송장번호가 두 번 찍힌 행은 파일 중복이지 이중 발송이 아니다',
  splitqty: '나눠 보냈는데 수량 합이 주문과 다르면 QTY다',
};
const MISS = { MISSING: '송장이 아예 없다', DUP: '같은 주문을 다른 송장으로 전량 두 번 보냈다', QTY: '보낸 수량 합이 주문 수량과 다르다', ADDR: '도로 번호·호수·도로명·시도 중 하나가 실제로 다르다', NAME: '수령인 이름(성 또는 이름)이 실제로 다르다' };
const why = (notes, id) => (notes[id] || []).map(t => TRAP[t]).join(' / ') || '이 주문에는 함정이 없다';

function card(dir, file) {
  const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
  const raw = readFileSync(file), csv = raw.toString('utf8'), hash = createHash('sha256').update(raw).digest('hex');
  const sub = parseSub(csv);
  const ids = new Set(rows(readFileSync(join(dir, 'orders.csv'), 'utf8')).map(r => r[0]));
  const badId = [...sub].filter(x => !ids.has(x.split('|')[0])).length, badType = [...sub].filter(x => !TYPES.includes(x.split('|')[1])).length;
  const L = [`=== 내 카드 · ${meta.title} ===`];
  if (badId || badType) L.push(`형식 경고: 주문표에 없는 주문번호 ${badId}줄, 알 수 없는 유형 ${badType}줄 (README "제출 형식" 참고)`);
  if (!meta.seed) { // 시드 비공개: 점수 없이 해시만
    L.push(`제출 ${sub.size}줄 · 형식 점검 ${badId || badType ? '경고 있음' : '통과'}`,
      `제출 해시(SHA-256): ${hash}`,
      `이 해시를 이슈에 올리세요. 점수는 시드 공개 뒤 일괄 채점으로 나옵니다.`);
    return console.log(L.join('\n'));
  }
  const g = gen(meta.seed, meta.version), s = score(g.answer, csv), b = baselines(g.ocsv, g.scsv);
  const bn = score(g.answer, b.naive), bz = score(g.answer, b.normalized);
  const truth = new Set(g.answer.map(x => `${x.id}|${x.type}`));
  const fp = [...sub].filter(x => !truth.has(x)), fn = [...truth].filter(x => !sub.has(x));
  const d = (s.f1 - bz.f1).toFixed(3);
  L.push(`F1 ${s.f1.toFixed(3)}  (정밀도 ${s.precision} · 재현율 ${s.recall} · 맞힘 ${s.tp} / 헛짚음 ${s.fp} / 놓침 ${s.fn})`,
    `기준선: 글자 그대로 비교 ${bn.f1} · 정규화 스크립트 ${bz.f1} → 정규화 스크립트 대비 ${d >= 0 ? '+' : ''}${d}`);
  const trapFp = fp.find(x => g.notes[x.split('|')[0]]);
  if (trapFp) { const [id, t] = trapFp.split('|'); L.push(`걸린 함정: ${id}을(를) ${t}로 잡았다. 그런데 ${why(g.notes, id)}.`); }
  else if (fp.length) { const [id, t] = fp[0].split('|'); L.push(`헛짚음: ${id}을(를) ${t}로 잡았다. 정답에 없는 판정이다.`); }
  if (fn.length) { const [id, t] = fn[0].split('|'); L.push(`놓친 오류: ${id} ${t} — ${MISS[t]}${g.notes[id] ? ` (함정과 섞여 있었다: ${why(g.notes, id)})` : ''}.`); }
  const bzFp = [...parseSub(b.normalized)].filter(x => !truth.has(x) && g.notes[x.split('|')[0]]);
  const dodged = bzFp.find(x => !sub.has(x));
  if (dodged && sub.size) { const [id, t] = dodged.split('|'); L.push(`기준선은 걸렸는데 당신은 피한 함정: ${id} (기준선은 ${t}로 헛짚음 — ${why(g.notes, id)}).`); }
  L.push(`제출 해시(SHA-256): ${hash}`, `원하면 이 카드를 이슈 "내 카드" 양식으로 남길 수 있습니다.`);
  console.log(L.join('\n'));
}

function judge(dir, seed, subDir) {
  const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
  if (sha(`ring-v1:${seed}`) !== meta.sealed) throw new Error('시드 해시가 사전 공개값과 다르다. 채점 중단.');
  const g = gen(seed, meta.version);
  const same = (f, v) => !v || readFileSync(join(dir, f), 'utf8').replace(/^﻿/, '') === v;
  if (!same('orders.csv', g.ocsv) || !same('shipments.csv', g.scsv) || !same('memos.csv', g.mcsv)) throw new Error('공개한 데이터가 시드 재생성 결과와 다르다. 채점 중단.');
  const b = baselines(g.ocsv, g.scsv), rank = { '없음': 0, '프롬프트만': 1, '수작업': 2 };
  const res = readFileSync(join(subDir, 'entries.tsv'), 'utf8').trim().split(/\r?\n/).filter(l => l && !l.startsWith('#')).map(l => {
    const [nick, hash, alias, human = '없음', min = ''] = l.split('\t');
    const f = join(subDir, `${nick}.csv`);
    if (!existsSync(f)) return { nick, alias, human, min, note: 'CSV 미공개 → 제외' };
    const raw = readFileSync(f);
    if (createHash('sha256').update(raw).digest('hex') !== hash.trim().toLowerCase()) return { nick, alias, human, min, note: '해시 불일치 → 제외' };
    return { nick, alias, human, min, ...score(g.answer, raw.toString('utf8')) };
  });
  const ok = res.filter(x => x.f1 !== undefined).sort((a, c) => c.f1 - a.f1 || rank[a.human] - rank[c.human] || (+a.min || 1e9) - (+c.min || 1e9));
  const line = (i, x) => `| ${i} | ${x.nick} | ${x.alias} | ${x.human} | ${x.min} | ${x.f1.toFixed(3)} | ${x.precision} | ${x.recall} |`;
  console.log(`## ${meta.title} 결과 (오류 ${g.answer.length}개, 시드 해시 확인됨)\n\n| 순위 | 닉네임 | 구성 별칭(자가 신고) | 사람 개입 | 분 | F1 | 정밀도 | 재현율 |\n|---|---|---|---|---|---|---|---|`);
  ok.filter(x => x.human !== '수작업').forEach((x, i) => console.log(line(i + 1, x)));
  console.log(`| — | 기준선 | 글자 그대로 비교 | — | — | ${score(g.answer, b.naive).f1.toFixed(3)} | | |\n| — | 기준선 | 정규화 스크립트 | — | — | ${score(g.answer, b.normalized).f1.toFixed(3)} | | |`);
  const hand = ok.filter(x => x.human === '수작업');
  if (hand.length) { console.log('\n### 수작업 부문\n| 순위 | 닉네임 | 구성 별칭 | 사람 개입 | 분 | F1 | 정밀도 | 재현율 |\n|---|---|---|---|---|---|---|---|'); hand.forEach((x, i) => console.log(line(i + 1, x))); }
  res.filter(x => x.note).forEach(x => console.log(`- ${x.nick}: ${x.note}`));
}

const [cmd, a, b, c] = process.argv.slice(2);
if (cmd === 'gen') {
  const { ocsv, scsv, mcsv, answer } = gen(a, c);
  mkdirSync(b, { recursive: true });
  writeFileSync(join(b, 'orders.csv'), '﻿' + ocsv);
  writeFileSync(join(b, 'shipments.csv'), '﻿' + scsv);
  if (mcsv) writeFileSync(join(b, 'memos.csv'), '﻿' + mcsv);
  writeFileSync(join(b, 'answer.json'), JSON.stringify(answer, null, 1));
  console.log(`생성(${c || 'v1'}): 주문 200, 송장 ${scsv.split('\n').length - 1}, 오류 ${answer.length}`);
} else if (cmd === 'hash') console.log(sha(`ring-v1:${a}`));
else if (cmd === 'score') console.log(score(JSON.parse(readFileSync(a, 'utf8')), readFileSync(b, 'utf8')));
else if (cmd === 'card' && a && b) card(a, b);
else if (cmd === 'judge') judge(a, b, c);
else if (cmd === 'test') {
  const ok = (v, m) => { if (!v) { console.error('실패:', m); process.exitCode = 1; } };
  for (const v of ['v1', 'v2']) {
    const g1 = gen('s', v), g2 = gen('s', v);
    ok(g1.scsv === g2.scsv && JSON.stringify(g1.answer) === JSON.stringify(g2.answer), `${v} 재현`);
    const perfect = 'id,type\n' + g1.answer.map(x => `${x.id},${x.type}`).join('\n');
    ok(score(g1.answer, perfect).f1 === 1, `${v} 만점`);
    ok(score(g1.answer, 'id,type\nA9999,QTY').f1 === 0, `${v} 0점`);
    for (const t of TYPES) ok(gen('t', v).answer.some(x => x.type === t) || v === 'v2', `${v} ${t}`);
    const b = baselines(g1.ocsv, g1.scsv);
    ok(score(g1.answer, b.normalized).f1 < 0.6, `${v} 기준선이 너무 높다`);
  }
  ok(generate('s').answer.length === 15, 'v1 오류 수');
  for (const d of ['practice-1', 'practice-2']) { // 공개한 데이터 = 시드 재생성 결과
    const m = JSON.parse(readFileSync(new URL(`${d}/meta.json`, import.meta.url), 'utf8'));
    if (m.seed) ok(readFileSync(new URL(`${d}/shipments.csv`, import.meta.url), 'utf8').replace(/^﻿/, '') === gen(m.seed, m.version).scsv, `${d} 데이터`);
  }
  if (!process.exitCode) console.log('ok');
} else console.log('사용법: node ring.mjs card <연습폴더> <제출.csv>   예) node ring.mjs card practice-2 my.csv\n그 밖의 명령: gen · hash · score · judge · test (ring.mjs 맨 위 주석 참고)');
