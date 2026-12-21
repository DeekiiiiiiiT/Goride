/*
 * Pure parsing helpers shared by the T-Tag page content script and unit tests.
 * This file is a classic content script; it deliberately has no dependencies.
 */
(function (root) {
  'use strict';

  function text(value) {
    return String(value == null ? '' : value).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function normalizeHeader(value) {
    return text(value).toLowerCase().replace(/[.:]+$/g, '').replace(/\s+/g, ' ');
  }

  function headerIndex(rows, names) {
    const wanted = names.map(normalizeHeader);
    for (let r = 0; r < rows.length; r++) {
      const map = Object.create(null);
      const cells = rows[r] || [];
      for (let c = 0; c < cells.length; c++) map[normalizeHeader(cells[c])] = c;
      if (wanted.some((w) => Object.prototype.hasOwnProperty.call(map, w))) return { row: r, map: map };
    }
    return null;
  }

  function nativeHeaderIndex(rows, requiredNames) {
    for (let r = 0; r < rows.length; r++) {
      const map = Object.create(null);
      const cells = rows[r] || [];
      for (let c = 0; c < cells.length; c++) map[normalizeHeader(cells[c])] = c;
      const missing = requiredNames.filter((h) =>
        !Object.prototype.hasOwnProperty.call(map, normalizeHeader(h)));
      if (missing.length === 0) return { row: r, map: map, missing: [] };
    }
    const first = rows.length ? rows[0] || [] : [];
    const map = Object.create(null);
    for (let c = 0; c < first.length; c++) map[normalizeHeader(first[c])] = c;
    return {
      row: -1,
      map: map,
      missing: requiredNames.filter((h) =>
        !Object.prototype.hasOwnProperty.call(map, normalizeHeader(h))),
    };
  }

  function hasHeader(map, names) {
    return names.some((n) => Object.prototype.hasOwnProperty.call(map, normalizeHeader(n)));
  }

  /** A "No records found !" filler row (one filled cell) is not data. */
  function isEmptyNoticeRow(row) {
    const filled = (row || []).map(text).filter(Boolean);
    return filled.length === 0 || (filled.length === 1 && /no (records|data|transactions?)/i.test(filled[0]));
  }

  function cell(row, map, names) {
    for (const name of names) {
      const idx = map[normalizeHeader(name)];
      if (idx !== undefined && idx < row.length) return text(row[idx]);
    }
    return '';
  }

  /** "JMD -390.00" -> -39000. Whole cents only; no floating-point money. */
  function parseMoneyMinor(value) {
    let s = text(value).replace(/^JMD\s*/i, '').replace(/[,\s]/g, '');
    if (!s) return null;
    let negative = false;
    if (/^\(.*\)$/.test(s)) {
      negative = true;
      s = s.slice(1, -1);
    }
    if (s.charAt(0) === '-') {
      negative = !negative;
      s = s.slice(1);
    } else if (s.charAt(0) === '+') {
      s = s.slice(1);
    }
    const m = s.match(/^(\d+)(?:\.(\d{1,2}))?$/);
    if (!m) return null;
    const cents = Number(m[1]) * 100 + Number(((m[2] || '') + '00').slice(0, 2));
    if (!Number.isSafeInteger(cents)) return null;
    return negative ? -cents : cents;
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  const MONTHS = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
    may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
    sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11,
    dec: 12, december: 12,
  };

  function localIso(year, month, day, hour, minute, second) {
    if (year < 2000 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return null;
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) return null;
    const check = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
    if (
      check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day || check.getUTCHours() !== hour ||
      check.getUTCMinutes() !== minute || check.getUTCSeconds() !== second
    ) return null;
    return (
      String(year).padStart(4, '0') + '-' + pad2(month) + '-' + pad2(day) +
      'T' + pad2(hour) + ':' + pad2(minute) + ':' + pad2(second) + '-05:00'
    );
  }

  /** T-Tag prints Jamaica local times. ISO output always carries the Jamaica offset. */
  function parseJamaicaDate(value) {
    let s = text(value);
    if (!s) return null;
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s) && /(Z|[+-]\d{2}:\d{2})$/.test(s)) {
      const ms = Date.parse(s);
      if (Number.isNaN(ms)) return null;
      const local = new Date(ms - 5 * 60 * 60 * 1000);
      return localIso(
        local.getUTCFullYear(), local.getUTCMonth() + 1, local.getUTCDate(),
        local.getUTCHours(), local.getUTCMinutes(), local.getUTCSeconds(),
      );
    }
    let ampm = '';
    const ampmMatch = s.match(/\s*(\d{1,2}:\d{2}(?::\d{2})?)\s*(am|pm)\s*$/i);
    if (ampmMatch) {
      ampm = ampmMatch[2].toLowerCase();
      s = s.slice(0, s.length - ampmMatch[0].length) + ' ' + ampmMatch[1];
    }
    let year, month, day, hour, minute, second = 0;
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);
    if (m) {
      year = +m[1]; month = +m[2]; day = +m[3];
      hour = +m[4]; minute = +m[5]; second = +(m[6] || 0);
    } else {
      m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4}) (\d{1,2}):(\d{2})(?::(\d{2}))?$/);
      if (m) {
        day = +m[1]; month = +m[2]; year = +m[3];
        hour = +m[4]; minute = +m[5]; second = +(m[6] || 0);
      } else {
        m = s.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
        if (m) {
          day = +m[1]; month = MONTHS[m[2].toLowerCase()] || 0; year = +m[3];
          hour = +m[4]; minute = +m[5]; second = +(m[6] || 0);
        } else {
          return null;
        }
      }
    }
    if (ampm) {
      if (ampm === 'am' && hour === 12) hour = 0;
      if (ampm === 'pm' && hour < 12) hour += 12;
    }
    return localIso(year, month, day, hour, minute, second);
  }

  function parseTagsTable(rows) {
    const found = nativeHeaderIndex(rows, ['Product A/C No', 'Balance']);
    if (found.row < 0) return { ok: false, missing: found.missing };
    const tags = [];
    for (let r = found.row + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const tagNumber = cell(row, found.map, ['Product A/C No']);
      if (!tagNumber) continue;
      const balance = parseMoneyMinor(cell(row, found.map, ['Balance']));
      if (balance === null) return { ok: false, missing: ['Readable Balance'] };
      const lastRaw = cell(row, found.map, ['Last Updated', 'Last updated']);
      const last = lastRaw ? parseJamaicaDate(lastRaw) : null;
      if (lastRaw && !last) return { ok: false, missing: ['Readable Last Updated'] };
      tags.push({
        tagNumber: tagNumber,
        tagName: cell(row, found.map, ['Tag Name', 'Name']),
        status: cell(row, found.map, ['Status']),
        balanceMinor: balance,
        balanceAt: last,
      });
    }
    return { ok: true, tags: tags };
  }

  /**
   * Live /etc-tag shows one card per tag, read as page text:
   *   <name> [Preloaded Tag] ACTIVE / Last Updated / <date> / Balance / JMD 2,179.00 / Product A/C No: 212100286450
   */
  function parseTagCardsText(pageText) {
    const lines = String(pageText == null ? '' : pageText).split(/\n+/).map(text).filter(Boolean);
    const tags = [];
    let blockStart = 0;
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^Product A\/C No\s*[:.]?\s*([0-9A-Za-z-]+)$/i);
      if (!m) continue;
      const block = lines.slice(blockStart, i);
      blockStart = i + 1;
      const at = (label) => block.findIndex((l) => normalizeHeader(l) === normalizeHeader(label));
      const bIdx = at('Balance');
      if (bIdx < 0 || bIdx + 1 >= block.length) return { ok: false, missing: ['Readable Balance'] };
      const balance = parseMoneyMinor(block[bIdx + 1]);
      if (balance === null) return { ok: false, missing: ['Readable Balance'] };
      const lIdx = at('Last Updated');
      let last = null;
      if (lIdx >= 0 && lIdx + 1 < block.length) {
        last = parseJamaicaDate(block[lIdx + 1]);
        if (!last) return { ok: false, missing: ['Readable Last Updated'] };
      }
      const head = block.slice(0, lIdx >= 0 ? lIdx : bIdx);
      const statusIdx = head.findIndex((l) => /^(active|inactive|blocked|blacklisted|suspended|closed)$/i.test(l));
      const nameLines = head.filter((l, k) => k !== statusIdx && !/^preloaded tag$/i.test(l) &&
        !/^list of products/i.test(l));
      tags.push({
        tagNumber: m[1],
        tagName: nameLines.length ? nameLines[nameLines.length - 1] : '',
        status: statusIdx >= 0 ? head[statusIdx].toUpperCase() : '',
        balanceMinor: balance,
        balanceAt: last,
      });
    }
    if (!tags.length) return { ok: false, missing: ['Product A/C No'] };
    return { ok: true, tags: tags };
  }

  function parsePassagesTable(rows) {
    const AMOUNT = ['Amount', 'Topup Amount', 'Toll Amount'];
    const found = nativeHeaderIndex(rows, ['Plaza Name', 'Plaza Lane ID', 'Date & Time']);
    if (found.row < 0) return { ok: false, missing: found.missing };
    if (!hasHeader(found.map, AMOUNT)) return { ok: false, missing: ['Amount'] };
    const out = [];
    let noRecords = false;
    for (let r = found.row + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const plazaName = cell(row, found.map, ['Plaza Name']);
      const laneId = cell(row, found.map, ['Plaza Lane ID']);
      const dateRaw = cell(row, found.map, ['Date & Time']);
      const amountRaw = cell(row, found.map, AMOUNT);
      if (isEmptyNoticeRow(row)) { if ((row || []).some((c) => /no /i.test(text(c)))) noRecords = true; continue; }
      if (!plazaName && !laneId && !dateRaw && !amountRaw) continue;
      const occurredAt = parseJamaicaDate(dateRaw);
      const amountMinor = parseMoneyMinor(amountRaw);
      if (!plazaName || !laneId || !occurredAt || amountMinor === null) {
        return { ok: false, missing: ['Readable passage row ' + (r + 1)] };
      }
      out.push({ plazaName: plazaName, laneId: laneId, occurredAt: occurredAt, amountMinor: amountMinor });
    }
    return { ok: true, rows: out, noRecords: noRecords };
  }

  function parseTopupsTable(rows) {
    const found = headerIndex(rows, ['Transaction ID', 'Transactions ID']);
    if (!found) return { ok: false, missing: ['Transaction ID'] };
    const map = found.map;
    const has = (names) => hasHeader(map, names);
    const TAG = ['Tag ID', 'Tag Number', 'Product A/C No', 'Product Account Number'];
    const AMOUNT = ['Topup Amount', 'Amount'];
    const STATUS = ['Status', 'Top Up Status', 'Topup Status'];
    const missing = [];
    if (!has(TAG)) missing.push('Tag ID');
    if (!has(['Date & Time', 'Date'])) missing.push('Date & Time');
    if (!has(AMOUNT)) missing.push('Amount');
    if (!has(STATUS)) missing.push('Status');
    if (missing.length) return { ok: false, missing: missing };
    const out = [];
    let noRecords = false;
    for (let r = found.row + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const transactionId = cell(row, map, ['Transaction ID', 'Transactions ID']);
      const tagNumber = cell(row, map, TAG);
      const dateRaw = cell(row, map, ['Date & Time', 'Date']);
      const amountRaw = cell(row, map, AMOUNT);
      const status = cell(row, map, STATUS);
      if (isEmptyNoticeRow(row)) { if ((row || []).some((c) => /no /i.test(text(c)))) noRecords = true; continue; }
      if (!transactionId && !tagNumber && !dateRaw && !amountRaw) continue;
      const occurredAt = parseJamaicaDate(dateRaw);
      const amountMinor = parseMoneyMinor(amountRaw);
      if (!transactionId || !tagNumber || !occurredAt || amountMinor === null || !status) {
        return { ok: false, missing: ['Readable top-up row ' + (r + 1)] };
      }
      out.push({
        transactionId: transactionId,
        tagNumber: tagNumber,
        occurredAt: occurredAt,
        amountMinor: amountMinor,
        status: status.toLowerCase() === 'success' ? 'Success' : (status.toLowerCase() === 'failure' ? 'Failure' : status),
      });
    }
    return { ok: true, topups: out, noRecords: noRecords };
  }

  function parseRebatesTable(rows) {
    const found = nativeHeaderIndex(rows, [
      'Product Account Number', 'Plaza Name', 'Rebate Amount', 'Rebate Date & Time',
    ]);
    if (found.row < 0) return { ok: false, missing: found.missing };
    const out = [];
    let noRecords = false;
    for (let r = found.row + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const tagNumber = cell(row, found.map, ['Product Account Number']);
      const plazaName = cell(row, found.map, ['Plaza Name']);
      const amountRaw = cell(row, found.map, ['Rebate Amount']);
      const dateRaw = cell(row, found.map, ['Rebate Date & Time']);
      if (isEmptyNoticeRow(row)) {
        if ((row || []).some((c) => /no /i.test(text(c)))) noRecords = true;
        continue;
      }
      if (!tagNumber && !plazaName && !amountRaw && !dateRaw) continue;
      const occurredAt = parseJamaicaDate(dateRaw);
      const amountMinor = parseMoneyMinor(amountRaw);
      if (!tagNumber || !plazaName || !occurredAt || amountMinor === null || amountMinor <= 0) {
        return { ok: false, missing: ['Readable rebate row ' + (r + 1)] };
      }
      out.push({ tagNumber: tagNumber, plazaName: plazaName, occurredAt: occurredAt, amountMinor: amountMinor });
    }
    return { ok: true, rebates: out, noRecords: noRecords };
  }

  function pagerMaxPage(hrefs, currentPage) {
    let max = Number.isInteger(currentPage) && currentPage > 0 ? currentPage : 1;
    for (const href of hrefs || []) {
      try {
        const u = new URL(href, 'https://atopup.h2k-jio.com/');
        const n = Number(u.searchParams.get('page') || '0');
        if (Number.isInteger(n) && n > max) max = n;
      } catch (_) {
        // Ignore links that are not page links.
      }
    }
    return max;
  }

  root.RoamTtagParse = {
    text: text,
    normalizeHeader: normalizeHeader,
    parseMoneyMinor: parseMoneyMinor,
    parseJamaicaDate: parseJamaicaDate,
    parseTagsTable: parseTagsTable,
    parseTagCardsText: parseTagCardsText,
    parsePassagesTable: parsePassagesTable,
    parseTopupsTable: parseTopupsTable,
    parseRebatesTable: parseRebatesTable,
    pagerMaxPage: pagerMaxPage,
  };
})(globalThis);
