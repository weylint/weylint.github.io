/**
 * law-render.js — shared Eco law markup → HTML conversion.
 *
 * Law text is written by players, so the output is passed through a tag
 * whitelist: only the markup this module itself emits survives, everything
 * else is escaped. Load before law-diff.js.
 *
 * Exposes a global `LawRender` object:
 *   LawRender.convertMarkup(raw, {header}) → string  Eco tags → inline HTML, sanitized
 *   LawRender.formatEcoText(raw)           → HTML    line-numbered, indented law view
 *   LawRender.sanitize(html)               → string  escape every non-whitelisted tag
 *   LawRender.esc(str)                     → string  escape & < > " for text and attributes
 */
(function () {
    'use strict';

    function esc(str) {
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    const SAFE_TAG = new RegExp('^<(?:'
        + '/span|/div|br'
        + '|span class="eco-[a-z-]+"'
        + '|span class="eco-chip" style="color:#[0-9A-Fa-f]{6}"'
        + '|span style="color:#[0-9A-Fa-f]{6}"'
        + '|div class="eco-header"'
        + ')>$');

    function sanitize(html) {
        return html.replace(/<[^<>]*>?/g, tag => SAFE_TAG.test(tag) ? tag : esc(tag));
    }

    // Each body excludes its own opening tag, so an unclosed opener stops at the
    // next one instead of rescanning to the end of the text (quadratic on
    // crafted input). It also makes nested tags resolve inside-out across passes.
    const body = open => `((?:(?!${open})[\\s\\S])*?)`;
    const FOLDOUT = new RegExp(`<foldout><linktext>${body('<foldout>')}</linktext><title>${body('<foldout>')}</title>${body('<foldout>')}</foldout>`, 'g');
    const CHIP_COLOR = new RegExp(`<link="[^"]*"><icon[^>]*><color=#([0-9A-Fa-f]{6})[0-9A-Fa-f]{0,2}>${body('<link=')}</color></icon></link>`, 'g');
    const CHIP = new RegExp(`<link="[^"]*"><icon[^>]*>${body('<link=')}</icon></link>`, 'g');
    const LINK = new RegExp(`<link="[^"]*">${body('<link=')}</link>`, 'g');
    const ICON = new RegExp(`<icon[^>]*>${body('<icon')}</icon>`, 'g');
    const style = name => new RegExp(`<style="${name}">${body('<style=')}</style>`, 'g');
    const STYLE_HEADER = style('Header');
    const STYLE_SPANS = [['Government', 'eco-govt'], ['Currency', 'eco-currency'],
                         ['BankAccount', 'eco-bank'], ['Positive', 'eco-positive']]
        .map(([name, cls]) => [style(name), cls]);
    const STYLE_OTHER = style('[^"]*');
    const NL = new RegExp(`<nl[^>]*>${body('<nl')}</nl>`, 'g');
    const ITALIC = new RegExp(`<i>${body('<i>')}</i>`, 'gi');

    // header(text) → replacement for <style="Header">text</style>.
    function convertMarkup(raw, opts) {
        if (!raw) return '';
        const header = (opts && opts.header) || (t => `<div class="eco-header">${t}</div>`);
        let s = String(raw).replace(/\r\n/g, '\n').replace(/\r/g, '\n');

        // Strip <nl ...> wrappers used in some API endpoints
        s = s.replace(NL, '$1\n');

        let prev, passes = 0;
        do {
            prev = s;
            s = s
                .replace(FOLDOUT, (_, sum, _title, b) =>
                    `<span class="eco-foldout"><span class="eco-foldout-label">${sum}</span><span class="eco-foldout-tooltip">${b.trim().replace(/\n/g, '<br>')}</span></span>`)
                .replace(CHIP_COLOR, (_, rgb, text) => `<span class="eco-chip" style="color:#${rgb}">${text}</span>`)
                .replace(CHIP, (_, text) => `<span class="eco-chip">${text}</span>`)
                .replace(LINK, '$1')
                .replace(ICON, '$1')
                .replace(STYLE_HEADER, (_, t) => header(t));
            for (const [re, cls] of STYLE_SPANS) s = s.replace(re, `<span class="${cls}">$1</span>`);
            s = s.replace(STYLE_OTHER, '$1');
        } while (s !== prev && ++passes < 10);

        s = s.replace(/<color=#([0-9A-Fa-f]{6})[0-9A-Fa-f]{0,2}>/g, '<span style="color:#$1">');
        s = s.replace(/<\/color>/g, '</span>');

        // Stash <i> blocks so their prose isn't split as law code
        const savedI = [];
        s = s.replace(ITALIC, (_, c) => { savedI.push(c); return `\x00${savedI.length - 1}\x00`; });

        // Force every mid-line 'if' onto its own line, then rejoin compound keywords
        s = s.replace(/\bthen\s+if\b/gi, 'then\nif');
        s = s.replace(/(?<=[^\n])if(?=[ \t])/gi, '\nif');
        s = s.replace(/\belse\s*\n\s*if\b/gi, 'else if');
        s = s.replace(/\band\s*\n\s*if\b/gi, 'and if');

        s = s.replace(/\x00(\d+)\x00/g, (_, i) =>
            '\n// ' + savedI[+i].trim().replace(/\n\s*/g, '\n// ') + '\n');

        return sanitize(s);
    }

    // Line-numbered law view with if/then indentation.
    function formatEcoText(raw) {
        const s = convertMarkup(raw);
        if (!s) return '';

        let lineNum = 0;
        let depth = 0;
        let lastKw = 'on';

        return s.split('\n').map(line => {
            const trimmed = line.trimStart();
            if (!trimmed) return '<div class="eco-spacer"></div>';
            // Headers render outside the eco-line wrapper so block margins apply
            if (trimmed.startsWith('<div class="eco-header">')) { depth = 0; return trimmed; }

            const kw =
                /^on\s+(event|every)\b/i.test(trimmed) ? 'on'     :
                /^else\s+if\b/i.test(trimmed)          ? 'elseif' :
                /^and\s+if\b/i.test(trimmed)           ? 'andif'  :
                /^else\b/i.test(trimmed)               ? 'else'   :
                /^if\b/i.test(trimmed)                 ? 'if'     :
                /^then\b/i.test(trimmed)               ? 'then'   :
                /^(and|or|not)\b/i.test(trimmed)       ? 'andor'  :
                /^\/\//.test(trimmed)                  ? 'comment':
                null;

            if      (kw === 'on')                                         { depth = 0; }
            else if (kw === 'if')                                         { depth = lastKw === 'then' ? depth + 1 : 1; }
            else if (kw === 'then')                                       { depth = depth + 1; }
            else if (kw === 'andif' || kw === 'elseif' || kw === 'else') { depth = 1; }

            // 'andif' acts like 'if' for the next 'then'; 'andor' stops a following 'if' going deeper
            if (kw && kw !== 'comment') lastKw = kw === 'andif' ? 'if' : kw;

            // Lines indented in the raw text get a number and at least depth 1
            const isIndented = line.length > trimmed.length;
            const showLineNum = kw !== null || isIndented;
            if (showLineNum) lineNum++;

            const content = kw === 'comment'
                ? `<span class="eco-comment">${trimmed}</span>`
                : trimmed
                    .replace(/^(on\s+event|on\s+every)\b/i,  '<span class="eco-kw-event">$1</span>')
                    .replace(/^(then)\b/i,                    '<span class="eco-kw-then">$1</span>')
                    .replace(/^(else\s+if|and\s+if|if)\b/i,   '<span class="eco-kw-cond">$1</span>')
                    .replace(/^(else)\b/i,                    '<span class="eco-kw-cond">$1</span>')
                    .replace(/^(and|or|not)\b/i,              '<span class="eco-kw-op">$1</span>');

            const lnHtml = showLineNum
                ? `<span class="eco-ln">${lineNum}</span>`
                : `<span class="eco-ln eco-ln-empty"></span>`;

            const blockClass = (kw === 'on' || kw === 'elseif' || kw === 'else') ? ' eco-line-block' : '';
            const displayDepth = (isIndented && depth === 0) ? 1 : depth;

            return `<div class="eco-line${blockClass}"><span class="eco-ln-wrap">${lnHtml}</span><span class="eco-lc" style="padding-left:${displayDepth * 1.5}em">${content}</span></div>`;
        }).join('\n');
    }

    window.LawRender = { convertMarkup, formatEcoText, sanitize, esc };
})();
