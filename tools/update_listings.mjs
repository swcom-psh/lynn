#!/usr/bin/env node
/* 아실(asil.kr) 매물 스냅샷을 새로 받아 index.html 의 LISTINGS 를 갈아끼운다.
 *
 *   node tools/update_listings.mjs            실제 반영 (index.html 백업 후 덮어씀)
 *   node tools/update_listings.mjs --dry      HTML은 건드리지 않고 결과 요약만 출력
 *   node tools/update_listings.mjs --force    건수가 급감해도 반영
 *
 * 흐름: 단지별 API 호출(페이지 넘김) → 공급면적→타입 매칭 → 중복 묶기 → HTML 치환
 */
import fs from "node:fs";
import { buildHistory, embedHistory } from "./listing_history.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HTML = path.join(ROOT, "index.html");
const API = "https://realty.asil.kr/api_asil/data_sale_of_apt_nomal.aspx";
const PAGE = 20;
const args = new Set(process.argv.slice(2));

/* order = LISTINGS 안에서의 출력 순서. 공급면적은 index.html 의 TSPLY 와 같은 값. */
const COMPLEXES = [
  { key: "S", code: "1500076070", label: "2차 우미린더스텔라", short: "더스텔라",
    types: { A: 116.8992, B: 116.6105, C: 117.7612, D: 119.3238, E: 118.2038, F: 117.8756 } },
  { key: "K", code: "1500075547", label: "1차 더스카이", short: "더스카이",
    types: { A: 116.3049, B: 116.7517, C: 116.8927 } },
];
const AREA_TOL = 0.05; // ㎡ — 아실은 소수 2자리로 반올림해서 내려줌

async function fetchAll(code) {
  const rows = [];
  for (let last = 0; ; last += PAGE) {
    const res = await fetch(API, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Referer: "https://asil.kr/" },
      body: new URLSearchParams({
        asil_bldcode: code, focus_bldcode: code, oidx: "", oby: "", total: PAGE,
        dealmode: "A01", dong: "", user: "", ptp_no: "", asil_preminum: "", asil_focus: "",
        last_mm_num: last, pre_mm_uid: "", focus_mm_uid: "",
      }),
    });
    if (!res.ok) throw new Error(`${code} HTTP ${res.status}`);
    const j = await res.json();
    rows.push(...(j.list_result || []));
    if (!j.next_page || !(j.list_result || []).length) break;
    if (last > 2000) throw new Error("페이지 넘김이 끝나지 않음");
  }
  // 같은 mm_uid 가 페이지 경계에서 겹치면 한 번만
  return [...new Map(rows.map((r) => [r.mm_uid, r])).values()];
}

const num = (s) => Number(String(s ?? "").replace(/,/g, "")) || 0;
const matchType = (cx, area) => {
  let best = null, bd = 1e9;
  for (const [t, a] of Object.entries(cx.types)) { const d = Math.abs(a - area); if (d < bd) { bd = d; best = t; } }
  return bd <= AREA_TOL ? best : null;
};
/* 정확한 층(FLR_DP_MTHD_CD=1)이면 숫자, 아니면 저/중/고 */
const floorOf = (r) => String(r.CORES_FLR_CNT_NM || "").trim();

function build(cx, raw) {
  const skipped = [], map = new Map();
  for (const r of raw) {
    const type = matchType(cx, Number(r.SPLY_SPC));
    const dong = parseInt(r.BDONG_NM, 10);
    if (!type || !dong) { skipped.push(`${r.BDONG_NM}동 ${r.SPLY_SPC}㎡ (${r.BRKG_NM})`); continue; }
    const row = [dong, floorOf(r), type, num(r.prcl_price), num(r.premium_price), num(r.DEAL_AMT), 1,
      String(r.FETR_DESC || "").replace(/\s+/g, " ").trim()];
    const k = row.slice(0, 6).join("|");
    const hit = map.get(k);
    if (hit) { hit[6]++; if (!hit[7] && row[7]) hit[7] = row[7]; } else map.set(k, row);
  }
  const rows = [...map.values()].sort((a, b) => a[4] - b[4] || a[5] - b[5] || a[0] - b[0]);
  return { rows, skipped };
}

const fmt = (r) => "[" + r.map((v) => JSON.stringify(v).replace(/</g, '\\u003c')).join(", ") + "]";
const today = new Date();
const stamp = today.toISOString().replace(/:/g, '-');
const ymd = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(today);
const [yy, mm, dd] = ymd.split('-');
const ko = `${yy}년 ${+mm}월 ${+dd}일`;
const snapshotDir = path.join(ROOT, 'tools', 'snapshots');
function loadEntries() {
  if (!fs.existsSync(snapshotDir)) return [];
  return fs.readdirSync(snapshotDir).filter(n => /^\d{4}-\d{2}-\d{2}.*\.json$/.test(n)).sort().map(n => {
    const saved = JSON.parse(fs.readFileSync(path.join(snapshotDir, n), 'utf8'));
    const data = Array.isArray(saved) ? saved : saved.complexes;
    for (const cx of COMPLEXES) {
      const block = data?.find(c => c.code === cx.code);
      if (!block || !Array.isArray(block.raw) || !block.raw.length) throw new Error(`불완전한 스냅샷: ${n} / ${cx.label}`);
    }
    return { at: saved.capturedAt || n.slice(0,10), data };
  });
}
if (args.has('--rebuild-history')) {
  const entries = loadEntries();
  if (!entries.length) throw new Error('저장된 스냅샷이 없습니다.');
  const original = fs.readFileSync(HTML, 'utf8');
  fs.copyFileSync(HTML, path.join(ROOT, `index.html.bak-history-${stamp}`));
  fs.writeFileSync(HTML, embedHistory(original, buildHistory(entries, COMPLEXES)));
  console.log(`저장된 ${entries.length}회 기록을 반영했습니다. 실시간 매물 조회는 하지 않았습니다.`);
  process.exit(0);
}

const priorEntries = loadEntries();
const out = [], summary = [];
for (const cx of COMPLEXES) {
  const raw = await fetchAll(cx.code);
  const { rows, skipped } = build(cx, raw);
  if (!raw.length || !rows.length) throw new Error(`${cx.label}: 매물 0건이므로 저장 중단`);
  const previousRaw = priorEntries.at(-1)?.data.find(c => c.code === cx.code)?.raw.length;
  if (previousRaw && raw.length < previousRaw * .5 && !args.has('--force'))
    throw new Error(`${cx.label}: 원본 매물이 절반 이상 감소하여 중단 (--force로 확인 후 반영)`);
  summary.push({ cx, raw: raw.length, uniq: rows.length, skipped });
  out.push({ cx, raw, rows });
}
const totRaw = summary.reduce((s, x) => s + x.raw, 0);
const totUniq = summary.reduce((s, x) => s + x.uniq, 0);

for (const s of summary) {
  console.log(`${s.cx.label}: 원본 ${s.raw}건 → 중복제외 ${s.uniq}건` + (s.skipped.length ? ` · 타입 매칭 실패 ${s.skipped.length}건: ${s.skipped.join(", ")}` : ""));
}

let html = fs.readFileSync(HTML, "utf8").replace(/\r\n/g, "\n");   // CRLF 로 저장돼 있어도 같은 정규식이 동작하게
const oldUniq = Number((html.match(/id="uniqN">(\d+)</) || [])[1]) || 0;
if (!totUniq) { console.error("매물이 0건이라 중단"); process.exit(1); }
if (oldUniq && totUniq < oldUniq * 0.5 && !args.has("--force")) {
  console.error(`중복제외 ${oldUniq}건 → ${totUniq}건으로 절반 이상 줄어 중단 (맞다면 --force)`); process.exit(1);
}
console.log(`합계: 원본 ${totRaw}건 / 중복제외 ${totUniq}건 (이전 중복제외 ${oldUniq}건)`);
if (args.has("--dry")) process.exit(0);

/* 1) LISTINGS 배열 */
const body = out.map(({ cx, raw, rows }) =>
  `/* ---- ${cx.label} (아실 ${ymd} · ${raw.length}건 중복제외 ${rows.length}건) ---- */\n` + rows.map(fmt).join(",\n")).join(",\n");
/* 편집기가 index.html 을 자동 정렬해도(들여쓰기, `var LISTINGS = [`) 같은 자리를 찾도록 들여쓰기를 따라간다 */
const re = /^([ \t]*)var LISTINGS\s*=\s*\[\n[\s\S]*?\n\1\];/m;
const mt = html.match(re);
if (!mt) { console.error("index.html 에서 LISTINGS 블록을 못 찾음"); process.exit(1); }
const ind = mt[1];
const padded = body.split("\n").map((l) => ind + "  " + l).join("\n");
html = html.replace(re, () => `${ind}var LISTINGS = [\n${padded}\n${ind}];`);

/* 2) 화면 문구의 건수·날짜 */
const [s1, s2] = summary;
html = html.replace(/(매물 <b>)\d+(<\/b>건 \/ 중복제외 <b id="uniqN">)\d+(<\/b>건)/, `$1${totRaw}$2${totUniq}$3`);
html = html.replace(/매물만 \d+건/, `매물만 ${totUniq}건`);
html = html.replace(/매물은 아실 기준 더스텔라 [^·]+ · 더스카이 [^스]+스냅샷이고, 두 단지 합계 \d+건\(중복 제외 \d+건\)/,
  `매물은 아실 기준 더스텔라 ${ko} · 더스카이 ${ko} 스냅샷이고, 두 단지 합계 ${totRaw}건(중복 제외 ${totUniq}건)`);

/* 3) Timestamped snapshot + sanitized change history + atomic HTML replacement. */
const snapshot = out.map(({ cx, raw }) => ({ complex: cx.label, code: cx.code, raw }));
const history = buildHistory([...priorEntries, { at: today.toISOString(), data: snapshot }], COMPLEXES);
html = embedHistory(html, history);
const backup = path.join(ROOT, `index.html.bak-${stamp}`);
fs.copyFileSync(HTML, backup);
fs.mkdirSync(snapshotDir, { recursive: true });
const snapshotFile = path.join(snapshotDir, `${stamp}.json`);
const temporary = HTML + '.tmp';
try {
  fs.writeFileSync(temporary, html);
  fs.writeFileSync(snapshotFile, JSON.stringify({ capturedAt: today.toISOString(), complexes: snapshot }, null, 1), { flag: 'wx' });
  try { fs.renameSync(temporary, HTML); }
  catch (e) { fs.unlinkSync(snapshotFile); throw e; }
} finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
console.log(`index.html 갱신 완료 · 변경 광고 ${history.runs[0].changes.length}건 · 백업 ${path.basename(backup)}`);
