// Israel's consumer price index, for returns after inflation. Source: Central Bureau of Statistics, api.cbs.gov.il,
// index 120010, by month. The table is here so it works offline; with live prices on, newer months are added to it.

const monthEnd = (y, m) => Date.UTC(y, m, 0); // m counts from 1

/** The bureau's answer -> [{t, value}], oldest first. The base year changes every two years; the months are chained across it. */
export function readCpi(json) {
  const rows = (json?.month?.[0]?.date ?? []).filter(r => Number.isInteger(r?.year) && r.month >= 1 && r.month <= 12 && Number.isFinite(r.percent) && r.currBase?.value > 0).sort((a, b) => a.year - b.year || a.month - b.month);
  const out = [];
  let value = 100;
  rows.forEach((r, i) => {
    const before = rows[i - 1];
    if (before && (r.year - before.year) * 12 + r.month - before.month !== 1) { out.length = 0; value = 100; } // a gap: only what follows it can be used
    else if (before) value *= before.currBase.baseDesc === r.currBase.baseDesc ? r.currBase.value / before.currBase.value : 1 + r.percent / 100;
    out.push({ t: monthEnd(r.year, r.month), value });
  });
  return out;
}

/** The index on a day: a month's figure stands at its end, and days between are in proportion. After the last known month it stays. */
export function indexOn(list, t) {
  if (t <= list[0].t) return list[0].value;
  const i = list.findIndex(r => r.t >= t);
  if (i < 0) return list.at(-1).value;
  const a = list[i - 1], b = list[i];
  return a.value + (b.value - a.value) * (t - a.t) / (b.t - a.t);
}

/** Adds the months of newer that list does not have, joined at the last month both know. */
export function joinCpi(list, newer) {
  const last = list.at(-1), same = newer.find(r => r.t === last.t);
  return same ? [...list, ...newer.filter(r => r.t > last.t).map(r => ({ t: r.t, value: r.value * last.value / same.value }))] : list;
}

/** From January 2012 (100) to November 2026, a year on each line. */
export const CPI = [
  100.00, 100.00, 100.38, 101.25, 101.25, 100.96, 101.06, 102.12, 102.12, 101.92, 101.44, 101.63, // 2012
  101.43, 101.43, 101.63, 102.04, 102.14, 102.95, 103.25, 103.45, 103.45, 103.76, 103.35, 103.45, // 2013
  102.85, 102.64, 102.95, 103.05, 103.15, 103.45, 103.56, 103.45, 103.15, 103.45, 103.25, 103.25, // 2014
  102.32, 101.60, 101.91, 102.53, 102.73, 103.04, 103.25, 103.04, 102.63, 102.73, 102.32, 102.22, // 2015
  101.70, 101.39, 101.19, 101.60, 101.91, 102.22, 102.63, 102.32, 102.22, 102.43, 102.01, 102.01, // 2016
  101.81, 101.81, 102.11, 102.32, 102.73, 102.01, 101.91, 102.22, 102.32, 102.63, 102.32, 102.42, // 2017
  101.91, 102.01, 102.32, 102.73, 103.24, 103.34, 103.34, 103.44, 103.54, 103.85, 103.54, 103.24, // 2018
  103.13, 103.24, 103.75, 104.06, 104.78, 104.16, 103.86, 104.06, 103.86, 104.27, 103.86, 103.86, // 2019
  103.44, 103.34, 103.75, 103.44, 103.13, 103.03, 103.24, 103.24, 103.13, 103.44, 103.24, 103.13, // 2020
  103.03, 103.34, 103.96, 104.27, 104.68, 104.79, 105.20, 105.51, 105.72, 105.82, 105.72, 106.03, // 2021
  106.23, 106.96, 107.58, 108.40, 109.02, 109.44, 110.68, 110.37, 110.57, 111.19, 111.30, 111.61, // 2022
  111.94, 112.49, 112.93, 113.80, 114.02, 114.02, 114.35, 114.90, 114.79, 115.34, 115.01, 114.90, // 2023
  114.90, 115.34, 115.99, 116.98, 117.20, 117.30, 117.96, 119.06, 118.84, 119.38, 118.95, 118.62, // 2024
  119.33, 119.33, 119.92, 121.21, 120.86, 121.21, 121.68, 122.50, 121.80, 122.39, 121.80, 121.80, // 2025
  121.45, 121.68, 122.15, 123.56, 123.21, 123.21, 123.56, 124.38, 123.80, 123.68, 123.44, // 2026
].map((value, i) => ({ t: monthEnd(2012, i + 1), value }));
