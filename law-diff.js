/**
 * law-diff.js — shared Eco law diffing helpers. Requires law-render.js.
 *
 * Used by election-diff.html (current law → proposed law) and
 * draft-diff.html (active law → draft law). Both render the same side-by-side
 * view; the matching styles live in law-diff.css.
 *
 * Exposes a global `LawDiff` object:
 *   LawDiff.preprocessEcoLines(raw)  → string[]  normalized display lines
 *   LawDiff.renderSplitBlock(old, new)→ HTML      side-by-side diff, collapsed context
 *   LawDiff.countChanges(old, new)    → {del,ins} removed / added line counts
 *
 * The rendered lines contain inline HTML (spans for colors/chips/keywords) but no
 * wrapper divs, so they can be compared as plain strings.
 */
(function () {
    'use strict';

    // ── Eco text preprocessing ──────────────────────────────────────────────
    // Converts raw Eco markup to an array of normalized display lines.
    // Section headers become \x01-delimited sentinels so they stay inline.

    function preprocessEcoLines(raw) {
        if (!raw) return [];
        return LawRender.convertMarkup(raw, {header: t => `\x01${t}\x01`})
            .split('\n').map(l => l.trimStart());
    }

    // ── LCS diff ────────────────────────────────────────────────────────────

    // Above this many LCS cells the middle is shown as a plain replace, so a
    // huge law cannot exhaust memory.
    const MAX_LCS_CELLS = 4e6;

    // Pages count changes and then render the same line arrays, so each pair
    // is diffed once. Keyed by array identity; entries die with the arrays.
    const diffCache = new WeakMap();

    function computeDiff(a, b) {
        let byB = diffCache.get(a);
        if (!byB) diffCache.set(a, byB = new WeakMap());
        let diff = byB.get(b);
        if (!diff) byB.set(b, diff = uncachedDiff(a, b));
        return diff;
    }

    function uncachedDiff(a, b) {
        // Common prefix/suffix need no LCS and are most of a typical revision.
        let pre = 0;
        while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
        let suf = 0;
        while (suf < a.length - pre && suf < b.length - pre
               && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
        const head = a.slice(0, pre).map(s => ({t: 'eq', s}));
        const tail = a.slice(a.length - suf).map(s => ({t: 'eq', s}));
        const am = a.slice(pre, a.length - suf), bm = b.slice(pre, b.length - suf);
        const mid = (am.length + 1) * (bm.length + 1) > MAX_LCS_CELLS
            ? [...am.map(s => ({t: 'del', s})), ...bm.map(s => ({t: 'ins', s}))]
            : lcsDiff(am, bm);
        return head.concat(mid, tail);
    }

    function lcsDiff(a, b) {
        const m = a.length, n = b.length;
        const dp = Array.from({length: m + 1}, () => new Uint32Array(n + 1));
        for (let i = 1; i <= m; i++)
            for (let j = 1; j <= n; j++)
                dp[i][j] = a[i-1] === b[j-1]
                    ? dp[i-1][j-1] + 1
                    : Math.max(dp[i-1][j], dp[i][j-1]);

        const out = [];
        let i = m, j = n;
        while (i > 0 || j > 0) {
            if (i > 0 && j > 0 && a[i-1] === b[j-1]) {
                out.push({t: 'eq',  s: a[i-1]}); i--; j--;
            } else if (j > 0 && (i === 0 || dp[i][j-1] >= dp[i-1][j])) {
                out.push({t: 'ins', s: b[j-1]}); j--;
            } else {
                out.push({t: 'del', s: a[i-1]}); i--;
            }
        }
        return out.reverse();
    }

    // Group diff into visible hunks (3 context lines) and collapsed spans.
    function buildHunks(diff, ctx) {
        ctx = ctx == null ? 3 : ctx;
        const vis = new Uint8Array(diff.length);
        for (let i = 0; i < diff.length; i++)
            if (diff[i].t !== 'eq') {
                const lo = Math.max(0, i - ctx), hi = Math.min(diff.length - 1, i + ctx);
                for (let k = lo; k <= hi; k++) vis[k] = 1;
            }

        const segs = [];
        let i = 0;
        while (i < diff.length) {
            if (vis[i]) {
                const seg = {shown: true, lines: []};
                while (i < diff.length && vis[i]) seg.lines.push(diff[i++]);
                segs.push(seg);
            } else {
                let count = 0;
                while (i < diff.length && !vis[i]) { count++; i++; }
                segs.push({shown: false, count});
            }
        }
        return segs;
    }

    // ── Line rendering ───────────────────────────────────────────────────────

    function colorLine(line) {
        if (!line.trim()) return '';
        // Section header sentinel
        if (line.startsWith('\x01') && line.endsWith('\x01'))
            return `<span class="eco-hdr">${line.slice(1, -1)}</span>`;
        if (/^\/\//.test(line))
            return `<span class="eco-comment">${line}</span>`;
        return line
            .replace(/^(on\s+event|on\s+every)\b/i, '<span class="eco-kw-event">$1</span>')
            .replace(/^(then)\b/i,                   '<span class="eco-kw-then">$1</span>')
            .replace(/^(else\s+if|and\s+if|if)\b/i,  '<span class="eco-kw-cond">$1</span>')
            .replace(/^(else)\b/i,                   '<span class="eco-kw-cond">$1</span>')
            .replace(/^(and|or|not)\b/i,             '<span class="eco-kw-op">$1</span>');
    }

    // ── Split (side-by-side) rendering ───────────────────────────────────────

    // Turn a run of changed lines into aligned rows: deletions on the left,
    // insertions on the right, zipped by index. The shorter side is padded with
    // empty cells so both columns stay in step.
    function zipChanges(run) {
        const dels = run.filter(d => d.t === 'del');
        const inss = run.filter(d => d.t === 'ins');
        const rows = [];
        for (let k = 0; k < Math.max(dels.length, inss.length); k++)
            rows.push({old: dels[k] || null, new: inss[k] || null});
        return rows;
    }

    // Flatten a diff into {old, new} row pairs, with collapsed spans preserved.
    function buildSplitRows(diff, ctx) {
        const out = [];
        for (const seg of buildHunks(diff, ctx)) {
            if (!seg.shown) { out.push({collapsed: seg.count}); continue; }

            let i = 0;
            while (i < seg.lines.length) {
                if (seg.lines[i].t === 'eq') {
                    const l = seg.lines[i++];
                    out.push({old: l, new: l});
                } else {
                    const run = [];
                    while (i < seg.lines.length && seg.lines[i].t !== 'eq') run.push(seg.lines[i++]);
                    out.push(...zipChanges(run));
                }
            }
        }
        return out;
    }

    function splitCell(entry, side) {
        if (!entry) return `<div class="sp-cell sp-${side} sp-empty"></div>`;
        const mark = entry.t === 'del' ? 'del' : entry.t === 'ins' ? 'ins' : '';
        const g = mark === 'del' ? '<span class="sp-g sp-g-del">\u2212</span>'
                : mark === 'ins' ? '<span class="sp-g sp-g-ins">+</span>'
                :                  '<span class="sp-g">\u00a0</span>';
        return `<div class="sp-cell sp-${side}${mark ? ' sp-' + mark : ''}">`
             + `${g}<span class="sp-c">${colorLine(entry.s)}</span></div>`;
    }

    // Side-by-side diff: old law on the left, new law on the right.
    // Each row is a flex pair, so both cells share the row height even when the
    // (very long) law lines wrap.
    function renderSplitBlock(oldLines, newLines) {
        const diff = computeDiff(oldLines, newLines);
        if (diff.every(d => d.t === 'eq'))
            return '<div class="diff-identical">No changes</div>';

        return buildSplitRows(diff, 3).map(row => {
            if (row.collapsed != null)
                return `<div class="sp-collapsed">\u00b7\u00b7\u00b7 ${row.collapsed} unchanged line${row.collapsed === 1 ? '' : 's'} \u00b7\u00b7\u00b7</div>`;
            return `<div class="sp-row">${splitCell(row.old, 'old')}${splitCell(row.new, 'new')}</div>`;
        }).join('');
    }

    // Number of removed / added lines between two rendered line lists.
    function countChanges(oldLines, newLines) {
        const diff = computeDiff(oldLines, newLines);
        return {
            del: diff.filter(d => d.t === 'del').length,
            ins: diff.filter(d => d.t === 'ins').length
        };
    }

    window.LawDiff = {
        preprocessEcoLines,
        computeDiff,
        buildHunks,
        colorLine,
        renderSplitBlock,
        countChanges
    };
})();
